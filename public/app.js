// Parallume front end: ask → three readings (live previews) → shape one → prompts.

import { EditableDoc, EDITOR_SCRIPT, describeEl, kindOf, AI_CHIPS, withGuard } from "./editor.js?v=12";
import { STARTERS } from "./starters.js?v=1";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = {
  text: "",
  brief: null,       // understanding minus readings
  rounds: [],        // every set of three directions made for this request, oldest first
  fresh: 0,          // "Show me others" rounds used for this request
  pending: new Map(),// reading id -> preview still streaming { frames, ctl, last, promise }
  answers: [],
  medium: null,      // forced medium, if the person picked one
  html: {},          // reading id -> finished preview HTML
  chosen: null,      // reading being shaped
  original: null,    // palette before hand edits
  tweaks: new Map(), // overall-feel choices
  edits: [],         // hand edits, in plain words, for the prompts
  undo: [],
  ed: null,          // EditableDoc for the chosen design
  frame: null,       // the large preview frame
  pop: null,
  textEdit: null,
  job: null,         // background prompt request
  renders: new Map(),// image prompt text -> open-model render state
  renderLog: [],     // every finished render's exact recipe
  busy: false,
  view: "ask",       // ask | readings | focus | output, so a refresh lands back here
  out: null,         // the written prompts, once there are some
  inflight: null,    // the request being thought about right now
};

const ask = $("#ask"), work = $("#work"), stage = $("#stage"), input = $("#askInput");

// ---------- small things ----------

function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = "toast"), bad ? 5200 : 2200);
}

async function post(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// Grow the ask box to fit its text. The scrollbar only appears when the text
// runs past the max height; re-measured on resize and once the fonts load.
function autosize() {
  input.style.height = "auto";
  const h = input.scrollHeight + 2;
  input.style.height = h + "px";
  input.style.overflowY = h > parseFloat(getComputedStyle(input).maxHeight) ? "auto" : "hidden";
}

const PLACEHOLDERS = [
  "a website for my bakery, fancy but not snobby…",
  "poster for a techno night, dark but fun…",
  "an app screen to track my plants, cute…",
  "instagram post for our new matcha, make it pop…",
  "landing page for my design portfolio, not boring…",
];
const TRANSLATIONS = [
  ["“fancy”", "Didone serif, ivory and ink, 800ms fades, vast whitespace"],
  ["“make it pop”", "complementary color blocking, condensed caps at 140px"],
  ["“modern”", "12-column Swiss grid, neo-grotesque, flush-left ragged-right"],
  ["“cozy”", "terracotta and cream, rounded serif, paper grain"],
  ["“things moving”", "staggered 70ms reveals, 3-layer parallax, slow gradient drift"],
  ["“not boring”", "broken grid, overlapping type, one signature interaction"],
];

let phI = 0, trI = 0;
function rotate() {
  if (!input.value && document.activeElement !== input) { input.placeholder = PLACEHOLDERS[phI++ % PLACEHOLDERS.length]; autosize(); }
  const tr = $(".translate");
  if (!tr || ask.hidden) return;
  tr.classList.add("out");
  setTimeout(() => {
    const [a, b] = TRANSLATIONS[trI++ % TRANSLATIONS.length];
    $(".from", tr).textContent = a;
    $(".to", tr).textContent = b;
    tr.classList.remove("out");
  }, 450);
}
rotate();
setInterval(rotate, 3400);

// ---------- preview frames ----------

function frameHTML(extra = "", canvas = S.brief?.canvas, medium = S.brief?.medium) {
  const c = canvas || { w: 1280, h: 800 };
  const phone = medium === "app" && c.w < 1000 ? " phone" : "";
  return `<div class="frame${phone} ${extra}" style="--w:${c.w};--h:${c.h}">
    <div class="shimmer"></div>
    <iframe sandbox="allow-scripts" title="Design preview" tabindex="-1"></iframe>
    <iframe sandbox="allow-scripts" title="Design preview" tabindex="-1"></iframe>
    <div class="progress"><i></i></div>
  </div>`;
}

const sizer = new ResizeObserver((entries) => {
  for (const e of entries) {
    const w = Number(getComputedStyle(e.target).getPropertyValue("--w")) || 1280;
    e.target.style.setProperty("--s", e.contentRect.width / w);
  }
});

function cleanHTML(raw) {
  let s = raw.replace(/^\s*```(?:html)?\s*/i, "");
  const i = s.search(/<!doctype|<html/i);
  if (i > 0) s = s.slice(i);
  return s.replace(/```\s*$/, "");
}

function paint(frame, html) {
  const [a, b] = $$("iframe", frame);
  const front = frame._front;
  const back = front === a ? b : a;
  back.onload = () => {
    back.classList.add("on");
    if (front && front !== back) front.classList.remove("on");
    frame._front = back;
    frame.classList.add("has-paint");
  };
  // Thumbnails don't scroll, so hide the preview's own scrollbar.
  const noBar = "<style>html{scrollbar-width:none}html::-webkit-scrollbar{display:none}</style>";
  back.srcdoc = withGuard(html, noBar);
}

// ----- real photos: <img data-photo="query"> gets a stock photo URL -----

const PHOTO_RE = /<img\b[^>]*\bdata-photo="([^"]+)"[^>]*>/gi;
const photoCache = {};       // query -> url | null
const photoPending = new Map(); // query -> promise

function photoQueries(html) {
  return [...new Set([...html.matchAll(PHOTO_RE)].map((m) => m[1]).filter((q) => !q.includes("${")))];
}

function loadPhotos(queries) {
  const need = queries.filter((q) => !(q in photoCache) && !photoPending.has(q));
  if (need.length) {
    const orientation = S.brief?.canvas && S.brief.canvas.h > S.brief.canvas.w ? "portrait" : "landscape";
    const job = post("/api/photos", { queries: need, orientation })
      .then((out) => {
        for (const q of need) {
          const url = out.photos?.[q.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")] ?? out.photos?.[q] ?? null;
          photoCache[q] = url && new URL(url, location.href).href; // generated photos come back as /api/image?...
        }
      })
      .catch(() => { for (const q of need) photoCache[q] = null; })
      .finally(() => need.forEach((q) => photoPending.delete(q)));
    need.forEach((q) => photoPending.set(q, job));
  }
  return Promise.all(queries.map((q) => photoPending.get(q)).filter(Boolean));
}

function fillPhotos(html) {
  return html.replace(PHOTO_RE, (tag, q) => {
    const url = photoCache[q];
    if (!url || /\ssrc=/i.test(tag)) return tag;
    return tag.replace(/<img\b/i, `<img src="${url.replace(/&/g, "&amp;")}" referrerpolicy="no-referrer"`);
  });
}

// The record Claude gets of every photo in the design: its prompt and exactly
// where the pixels came from (a generation recipe or a stock URL).
function imageRecords() {
  const html = S.saved?.html || S.html[S.chosen?.id] || "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("img[data-photo]")].slice(0, 8).map((img) => {
    const src = img.getAttribute("src");
    let source = "not loaded yet";
    if (src) {
      const u = new URL(src, location.href);
      source = u.pathname === "/api/image"
        ? `generated by the open model FLUX.1 [schnell] on Cloudflare Workers AI from exactly this prompt, seed ${u.searchParams.get("seed")}, 1024x1024, 4 steps. Image: ${u.href}`
        : `stock photo: ${u.href}`;
    }
    return { query: img.dataset.photo, source };
  });
}

async function withPhotos(html) {
  await loadPhotos(photoQueries(html));
  return fillPhotos(html);
}

function showError(frame, msg, retry) {
  frame.insertAdjacentHTML("beforeend", `<div class="err"><div>${esc(msg)}<br><button class="link" type="button">Try again</button></div></div>`);
  $(".err button", frame).onclick = (e) => {
    e.stopPropagation();
    $(".err", frame).remove();
    retry();
  };
}

// Show a direction's preview in a frame. A finished preview is reused, one
// still streaming is joined, and only a direction with neither starts a new
// stream, so nothing already made is ever generated twice.
function previewInto(reading, frame) {
  sizer.observe(frame);
  if (S.html[reading.id]) {
    paint(frame, S.html[reading.id]);
    frame.classList.add("done");
    return Promise.resolve(S.html[reading.id]);
  }
  const job = S.pending.get(reading.id);
  if (job) {
    job.frames.add(frame);
    if (job.last) paint(frame, job.last);
    return job.promise;
  }
  return streamPreview(reading, frame);
}

function stopPreviews() {
  for (const job of S.pending.values()) job.ctl.abort();
  S.pending.clear();
}

function streamPreview(reading, frame) {
  const job = { frames: new Set([frame]), ctl: new AbortController(), last: null };
  S.pending.set(reading.id, job);
  job.promise = runPreview(reading, job).finally(() => S.pending.get(reading.id) === job && S.pending.delete(reading.id));
  return job.promise;
}

async function runPreview(reading, job) {
  const ctl = job.ctl;
  const live = () => [...job.frames].filter((f) => f.isConnected);
  for (const f of live()) {
    f.classList.remove("done");
    $(".progress i", f).style.width = "0%";
  }
  let raw = "", last = 0, timer = null;
  const render = () => {
    timer = null;
    last = Date.now();
    const html = cleanHTML(raw);
    loadPhotos(photoQueries(html));
    if (/<\/style>/i.test(html)) {
      job.last = fillPhotos(html);
      live().forEach((f) => paint(f, job.last));
    }
  };
  try {
    const res = await fetch("/api/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief: S.brief, reading }),
      signal: ctl.signal,
    });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || "Preview failed.");
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "", failed = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.t === "d") {
          raw += ev.v;
          live().forEach((f) => ($(".progress i", f).style.width = Math.min(96, 4 + raw.length / 110) + "%"));
          if (!timer) timer = setTimeout(render, Math.max(0, 1600 - (Date.now() - last)));
        } else if (ev.t === "error") failed = ev.message;
      }
    }
    clearTimeout(timer);
    if (failed) throw new Error(failed);
    const html = await withPhotos(cleanHTML(raw));
    if (!/<\w/.test(html)) throw new Error("The preview came back empty.");
    S.html[reading.id] = html;
    live().forEach((f) => { paint(f, html); f.classList.add("done"); });
    return html;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") return null;
    S.pending.delete(reading.id);
    live().forEach((f) => { f.classList.add("done"); showError(f, err.message, () => previewInto(reading, f)); });
    return null;
  }
}

function openLightbox(html) {
  if (!html) return;
  const c = S.brief.canvas;
  const lb = $("#lightbox"), box = $(".lb-frame", lb);
  const vw = innerWidth * 0.94, vh = innerHeight * 0.9;
  const s = Math.min(vw / c.w, vh / c.h);
  const h = c.h;
  box.style.width = c.w * s + "px";
  box.style.height = h * s + "px";
  box.innerHTML = `<iframe sandbox="allow-scripts" title="Full preview" style="width:${c.w}px;height:${h}px;transform:scale(${s})"></iframe>`;
  $("iframe", box).srcdoc = withGuard(html);
  lb.hidden = false;
}
$("#lightbox").addEventListener("click", (e) => {
  if (e.target.closest(".lb-frame")) return;
  $("#lightbox").hidden = true;
  $(".lb-frame").innerHTML = "";
});
addEventListener("keydown", (e) => e.key === "Escape" && $("#lightbox").click());

// ---------- understanding ----------

const STATUS = ["Reading between the lines", "Working out what you're making", "Finding three ways to read it", "Choosing palettes and type", "Writing the specs"];

async function* ndjson(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line.trim()) yield JSON.parse(line);
    }
  }
}

async function understand(extra = {}) {
  if (S.busy) return;
  S.busy = true;
  S.view = "readings";
  S.inflight = extra;
  ask.hidden = true;
  work.hidden = false;
  $("#saidText").textContent = S.text;
  $(".said").classList.add("thinking");
  const round = { n: (S.rounds.at(-1)?.n || 0) + 1, label: roundLabel(extra), answered: S.answers.length, canvas: S.brief?.canvas, medium: S.brief?.medium, readings: [] };
  S.rounds.push(round);
  if (S.brief) renderHeard();
  else $("#heard").innerHTML = "";
  renderShell(true);
  let i = 0;
  const st = setInterval(() => ($("#status") ? ($("#status").textContent = STATUS[++i % STATUS.length]) : clearInterval(st)), 2600);
  scrollTo({ top: 0, behavior: "smooth" });

  let shell = false;
  const queue = [];
  const openShell = () => {
    round.canvas = S.brief.canvas;
    round.medium = S.brief.medium;
    if (shell) return;
    shell = true;
    renderHeard();
    renderShell(true);
  };
  try {
    const res = await fetch("/api/understand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: S.text, medium: S.medium, answers: S.answers, seen: extra.rejected ? undefined : allReadings().map((r) => ({ title: r.title, summary: summarize(r) })), stream: true, ...extra }),
    });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
    for await (const ev of ndjson(res)) {
      if (work.hidden) return; // they went back to edit while we were thinking
      if (ev.t === "brief") {
        S.brief = ev.brief;
        openShell();
        queue.splice(0).forEach(addReading);
      } else if (ev.t === "reading") {
        shell ? addReading(ev.reading) : queue.push(ev.reading);
      } else if (ev.t === "done") {
        const { readings, ...brief } = ev.result;
        S.brief = brief;
        openShell();
        renderHeard();
        queue.splice(0).forEach(addReading);
        for (const r of readings) addReading(r);
        if (extra.rejected) S.fresh += 1;
        $("#status")?.remove();
        renderQuestion();
        S.busy = false;
        renderNone();
      } else if (ev.t === "error") throw new Error(ev.message);
    }
  } catch (err) {
    if (!round.readings.length) S.rounds.splice(S.rounds.indexOf(round), 1);
    renderShell(false);
    stage.insertAdjacentHTML("afterbegin", `<div class="retry-row"><p class="status" style="color:var(--red)">${esc(err.message)}</p><button class="ghost" type="button" id="retry">Try again</button></div>`);
    $("#retry").onclick = () => understand(extra);
  } finally {
    clearInterval(st);
    $(".said").classList.remove("thinking");
    S.busy = false;
    S.inflight = null;
  }
}

const MEDIUM_LABEL = { website: "Website", app: "App screen", poster: "Poster", social: "Social graphic" };

const FRESH_ROUNDS = 3; // "Show me others" rounds per request

function roundLabel(extra) {
  if (extra.rejected) return "New directions, unlike everything before";
  if (!S.rounds.length) return "First directions";
  const since = S.answers.slice(S.rounds.at(-1)?.answered || 0).map((a) => `“${a.a}”`).join(", ");
  return since ? `After you answered ${since}` : "Another take";
}

const allReadings = () => S.rounds.flatMap((r) => r.readings);

// One line per direction, so "Show me others" can steer clear of all of them.
function summarize(r) {
  const sp = r.spec || {};
  return [sp.style, `palette ${(sp.palette || []).map((c) => c.hex).join(" ")}`, `type ${sp.typography?.display} / ${sp.typography?.body}`, `layout ${sp.layout}`, `signature ${sp.signature}`]
    .filter(Boolean).join("; ").slice(0, 300);
}

function ghostCard(ratio) {
  return `<div class="card ghost-card"><div class="frame" style="${ratio}"><div class="shimmer"></div></div><div><div class="bar t"></div><div class="bar"></div><div class="bar s"></div></div></div>`;
}

function renderHeard() {
  const b = S.brief;
  const chips = (list, cls) => list.map((s) => `<span class="chip ${cls}">${esc(s)}</span>`).join("");
  let html = `<div class="group"><span class="label">Making</span><span class="chip solid">${esc(MEDIUM_LABEL[b.medium])}${b.format?.name && b.medium !== "website" ? " · " + esc(b.format.name) : ""}</span>`;
  if (b.mediumOptions?.length) html += `<span class="label">or</span>${b.mediumOptions.map((m) => `<button class="chip" type="button" data-medium="${m}">${esc(MEDIUM_LABEL[m])}</button>`).join("")}`;
  html += `</div>`;
  if (b.heard?.length) html += `<div class="group"><span class="label">You said</span>${chips(b.heard, "")}</div>`;
  if (b.assumed?.length) html += `<div class="group"><span class="label">I assumed</span>${chips(b.assumed, "assumed")}</div>`;
  $("#heard").innerHTML = html;
  $$("[data-medium]").forEach((el) => (el.onclick = () => { S.medium = el.dataset.medium; understand(); }));
}

function roundHTML(round, latest) {
  const c = round.canvas || S.brief?.canvas || { w: 1280, h: 800 };
  const ratio = `--w:${c.w};--h:${c.h}`;
  const n = Math.max(3, round.readings.length);
  const cards = Array.from({ length: n }, (_, i) => (round.readings[i] ? cardHTML(round.readings[i], i, round) : ghostCard(ratio))).join("");
  const head = S.rounds.length > 1 ? `<h4 class="round-h">${latest ? "Latest · " : ""}${esc(round.label)}</h4>` : "";
  return `<section class="round" data-round="${round.n}">${head}<div class="readings${c.h > c.w ? " tall" : ""}">${cards}</div></section>`;
}

function renderShell(status = false) {
  const rounds = [...S.rounds].reverse();
  stage.innerHTML = `${status ? `<p class="status" id="status">${STATUS[0]}</p>` : ""}<div id="qslot"></div>
    ${rounds.length ? roundHTML(rounds[0], true) : ""}
    <div id="noneSlot"></div>
    ${rounds.length > 1 ? `<div class="earlier"><h3 class="earlier-h">Everything made so far</h3>${rounds.slice(1).map((r) => roundHTML(r, false)).join("")}</div>` : ""}`;
  for (const round of S.rounds) {
    const sec = $(`.round[data-round="${round.n}"]`, stage);
    if (!sec) continue;
    round.readings.forEach((r, i) => wireCard($$(".readings > .card", sec)[i], r));
  }
}

// "None of these" is the last resort: it opens only once the questions are
// done (3, then 2), and gives three fresh directions unlike every one made so
// far, at most three times per request.
function renderNone() {
  const slot = $("#noneSlot");
  if (!slot) return;
  const asking = (S.brief?.questions || []).length > 0;
  if (S.busy || !S.rounds.length || asking) return void (slot.innerHTML = "");
  if (S.fresh >= FRESH_ROUNDS) {
    slot.innerHTML = `<p class="none-done">That's all the fresh directions for this request. Pick the closest one and shape it, or edit your request at the top.</p>`;
    return;
  }
  slot.innerHTML = `<form class="none" id="noneForm">
      <input id="noneInput" maxlength="600" placeholder="None of these? Say what's off…">
      <button class="link" type="submit">Show me new ones</button>
    </form>`;
  $("#noneForm").onsubmit = (e) => {
    e.preventDefault();
    if (S.busy || S.fresh >= FRESH_ROUNDS) return;
    const seen = allReadings().map((r) => ({ title: r.title, summary: summarize(r) }));
    understand({ rejected: { seen, feedback: $("#noneInput").value.trim(), count: S.fresh + 1 } });
  };
}

// Claude asks as many questions as this round needs (5 answered at most per
// request). Pick a chip or type your own. A lone question goes on the click;
// several wait for "Update directions" so answers can be changed first.
function renderQuestion() {
  const b = S.brief, slot = $("#qslot");
  const qs = (b.questions || []).filter((q) => q.text && q.chips?.length);
  if (!slot || !qs.length) return;
  const single = qs.length === 1;
  const after = Math.max(0, (b.questionsLeft ?? 5) - qs.length);
  const picked = new Map(); // question index -> answer
  slot.innerHTML = `<div class="asks">${qs.map((q, i) => `
    <div class="ask-q" data-q="${i}"><span class="q">${esc(q.text)}</span>${q.chips.map((c) => `<button class="chip" type="button" data-answer="${esc(c)}">${esc(c)}</button>`).join("")}<input class="ask-own" maxlength="120" placeholder="or type your own" aria-label="Your own answer"></div>`).join("")}
    <div class="ask-go"${single ? " hidden" : ""}><button class="ghost" type="button" id="askGo" disabled>Update directions</button><span class="ask-left">${after ? `Up to ${after} more question${after > 1 ? "s" : ""} after this` : "Last questions"}</span></div>
  </div>`;
  const go = () => {
    if (!picked.size || S.busy) return;
    [...picked].sort((x, y) => x[0] - y[0]).forEach(([i, a]) => S.answers.push({ q: qs[i].text, a }));
    understand();
  };
  const set = (i, a) => {
    a ? picked.set(i, a) : picked.delete(i);
    $$(`[data-q="${i}"] [data-answer]`, slot).forEach((el) => el.classList.toggle("on", el.dataset.answer === a));
    const bt = $("#askGo");
    bt.disabled = !picked.size;
    bt.textContent = picked.size && picked.size < qs.length ? `Update with ${picked.size} of ${qs.length} answered` : "Update directions";
  };
  $$(".ask-q", slot).forEach((row) => {
    const i = Number(row.dataset.q), own = $(".ask-own", row);
    $$("[data-answer]", row).forEach((el) => (el.onclick = () => {
      own.value = "";
      const a = picked.get(i) === el.dataset.answer ? null : el.dataset.answer;
      set(i, a);
      if (single && a) go();
    }));
    own.oninput = () => set(i, own.value.trim().slice(0, 120) || null);
    own.onkeydown = (e) => {
      if (e.key === "Enter" && own.value.trim()) { e.preventDefault(); go(); }
    };
  });
  $("#askGo").onclick = go;
}

function cardHTML(r, i, round) {
  return `<article class="card" data-id="${r.id}">
    ${frameHTML("", round?.canvas, round?.medium)}
    <div>
      <span class="num">0${i + 1}</span>
      <h3>${esc(r.title)}</h3>
      <p>${esc(r.plain)}</p>
      <p class="why">${esc(r.whyFits)}</p>
      <div class="meta-row">
        <span class="dots">${r.spec.palette.map((c) => `<i style="background:${c.hex}" title="${esc(c.name)} ${c.hex}"></i>`).join("")}</span>
        <span class="fonts">${esc(r.spec.typography.display)} / ${esc(r.spec.typography.body)}</span>
      </div>
    </div>
    <button class="pick" type="button">This one <span aria-hidden="true">→</span></button>
  </article>`;
}

// Directions get ids unique to their round ("2a"), so every round keeps its own previews.
function addReading(r) {
  const round = S.rounds.at(-1);
  if (!round) return;
  const id = `${round.n}${r.id}`;
  if (round.readings.some((x) => x.id === id)) return;
  const reading = { ...r, id };
  round.readings.push(reading);
  const i = round.readings.length - 1;
  const sec = $(`.round[data-round="${round.n}"]`, stage);
  const ghost = sec && $$(".readings > .card", sec)[i];
  if (!ghost) return;
  ghost.outerHTML = cardHTML(reading, i, round);
  wireCard($$(".readings > .card", sec)[i], reading);
}

function wireCard(card, r) {
  if (!card) return;
  const frame = $(".frame", card);
  frame.onclick = () => openLightbox(S.html[r.id]);
  $(".pick", card).onclick = () => choose(r);
  previewInto(r, frame);
}

function showReadings() {
  closePop();
  S.view = "readings";
  renderHeard();
  renderShell(false);
  renderQuestion();
  renderNone();
}

// ---------- shaping one direction ----------

const CHOICES = [
  ["Mood", "Calmer", "Bolder"],
  ["Light", "Lighter", "Darker"],
  ["Spacing", "Airier", "Tighter"],
  ["Shapes", "Sharper", "Rounder"],
  ["Motion", "Stiller", "Livelier"],
  ["Tone", "More serious", "More playful"],
];

function choose(r) {
  S.chosen = structuredClone(r);
  S.original = r.spec.palette.map((c) => c.hex.toLowerCase());
  S.tweaks = new Map();
  S.edits = [];
  S.undo = [];
  S.ed = null;
  S.saved = null;
  showFocus();
}

function showFocus(changed = []) {
  closePop();
  S.view = "focus";
  const r = S.chosen, b = S.brief, sp = r.spec;
  const kind = b.medium === "app" && b.canvas.w < 1000 ? "app" : b.canvas.h > b.canvas.w ? "portrait" : "";
  stage.innerHTML = `
    <div class="focus${kind ? " narrow" : ""}">
      <div class="viewer ${kind}">
        <div class="vbar">
          <span class="hint" id="hint">Click anything on the design to change it</span>
          <button class="link" type="button" id="undo" hidden>Undo</button>
          <button class="link" type="button" id="reset" hidden>Reset to saved</button>
          <button class="save" type="button" id="save" disabled>Saved</button>
          <button class="link" type="button" id="full">Full size</button>
        </div>
        ${frameHTML()}
        <ul class="edits" id="editList"></ul>
      </div>
      <div class="panel">
        <button class="link" type="button" id="back">← All three</button>
        <h2>${esc(r.title)}</h2>
        <p class="plain">${esc(r.plain)}</p>
        ${changed.length ? `<ul class="changed">${changed.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
        <h4>In design terms</h4>
        <dl class="terms">
          <dt>Style</dt><dd>${esc(sp.style)}</dd>
          <dt>Type</dt><dd>${esc(sp.typography.display)} / ${esc(sp.typography.body)}. ${esc(sp.typography.treatment)}</dd>
          <dt>Layout</dt><dd>${esc(sp.layout)}</dd>
          <dt>Motion</dt><dd>${esc(sp.motion)}</dd>
          <dt>Signature</dt><dd class="sig">${esc(sp.signature)}</dd>
        </dl>
        <h4>Palette <span class="sub">· tap a color to change it everywhere</span></h4>
        <div class="swatches">${sp.palette.map((c, i) => `
          <div class="sw" data-i="${i}"><label style="background:${c.hex}"><input type="color" value="${c.hex}" aria-label="${esc(c.name)}"></label>
          <span>${esc(c.name)}</span><span class="hex">${c.hex}</span></div>`).join("")}
        </div>
        <h4>Overall feel <span class="sub">· goes into your prompts; Rebuild to preview it</span></h4>
        <div class="mc">${CHOICES.map(([k, a, z]) => `
          <div class="mc-row"><span>${k}</span><div class="seg" data-k="${k}">
            <button type="button" data-v="${a}">${a}</button><button type="button" data-v="" class="on">As is</button><button type="button" data-v="${z}">${z}</button>
          </div></div>`).join("")}
        </div>
        <textarea class="note" id="note" rows="1" maxlength="800" placeholder="Anything else? “add a menu section”, “more photos of food”…"></textarea>
        <div class="actions">
          <button class="ghost" type="button" id="apply" disabled>Rebuild with changes</button>
          <button class="go" type="button" id="write">Write my prompts <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </div>`;

  const frame = $(".viewer .frame", stage);
  S.frame = frame;
  sizer.observe(frame);
  renderEdits();
  if (S.html[r.id]) startEditor(S.html[r.id]);
  else previewInto(r, frame).then((html) => html && S.frame === frame && startEditor(html));

  $("#full").onclick = () => openLightbox(S.ed ? S.ed.clean() : S.html[r.id]);
  $("#undo").onclick = undo;
  $("#reset").onclick = resetToSaved;
  $("#save").onclick = save;

  const dirty = () => {
    const edited = sp.palette.some((c, i) => c.hex.toLowerCase() !== S.original[i]);
    $("#apply").disabled = !(edited || S.tweaks.size || $("#note").value.trim());
    promptsChanged();
  };
  $$(".sw input", stage).forEach((inp) => {
    inp.oninput = () => {
      const sw = inp.closest(".sw"), i = Number(sw.dataset.i);
      const prev = sp.palette[i].hex;
      sp.palette[i].hex = inp.value;
      $("label", sw).style.background = inp.value;
      $(".hex", sw).textContent = inp.value;
      sw.classList.toggle("edited", inp.value.toLowerCase() !== S.original[i]);
      // Recolor the live design instantly, everywhere that color is used.
      // Recolor from the design as it was when this drag started, so fast drags
      // land, and so one Undo takes the whole drag back.
      if (S.ed) {
        if (frame._drag?.i !== i) {
          frame._drag = { i, from: prev, base: S.ed.clean(), before: { html: S.ed.render().replace(EDITOR_SCRIPT, ""), edits: [...S.edits], palette: paletteNow().map((h, k) => (k === i ? prev : h)) } };
        }
        const d = frame._drag;
        const html = d.base.replace(new RegExp(d.from.replace("#", "#?"), "gi"), (m) => (m.startsWith("#") ? inp.value : inp.value.slice(1)));
        clearTimeout(frame._recolor);
        frame._recolor = setTimeout(() => {
          S.undo.push(d.before);
          if (S.undo.length > 30) S.undo.shift();
          frame._drag = null;
          startEditor(html, false);
        }, 150);
      }
      dirty();
    };
  });
  $$(".mc .seg", stage).forEach((seg) => {
    $$("button", seg).forEach((bt) => (bt.onclick = () => {
      $$("button", seg).forEach((x) => x.classList.toggle("on", x === bt));
      bt.dataset.v ? S.tweaks.set(seg.dataset.k, bt.dataset.v) : S.tweaks.delete(seg.dataset.k);
      dirty();
    }));
  });
  $("#note").oninput = (e) => { e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + "px"; dirty(); };
  $("#back").onclick = () => showReadings();
  $("#apply").onclick = applyChanges;
  $("#write").onclick = writePrompts;
  prefetchPrompts();
}

// ----- click-to-edit -----

// Edits change the live design right away; Save makes them the version the
// prompts are written from, and Reset goes back to the last save.
function startEditor(html, fresh = true) {
  const keep = S.ed?.next || 0;
  S.ed = new EditableDoc(html);
  S.ed.next = Math.max(S.ed.next, keep);
  S.editing = true;
  if (fresh) markSaved();
  rerender();
}

function markSaved() {
  S.saved = { html: S.ed.clean(), edits: [...S.edits], palette: paletteNow() };
  S.html[S.chosen.id] = S.saved.html;
  syncSave();
  promptsChanged();
}

const unsaved = () => !!(S.ed && S.saved && S.ed.clean() !== S.saved.html);

function syncSave() {
  const d = unsaved(), save = $("#save"), reset = $("#reset"), u = $("#undo"), w = $("#write");
  if (save) { save.disabled = !d; save.textContent = d ? "Save" : "Saved"; }
  if (reset) reset.hidden = !d;
  if (u) u.hidden = !S.undo.length;
  if ($("#hint")) $("#hint").textContent = d ? "Unsaved changes" : "Click anything on the design to change it";
  if (w && !w.disabled) w.innerHTML = `${d ? "Save &amp; write" : "Write"} my prompts <span aria-hidden="true">→</span>`;
}

function save() {
  if (!unsaved()) return;
  closePop();
  markSaved();
  toast("Saved. Your prompts will use this version.");
}

function resetToSaved() {
  if (!S.saved || !unsaved()) return;
  closePop();
  snapshot(); // so Undo can bring the changes back
  const keep = S.ed.next;
  S.ed = new EditableDoc(S.saved.html);
  S.ed.next = Math.max(S.ed.next, keep);
  S.edits = [...S.saved.edits];
  setPalette(S.saved.palette);
  renderEdits();
  rerender();
}

function rerender() {
  const frame = S.frame;
  if (!frame || !S.ed) return;
  paint(frame, S.ed.render());
  frame.classList.add("done");
  syncSave();
}

function frameWin() {
  return S.frame?._front?.contentWindow;
}

function isPreviewWindow(w) {
  return !!S.frame && $$("iframe", S.frame).some((f) => f.contentWindow === w);
}

const paletteNow = () => S.chosen.spec.palette.map((c) => c.hex);

// Put the palette (and its swatches in the panel) back to a remembered state.
function setPalette(hexes) {
  if (!hexes) return;
  S.chosen.spec.palette.forEach((c, i) => {
    if (!hexes[i]) return;
    c.hex = hexes[i];
    const sw = $(`.sw[data-i="${i}"]`, stage);
    if (!sw) return;
    $("label", sw).style.background = c.hex;
    $(".hex", sw).textContent = c.hex;
    $("input", sw).value = c.hex;
    sw.classList.toggle("edited", c.hex.toLowerCase() !== S.original[i]);
  });
}

function snapshot() {
  S.undo.push({ html: S.ed.render().replace(EDITOR_SCRIPT, ""), edits: [...S.edits], palette: paletteNow() });
  if (S.undo.length > 30) S.undo.shift();
}

function undo() {
  const last = S.undo.pop();
  if (!last) return;
  closePop();
  const keep = S.ed.next;
  S.ed = new EditableDoc(last.html);
  S.ed.next = Math.max(S.ed.next, keep);
  S.edits = [...last.edits];
  setPalette(last.palette);
  renderEdits();
  rerender();
}

function record(text) {
  S.edits.push(text);
  renderEdits();
  syncSave();
}

function renderEdits() {
  const ul = $("#editList");
  if (!ul) return;
  ul.innerHTML = S.edits.slice(-6).map((e) => `<li>${esc(e)}</li>`).join("");
}

addEventListener("message", (e) => {
  const m = e.data || {};
  if (!m.pl || !isPreviewWindow(e.source)) return;
  if (m.pl === "select" && S.editing) openPop(m.info);
  if (m.pl === "text" && S.textEdit?.id === m.id) {
    const { before, label } = S.textEdit;
    S.textEdit = null;
    if (m.text === before) return;
    snapshot();
    S.ed.setHTML(m.id, m.html);
    record(`${label} text changed from "${before.slice(0, 60)}" to "${m.text.slice(0, 80)}"`);
  }
});

function closePop() {
  $(".pop")?.remove();
  if (S.pop) frameWin()?.postMessage({ pl: "deselect" }, "*");
  S.pop = null;
}

const MOTION_CSS = `@keyframes plFloat{50%{transform:translateY(-8px)}}@keyframes plPulse{50%{transform:scale(1.045)}}@keyframes plGlow{50%{filter:brightness(1.25) drop-shadow(0 0 14px currentColor)}}@keyframes plSway{25%{transform:rotate(-2.5deg)}75%{transform:rotate(2.5deg)}}`;

// Each choice: [label, css, words for the prompt]
const POLISH = {
  weight: [["Light", { "font-weight": "300" }], ["Regular", { "font-weight": "400" }], ["Bold", { "font-weight": "700" }], ["Black", { "font-weight": "900" }]],
  case: [["Aa", { "text-transform": "none" }, "sentence case"], ["AA", { "text-transform": "uppercase" }, "all caps"], ["aa", { "text-transform": "lowercase" }, "lowercase"]],
  align: [["Left", { "text-align": "left" }], ["Center", { "text-align": "center" }], ["Right", { "text-align": "right" }]],
  tracking: [["Tight", { "letter-spacing": "-0.03em" }, "tight letter-spacing (-0.03em)"], ["Normal", { "letter-spacing": "0" }, "normal letter-spacing"], ["Wide", { "letter-spacing": "0.12em" }, "wide letter-spacing (0.12em)"]],
  corners: [["Sharp", { "border-radius": "0" }, "sharp corners"], ["Soft", { "border-radius": "10px" }, "10px rounded corners"], ["Pill", { "border-radius": "999px" }, "pill-shaped corners"]],
  shadow: [["None", { "box-shadow": "none" }, "no shadow"], ["Soft", { "box-shadow": "0 18px 40px -12px rgba(0,0,0,.35)" }, "a soft deep shadow"], ["Hard", { "box-shadow": "6px 6px 0 currentColor" }, "a hard offset shadow"]],
  padding: [["Snug", { padding: "8px 14px" }, "snug padding"], ["Roomy", { padding: "20px 32px" }, "roomy padding"], ["Huge", { padding: "40px 56px" }, "generous padding"]],
  motion: [["Still", { animation: "none" }, "no animation"], ["Float", { animation: "plFloat 4s ease-in-out infinite" }, "a slow 4s float"], ["Pulse", { animation: "plPulse 2.2s ease-in-out infinite" }, "a gentle 2.2s pulse"], ["Glow", { animation: "plGlow 2.8s ease-in-out infinite" }, "a soft 2.8s glow"], ["Sway", { animation: "plSway 5s ease-in-out infinite" }, "a slow 5s sway"]],
};
const POLISH_NAME = { weight: "Weight", case: "Case", align: "Align", tracking: "Spacing", corners: "Corners", shadow: "Shadow", padding: "Padding", motion: "Motion" };

function openPop(info) {
  $(".pop")?.remove();
  const sp = S.chosen.spec, kind = kindOf(info), label = describeEl(info);
  S.pop = { info };
  const swatches = (op) => sp.palette.map((c) => `<button type="button" class="pc" data-op="${op}" data-v="${c.hex}" title="${esc(c.name)} ${c.hex}" style="background:${c.hex}"></button>`).join("")
    + `<label class="pc custom" title="Any color"><input type="color" data-op="${op}" value="#e4442b"></label>`;
  const seg = (key) => `<div class="pop-row"><span>${POLISH_NAME[key]}</span><div class="seg mini">${POLISH[key].map((c, i) => `<button type="button" data-polish="${key}" data-i="${i}">${c[0]}</button>`).join("")}</div></div>`;
  const tabs = [
    ["text", "Text"], ["color", "Color"], ["shape", "Shape"], ["motion", "Motion"], ["ai", "AI"],
  ];
  const first = kind === "text" ? "text" : kind === "graphic" ? "color" : kind === "action" ? "shape" : "ai";
  const pop = document.createElement("div");
  pop.className = "pop";
  pop.innerHTML = `
    <div class="pop-h"><b>${label}</b><span>${esc(info.font)} · ${Math.round(info.size)}px</span><button type="button" class="pop-x" aria-label="Close">×</button></div>
    <div class="pop-tabs">${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" class="${k === first ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="pop-page" data-page="text">
      ${info.hasText ? `<button type="button" class="pop-main" data-op="text">Edit text on the design</button>` : ""}
      <div class="pop-row"><span>Size</span><div class="seg mini"><button type="button" data-op="size" data-v="0.8">−−</button><button type="button" data-op="size" data-v="0.92">−</button><button type="button" data-op="size" data-v="1.1">+</button><button type="button" data-op="size" data-v="1.3">++</button></div></div>
      ${seg("weight")}${seg("case")}${seg("align")}${seg("tracking")}
      <div class="pop-row"><span>Font</span><button type="button" class="pb" data-op="font" data-v="display">${esc(sp.typography.display)}</button><button type="button" class="pb" data-op="font" data-v="body">${esc(sp.typography.body)}</button></div>
    </div>
    <div class="pop-page" data-page="color">
      <div class="pop-row"><span>Text</span>${swatches("color")}</div>
      <div class="pop-row"><span>Fill</span>${swatches("bg")}<button type="button" class="pc pc-none" data-op="bg" data-v="transparent" title="No fill"></button></div>
      <div class="pop-row"><span>Border</span>${swatches("border")}<button type="button" class="pc pc-none" data-op="border" data-v="none" title="No border"></button></div>
      <div class="pop-row"><span>Fade</span><div class="seg mini"><button type="button" data-op="opacity" data-v="1">100%</button><button type="button" data-op="opacity" data-v="0.75">75%</button><button type="button" data-op="opacity" data-v="0.5">50%</button></div></div>
    </div>
    <div class="pop-page" data-page="shape">
      ${seg("corners")}${seg("shadow")}${seg("padding")}
      <div class="pop-row"><span></span><button type="button" class="pb" data-op="hide">Hide it</button></div>
    </div>
    <div class="pop-page" data-page="motion">${seg("motion")}<p class="pop-note">Runs on this element only. Prompts will describe it.</p></div>
    <div class="pop-page" data-page="ai">
      <div class="pop-chips">${AI_CHIPS[kind].map((c) => `<button type="button" class="chip" data-ai="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <form><input maxlength="300" placeholder="Tell AI what to change here…"><button type="submit" class="pb">Go</button></form>
    </div>`;
  document.body.append(pop);
  const showTab = (k) => {
    pop.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === k));
    pop.querySelectorAll(".pop-page").forEach((p) => (p.hidden = p.dataset.page !== k));
    place();
  };
  pop.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

  // Place it next to the element, in page coordinates.
  function place() {
    const fr = S.frame.getBoundingClientRect();
    const s = fr.width / Number(getComputedStyle(S.frame).getPropertyValue("--w"));
    const r = info.rect;
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let x = fr.left + (r.x + r.w) * s + 14;
    if (x + pw > innerWidth - 12) x = fr.left + r.x * s - pw - 14;
    if (x < 12) x = Math.min(innerWidth - pw - 12, Math.max(12, fr.left + r.x * s));
    const y = Math.max(12, Math.min(innerHeight - ph - 12, fr.top + r.y * s));
    pop.style.left = x + scrollX + "px";
    pop.style.top = y + scrollY + "px";
  }
  showTab(first);

  const send = (msg) => frameWin()?.postMessage(msg, "*");
  const what = `${label}${info.text ? ` "${info.text.slice(0, 50)}"` : ""}`;
  const style = (css, text, ids = [info.id]) => {
    snapshot();
    for (const id of ids) {
      S.ed.setStyle(id, css);
      send({ pl: "style", id, css });
    }
    record(`${what}: ${text}`);
  };
  // Text color should cover the whole element, even child spans that set their own.
  const withKids = () => [info.id, ...[...(S.ed.el(info.id)?.querySelectorAll("[data-pl]") || [])].slice(0, 80).map((e) => e.dataset.pl)];
  const colorName = (v) => {
    const c = sp.palette.find((p) => p.hex.toLowerCase() === v.toLowerCase());
    return c ? `${c.name} ${c.hex}` : v;
  };
  const colorOp = (op, v) => {
    if (op === "color") style({ color: v }, `text color ${colorName(v)}`, withKids());
    if (op === "bg") style({ background: v }, v === "transparent" ? "fill removed" : `fill ${colorName(v)}`);
    if (op === "border") style({ border: v === "none" ? "none" : `2px solid ${v}` }, v === "none" ? "border removed" : `2px border in ${colorName(v)}`);
  };

  pop.querySelector(".pop-x").onclick = closePop;
  pop.querySelectorAll("button[data-op]").forEach((b) => (b.onclick = () => {
    const v = b.dataset.v;
    switch (b.dataset.op) {
      case "text":
        S.textEdit = { id: info.id, before: info.text, label };
        send({ pl: "text", id: info.id });
        pop.remove();
        S.pop = null;
        break;
      case "size": {
        const px = Math.max(6, Math.round(info.size * Number(v)));
        info.size = px;
        pop.querySelector(".pop-h span").textContent = `${info.font} · ${px}px`;
        style({ "font-size": px + "px" }, `size ${px}px`);
        break;
      }
      case "font": {
        const name = v === "display" ? sp.typography.display : sp.typography.body;
        info.font = name;
        pop.querySelector(".pop-h span").textContent = `${name} · ${Math.round(info.size)}px`;
        style({ "font-family": `'${name}', ${v === "display" ? "serif" : "sans-serif"}` }, `set in ${name}`);
        break;
      }
      case "opacity":
        style({ opacity: v }, `opacity ${Math.round(v * 100)}%`);
        break;
      case "hide":
        style({ display: "none" }, "removed");
        closePop();
        break;
      default:
        colorOp(b.dataset.op, v);
    }
  }));
  pop.querySelectorAll("input[type=color][data-op]").forEach((inp) => {
    inp.onchange = () => {
      inp.parentElement.style.background = inp.value;
      colorOp(inp.dataset.op, inp.value);
    };
  });
  pop.querySelectorAll("[data-polish]").forEach((b) => (b.onclick = () => {
    const [name, css, words] = POLISH[b.dataset.polish][Number(b.dataset.i)];
    b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    if (b.dataset.polish === "motion" && !S.ed.doc.querySelector("style[data-pl-anim]")) {
      const st = S.ed.doc.createElement("style");
      st.setAttribute("data-pl-anim", "");
      st.textContent = MOTION_CSS;
      S.ed.doc.head.append(st);
      send({ pl: "addcss", css: MOTION_CSS });
    }
    style(css, words || `${POLISH_NAME[b.dataset.polish].toLowerCase()} ${name.toLowerCase()}`);
  }));

  const runAI = async (instruction) => {
    if (!instruction) return;
    const form = pop.querySelector("form");
    pop.classList.add("working");
    form.querySelector("input").value = instruction;
    form.querySelector("input").disabled = true;
    form.querySelector("button").textContent = "Working…";
    try {
      const out = await post("/api/edit", { brief: S.brief, reading: S.chosen, snippet: S.ed.snippet(info.id), css: S.ed.css(), instruction });
      const fresh = await withPhotos(out.html);
      if (!pop.isConnected) return;
      snapshot();
      if (!S.ed.replace(info.id, fresh)) throw new Error("Couldn't place that change.");
      closePop();
      rerender();
      record(`${what}: ${out.summary || instruction}`);
    } catch (err) {
      toast(err.message, true);
      if (!pop.isConnected) return;
      pop.classList.remove("working");
      form.querySelector("input").disabled = false;
      form.querySelector("button").textContent = "Go";
    }
  };
  pop.querySelectorAll("[data-ai]").forEach((b) => (b.onclick = () => runAI(b.dataset.ai)));
  pop.querySelector("form").onsubmit = (e) => { e.preventDefault(); runAI(e.target.querySelector("input").value.trim()); };
}

document.addEventListener("mousedown", (e) => {
  if (S.pop && !e.target.closest(".pop") && !e.target.closest(".viewer .frame")) closePop();
});
addEventListener("keydown", (e) => e.key === "Escape" && S.pop && closePop());

async function applyChanges() {
  const r = S.chosen;
  const edited = r.spec.palette.some((c, i) => c.hex.toLowerCase() !== S.original[i]);
  const note = [$("#note").value.trim(), S.edits.length ? `Keep these hand edits: ${S.edits.join("; ")}` : ""].filter(Boolean).join("\n");
  const changes = {
    palette: edited ? r.spec.palette.map((c) => ({ hex: c.hex, role: c.role })) : [],
    tweaks: [...S.tweaks].map(([k, v]) => `${k}: ${v}`),
    note,
  };
  const btn = $("#apply");
  btn.disabled = true;
  btn.textContent = "Rebuilding…";
  $("#write").disabled = true;
  try {
    const out = await post("/api/refine", { brief: S.brief, reading: r, changes });
    const round = S.rounds.find((x) => x.readings.some((y) => y.id === r.id));
    out.reading.id = `${r.id}r${Date.now().toString(36).slice(-4)}`;
    if (round) round.readings.push(structuredClone(out.reading));
    S.chosen = out.reading;
    S.original = out.reading.spec.palette.map((c) => c.hex.toLowerCase());
    S.tweaks = new Map();
    S.edits = [];
    S.undo = [];
    S.ed = null;
    S.saved = null;
    showFocus(out.changed || []);
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
    btn.textContent = "Rebuild with changes";
    $("#write").disabled = false;
  }
}

// ---------- prompts ----------

const loadedFonts = new Set();
function loadFont(name) {
  if (!name || loadedFonts.has(name)) return;
  loadedFonts.add(name);
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}&display=swap`;
  document.head.append(l);
}

// Prompts are written in the background while the person looks and edits,
// so "Write my prompts" is usually instant.
function adjustments() {
  return { tweaks: [...S.tweaks].map(([k, v]) => `${k}: ${v}`), note: $("#note")?.value.trim() || "" };
}

// The prompts are written from the design as saved, so a new save (a recolor,
// an edit) means new prompts, even when the spec and edit list look the same.
const promptDesign = () => (S.saved?.html || S.html[S.chosen?.id] || "").slice(0, 150000);

function promptKey() {
  return JSON.stringify([S.chosen?.spec, S.saved?.edits || [], adjustments(), promptDesign()]);
}

function prefetchPrompts() {
  const key = promptKey();
  if (S.job?.key === key) return S.job.promise;
  const promise = post("/api/prompt", { brief: S.brief, reading: S.chosen, edits: S.saved?.edits || [], adjust: adjustments(), images: imageRecords(), design: promptDesign() });
  promise.catch(() => {});
  S.job = { key, promise };
  return promise;
}

function promptsChanged() {
  clearTimeout(S.jobTimer);
  S.jobTimer = setTimeout(() => S.chosen && prefetchPrompts(), 4000);
}

async function writePrompts() {
  closePop();
  if (unsaved()) markSaved();
  clearTimeout(S.jobTimer);
  const btn = $("#write");
  btn.disabled = true;
  btn.innerHTML = "Writing…";
  $("#apply").disabled = true;
  try {
    const out = await prefetchPrompts().catch((err) => {
      S.job = null;
      throw err;
    });
    showOutput(out);
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
    btn.innerHTML = `Write my prompts <span aria-hidden="true">→</span>`;
    syncSave();
  }
}

// ---------- free renders of image prompts by open models ----------
// Claude writes the prompt; an open image model draws it. The recipe (model,
// exact prompt, seed, size, steps) is kept with every image, and the same
// recipe on the same model draws the same image.

function renderPanel(p, st, canvas) {
  const native = p.target === "flux", r = st?.recipe, working = st?.status === "working";
  const ratio = r ? `${r.width} / ${r.height}` : `${canvas.w} / ${canvas.h}`;
  const fast = Boolean(S.images?.fast), queue = Boolean(S.images?.queue);
  const idle = !fast && !queue ? "Image rendering isn't set up on this server."
    : native && fast ? "Rendering with an open model…" : "See what a free open model makes of this prompt.";
  const fig = st?.image
    ? `<img src="${st.image}" alt="Open-model render of the ${esc(p.label)} prompt">`
    : `<div class="render-wait${working ? " on" : ""}"><span>${esc(working ? st.note : idle)}</span></div>`;
  return `
    <figure class="render-fig" style="aspect-ratio:${ratio}">${fig}</figure>
    <div class="render-side">
      <h4 class="kh">${native ? "Rendered by an open model" : "Try it on an open model"}</h4>
      ${r ? `
        <p class="render-model">${esc(r.model)}<span>${esc(r.provider)}</span></p>
        <dl class="recipe"><dt>Seed</dt><dd>${esc(r.seed)}</dd><dt>Size</dt><dd>${r.width}×${r.height}</dd><dt>Steps</dt><dd>${r.steps}</dd></dl>
        <p class="render-note">${st.image ? `This exact prompt with this seed and size on ${esc(r.model)} draws this exact image. The recipe is the record.` : "Recipe locked in. Waiting for the image."}</p>`
      : `<p class="render-note">${native ? "Claude wrote this prompt for FLUX, an open-weight image model. Parallume renders it free and keeps the exact recipe." : "A free render, so you can judge the prompt before spending credits in the paid tool."}${!fast && queue ? " This server has no fast image model yet, so renders go through AI Horde, a free volunteer GPU queue that can take several minutes." : ""}</p>`}
      ${st?.status === "error" ? `<p class="render-err">${esc(st.note)}</p>` : ""}
      <div class="render-actions">
        ${st?.image
          ? `<button class="pb" type="button" data-r="seed">New seed</button><button class="pb" type="button" data-r="copy">Copy recipe</button><a class="pb" download="parallume-${esc(p.target)}-${esc(r.seed)}.${/webp/.test(st.image.slice(5, 20)) ? "webp" : "jpg"}" href="${st.image}">Download</a>`
          : fast || queue ? `<button class="pb" type="button" data-r="go"${working ? " disabled" : ""}>${working ? "Rendering…" : fast ? "Render free" : "Render in the free queue"}</button>` : ""}
      </div>
    </div>`;
}

async function renderPrompt(p, seed, redraw) {
  const st = { status: "working", note: "Sending the prompt to the open model…" };
  S.renders.set(p.prompt, st);
  redraw();
  const t0 = Date.now();
  try {
    const c = S.brief.canvas;
    let r = await post("/api/render", { prompt: p.prompt, width: c.w, height: c.h, ...(seed != null ? { seed } : {}) });
    st.recipe = r.recipe;
    const ticket = r.ticket;
    while (!r.done) {
      if (S.renders.get(p.prompt) !== st) return;
      if (Date.now() - t0 > 15 * 60 * 1000) throw new Error("The free GPU queue is too slow right now. Try again later.");
      st.note = r.position ? `In the free GPU queue, ${r.position} ahead${r.wait ? `, about ${r.wait}s` : ""}.` : r.wait ? `Drawing, about ${r.wait}s left.` : "Waiting for a free GPU…";
      redraw();
      await new Promise((ok) => setTimeout(ok, 4000));
      r = await post("/api/render", { ticket });
    }
    st.recipe = { ...st.recipe, ...(r.recipe || {}), ...(r.actual?.model ? { model: r.actual.model } : {}), ...(r.actual?.seed != null ? { seed: r.actual.seed } : {}) };
    Object.assign(st, { status: "done", image: r.image });
    S.renderLog.push({ target: p.target, at: new Date().toISOString(), ...st.recipe });
  } catch (err) {
    Object.assign(st, { status: "error", note: err.message });
  }
  if (S.renders.get(p.prompt) === st) redraw();
}

function copy(text, what = "Copied") {
  navigator.clipboard.writeText(text).then(() => toast(what), () => toast("Couldn't copy. Select the text instead.", true));
}

function showOutput(out) {
  S.view = "output";
  S.out = out;
  const r = S.chosen, kit = out.styleKit;
  S.frame = null;
  kit.fonts.forEach((f) => loadFont(f.name));
  stage.innerHTML = `
    <div class="out">
      <div class="side">
        <button class="link" type="button" id="back">← Keep shaping</button>
        ${frameHTML()}
        <h3>${esc(r.title)}</h3>
        <p style="margin:0;color:var(--ink-2);font-size:15px">${esc(r.plain)}</p>
      </div>
      <div>
        <div class="tabs" role="tablist">${out.prompts.map((p, i) => `<button class="tab" role="tab" type="button" aria-selected="${i === 0}" data-i="${i}">${esc(p.label)}</button>`).join("")}</div>
        <div class="prompt-box"><button class="copy" type="button">Copy</button><pre id="promptText"></pre></div>
        <div class="render" id="render" hidden></div>
        <div class="kit">
          <div class="full"><h4 class="kh">Palette</h4><div class="kit-colors">${kit.palette.map((c) => `
            <button class="kc" type="button" data-hex="${c.hex}"><i style="background:${c.hex}"></i><b>${esc(c.name)}</b><span>${c.hex} · ${esc(c.role)}</span></button>`).join("")}</div></div>
          <div><h4 class="kh">Type</h4>${kit.fonts.map((f) => `
            <div class="font-row"><span class="aa" style="font-family:'${esc(f.name)}'">Aa</span><div><b>${esc(f.name)}</b><span>${esc(f.role)} — ${esc(f.note)}</span></div></div>`).join("")}</div>
          <div>
            <h4 class="kh">Search words</h4><div class="kw">${kit.keywords.map((k) => `<span class="chip">${esc(k)}</span>`).join("")}</div>
            <h4 class="kh">Motion</h4><p style="margin:0;font-size:14.5px">${esc(kit.motion)}</p>
          </div>
          <div class="full avoid"><h4 class="kh">Kept out</h4><ul>${out.avoid.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div>
        </div>
      </div>
    </div>`;

  const frame = $(".side .frame", stage);
  sizer.observe(frame);
  frame.onclick = () => openLightbox(S.html[r.id]);
  previewInto(r, frame);

  let current = 0;
  const drawRender = () => {
    const box = $("#render", stage), p = out.prompts[current];
    if (!box) return;
    box.hidden = p?.kind !== "image";
    if (box.hidden) return;
    const st = S.renders.get(p.prompt);
    box.innerHTML = renderPanel(p, st, S.brief.canvas);
    const btn = (k) => $(`[data-r="${k}"]`, box);
    if (btn("go")) btn("go").onclick = () => renderPrompt(p, undefined, drawRender);
    if (btn("seed")) btn("seed").onclick = () => renderPrompt(p, Math.floor(Math.random() * 2147483646), drawRender);
    if (btn("copy")) btn("copy").onclick = () => copy(JSON.stringify(st.recipe, null, 2), "Recipe copied");
  };
  const show = (i) => {
    current = i;
    $("#promptText").textContent = out.prompts[i]?.prompt || "";
    $$(".tab", stage).forEach((t) => t.setAttribute("aria-selected", String(Number(t.dataset.i) === i)));
    drawRender();
  };
  show(0);
  // The FLUX prompt was written for the open model we can run, so draw it right away.
  const native = out.prompts.find((p) => p.target === "flux");
  if (native && S.images?.fast && !S.renders.has(native.prompt)) renderPrompt(native, undefined, drawRender);
  $$(".tab", stage).forEach((t) => (t.onclick = () => show(Number(t.dataset.i))));
  $(".copy", stage).onclick = () => copy(out.prompts[current].prompt, `${out.prompts[current].label} prompt copied`);
  $$(".kc", stage).forEach((el) => (el.onclick = () => copy(el.dataset.hex, `${el.dataset.hex} copied`)));
  $("#back").onclick = () => showFocus();
  scrollTo({ top: 0, behavior: "smooth" });
}

// ---------- start ----------

function start(text) {
  S.text = text.trim().slice(0, 2000);
  if (!S.text) return input.focus();
  S.answers = [];
  S.medium = null;
  S.brief = null;
  stopPreviews();
  S.rounds = [];
  S.fresh = 0;
  S.html = {};
  S.chosen = null;
  S.out = null;
  const kit = STARTERS[S.text];
  if (kit && kit.readings.every((r) => starterPages[r.file])) openStarter(kit);
  else understand();
}

// The example requests open with their first round already made.
const starterPages = {};
const starterHTML = (file) => (starterPages[file] ||= fetch(`/examples/${file}.html`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status)))));
for (const kit of Object.values(STARTERS)) kit.readings.forEach((r) => starterHTML(r.file).catch(() => delete starterPages[r.file]));

async function openStarter(kit) {
  const brief = structuredClone(kit.brief);
  brief.questionsLeft = 5;
  brief.text = S.text;
  brief.canvas = brief.medium === "website" ? { w: 1280, h: 800 } : { w: brief.format.width, h: brief.format.height };
  S.brief = brief;
  S.view = "readings";
  ask.hidden = true;
  work.hidden = false;
  $("#saidText").textContent = S.text;
  S.rounds.push({ n: 1, label: "First directions", answered: 0, canvas: brief.canvas, medium: brief.medium, readings: [] });
  renderHeard();
  renderShell(false);
  scrollTo({ top: 0, behavior: "smooth" });
  let pages;
  try {
    pages = await Promise.all(kit.readings.map((r) => starterHTML(r.file)));
  } catch {
    S.rounds = [];
    S.brief = null;
    return understand();
  }
  if (S.brief !== brief) return; // they moved on meanwhile
  kit.readings.forEach(({ file, ...r }, i) => {
    S.html[`1${r.id}`] = pages[i];
    addReading(structuredClone(r));
  });
  renderQuestion();
  renderNone();
}

$("#askForm").onsubmit = (e) => { e.preventDefault(); start(input.value); };
input.addEventListener("input", autosize);
window.addEventListener("resize", autosize);
document.fonts?.ready.then(autosize);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); start(input.value); }
});
$$("[data-try]").forEach((b) => (b.onclick = () => { input.value = b.dataset.try; autosize(); start(input.value); }));
$("#editSaid").onclick = () => {
  stopPreviews();
  work.hidden = true;
  ask.hidden = false;
  input.value = S.text;
  autosize();
  input.focus();
};

// ---------- a refresh keeps your place ----------
// The session lives in this tab until the logo is clicked, which starts over.

const KEEP = "parallume:session";
let leaving = false;

function forget() {
  try { sessionStorage.removeItem(KEEP); } catch {}
}

function keep() {
  if (leaving) return;
  try {
    const view = work.hidden ? "ask" : S.view;
    if (view === "ask" && !input.value.trim()) return forget();
    sessionStorage.setItem(KEEP, JSON.stringify({
      v: 1, view, typed: input.value, y: scrollY,
      text: S.text, brief: S.brief, rounds: S.rounds, fresh: S.fresh, answers: S.answers, medium: S.medium,
      html: S.html, chosen: S.chosen, original: S.original, tweaks: [...S.tweaks], edits: S.edits, saved: S.saved,
      draft: S.ed && S.chosen ? S.ed.clean() : null, note: $("#note")?.value || "",
      out: S.out, renderLog: S.renderLog, inflight: S.inflight,
    }));
  } catch {}
}

function restore() {
  let k = null;
  try { k = JSON.parse(sessionStorage.getItem(KEEP) || "null"); } catch {}
  if (!k || k.v !== 1) return false;
  if (k.view === "ask") {
    input.value = k.typed || "";
    autosize();
    return true;
  }
  Object.assign(S, {
    text: k.text || "", brief: k.brief, rounds: k.rounds || [], fresh: k.fresh || 0, answers: k.answers || [], medium: k.medium || null,
    html: k.html || {}, chosen: k.chosen, original: k.original, tweaks: new Map(k.tweaks || []), edits: k.saved?.edits || [], saved: k.saved,
    out: k.out, renderLog: k.renderLog || [],
  });
  if (!S.text) return false;
  input.value = S.text;
  autosize();
  ask.hidden = true;
  work.hidden = false;
  $("#saidText").textContent = S.text;

  // Directions were still being thought up: ask again from the same place.
  const last = S.rounds.at(-1);
  if (k.inflight || (last && !last.readings.length) || !S.brief) {
    if (last && (k.inflight || !last.readings.length)) S.rounds.pop();
    if (!S.rounds.length && STARTERS[S.text]) start(S.text);
    else understand(k.inflight || {});
    return true;
  }

  if ((k.view === "focus" || k.view === "output") && S.chosen) {
    if (k.view === "output" && S.out) showOutput(S.out);
    else {
      showFocus();
      S.edits = k.edits || [];
      if (k.draft && S.ed && k.draft !== S.saved?.html) startEditor(k.draft, false);
      renderEdits();
      syncSave();
      for (const [key, v] of S.tweaks) $$(`.seg[data-k="${key}"] button`, stage).forEach((b) => b.classList.toggle("on", b.dataset.v === v));
      if (k.note) { $("#note").value = k.note; $("#note").dispatchEvent(new Event("input")); }
    }
  } else showReadings();
  requestAnimationFrame(() => scrollTo(0, k.y || 0));
  return true;
}

addEventListener("pagehide", keep);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && keep());
$(".mark").addEventListener("click", () => {
  leaving = true;
  forget();
});

fetch("/api/health").then((r) => r.json()).then((h) => { S.images = h.images || {}; if (!h.ready) $("#keyNote").hidden = false; }).catch(() => {});
if (!restore()) input.focus();
