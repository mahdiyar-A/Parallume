// Parallume front end: ask → three readings (live previews) → shape one → prompts.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = {
  text: "",
  brief: null,       // understanding minus readings
  readings: [],
  answers: [],
  medium: null,      // forced medium, if the person picked one
  html: {},          // reading id -> finished preview HTML
  chosen: null,      // reading being shaped
  original: null,    // palette before hand edits
  tweaks: new Set(),
  busy: false,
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

function autosize() {
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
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
  if (!input.value && document.activeElement !== input) input.placeholder = PLACEHOLDERS[phI++ % PLACEHOLDERS.length];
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

function frameHTML(extra = "") {
  const c = S.brief?.canvas || { w: 1280, h: 800 };
  const phone = S.brief?.medium === "app" && c.w < 1000 ? " phone" : "";
  return `<div class="frame${phone} ${extra}" style="--w:${c.w};--h:${c.h}">
    <div class="shimmer"></div>
    <iframe sandbox="allow-scripts" title="Design preview" tabindex="-1"></iframe>
    <iframe sandbox="allow-scripts" title="Design preview" tabindex="-1"></iframe>
    <div class="ticker"></div>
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
  back.srcdoc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + noBar) : noBar + html;
}

function showError(frame, msg, retry) {
  frame.insertAdjacentHTML("beforeend", `<div class="err"><div>${esc(msg)}<br><button class="link" type="button">Try again</button></div></div>`);
  $(".err button", frame).onclick = (e) => {
    e.stopPropagation();
    $(".err", frame).remove();
    retry();
  };
}

async function streamPreview(reading, frame) {
  frame._ctl?.abort();
  const ctl = (frame._ctl = new AbortController());
  frame.classList.remove("done");
  sizer.observe(frame);
  let raw = "", last = 0, timer = null;
  const ticker = $(".ticker", frame);
  const render = () => {
    timer = null;
    last = Date.now();
    const html = cleanHTML(raw);
    if (/<\/style>/i.test(html)) paint(frame, html);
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
          const tail = raw.slice(-420).split("\n").slice(-5).join("\n");
          ticker.innerHTML = `<b>drafting</b>  ${esc(raw.length.toLocaleString())} chars\n${esc(tail)}`;
          if (!timer) timer = setTimeout(render, Math.max(0, 1600 - (Date.now() - last)));
        } else if (ev.t === "error") failed = ev.message;
      }
    }
    clearTimeout(timer);
    if (failed) throw new Error(failed);
    const html = cleanHTML(raw);
    if (!/<\w/.test(html)) throw new Error("The preview came back empty.");
    S.html[reading.id] = html;
    paint(frame, html);
    frame.classList.add("done");
    return html;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") return null;
    frame.classList.add("done");
    showError(frame, err.message, () => streamPreview(reading, frame));
    return null;
  }
}

function openLightbox(html) {
  if (!html) return;
  const c = S.brief.canvas;
  const lb = $("#lightbox"), box = $(".lb-frame", lb);
  const vw = innerWidth * 0.94, vh = innerHeight * 0.9;
  const web = S.brief.medium === "website";
  const s = web ? Math.min(1, vw / c.w) : Math.min(vw / c.w, vh / c.h);
  const h = web ? Math.min(vh / s, 2400) : c.h;
  box.style.width = c.w * s + "px";
  box.style.height = h * s + "px";
  box.innerHTML = `<iframe sandbox="allow-scripts" title="Full preview" style="width:${c.w}px;height:${h}px;transform:scale(${s})"></iframe>`;
  $("iframe", box).srcdoc = html;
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

async function understand(extra = {}) {
  if (S.busy) return;
  S.busy = true;
  ask.hidden = true;
  work.hidden = false;
  $("#saidText").textContent = S.text;
  $(".said").classList.add("thinking");
  $("#heard").innerHTML = "";
  for (const f of $$(".frame", stage)) f._ctl?.abort();
  S.html = {};
  const ratio = S.brief?.canvas ? `--w:${S.brief.canvas.w};--h:${S.brief.canvas.h}` : "--w:1280;--h:800";
  stage.innerHTML = `<p class="status" id="status">${STATUS[0]}</p>
    <div class="readings">${[1, 2, 3].map(() => `<div class="card ghost-card"><div class="frame" style="${ratio}"><div class="shimmer"></div></div><div><div class="bar t"></div><div class="bar"></div><div class="bar s"></div></div></div>`).join("")}</div>`;
  let i = 0;
  const st = setInterval(() => ($("#status") ? ($("#status").textContent = STATUS[++i % STATUS.length]) : clearInterval(st)), 2600);
  scrollTo({ top: 0, behavior: "smooth" });
  try {
    const out = await post("/api/understand", { text: S.text, medium: S.medium, answers: S.answers, ...extra });
    if (work.hidden) return; // they went back to edit while we were thinking
    const { readings, ...brief } = out;
    S.brief = brief;
    S.readings = readings;
    showReadings();
  } catch (err) {
    stage.innerHTML = `<p class="status" style="color:var(--red)">${esc(err.message)}</p><button class="ghost" type="button" id="retry">Try again</button>`;
    $("#retry").onclick = () => understand(extra);
  } finally {
    clearInterval(st);
    $(".said").classList.remove("thinking");
    S.busy = false;
  }
}

const MEDIUM_LABEL = { website: "Website", app: "App screen", poster: "Poster", social: "Social graphic" };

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

function showReadings() {
  renderHeard();
  const b = S.brief;
  const q = b.question?.text && b.question.chips?.length
    ? `<div class="ask-q"><span class="q">${esc(b.question.text)}</span>${b.question.chips.map((c) => `<button class="chip" type="button" data-answer="${esc(c)}">${esc(c)}</button>`).join("")}</div>`
    : "";
  const tall = b.canvas.h > b.canvas.w;
  stage.innerHTML = `${q}
    <div class="readings${tall ? " tall" : ""}">${S.readings.map((r, i) => `
      <article class="card" data-id="${r.id}">
        ${frameHTML()}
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
      </article>`).join("")}
    </div>
    <form class="none" id="noneForm">
      <input id="noneInput" maxlength="600" placeholder="None of these? Say what's off…">
      <button class="link" type="submit">Show me others</button>
    </form>`;

  $$("[data-answer]").forEach((el) => (el.onclick = () => {
    S.answers.push({ q: b.question.text, a: el.dataset.answer });
    understand();
  }));
  $("#noneForm").onsubmit = (e) => {
    e.preventDefault();
    understand({ rejected: { titles: S.readings.map((r) => r.title), feedback: $("#noneInput").value.trim() } });
  };
  for (const card of $$(".card", stage)) {
    const r = S.readings.find((x) => x.id === card.dataset.id);
    const frame = $(".frame", card);
    frame.onclick = () => openLightbox(S.html[r.id]);
    $(".pick", card).onclick = () => choose(r);
    streamPreview(r, frame);
  }
}

// ---------- shaping one direction ----------

const TWEAKS = ["Bolder", "Calmer", "Darker", "Lighter", "Warmer", "Cooler", "More playful", "More premium", "More motion", "Stiller"];

function choose(r) {
  S.chosen = structuredClone(r);
  S.original = r.spec.palette.map((c) => c.hex.toLowerCase());
  S.tweaks = new Set();
  showFocus();
}

function showFocus(changed = []) {
  const r = S.chosen, b = S.brief, sp = r.spec;
  const kind = b.medium === "app" && b.canvas.w < 1000 ? "app" : b.canvas.h > b.canvas.w ? "portrait" : "";
  stage.innerHTML = `
    <div class="focus${kind ? " narrow" : ""}">
      <div class="viewer ${kind}">${frameHTML()}</div>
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
        <h4>Palette <span style="text-transform:none;letter-spacing:0">· tap a color to change it</span></h4>
        <div class="swatches">${sp.palette.map((c, i) => `
          <div class="sw" data-i="${i}"><label style="background:${c.hex}"><input type="color" value="${c.hex}" aria-label="${esc(c.name)}"></label>
          <span>${esc(c.name)}</span><span class="hex">${c.hex}</span></div>`).join("")}
        </div>
        <h4>Push it</h4>
        <div class="tweaks">${TWEAKS.map((t) => `<button class="chip" type="button" data-tweak="${t}">${t}</button>`).join("")}</div>
        <textarea class="note" id="note" rows="1" maxlength="800" placeholder="Anything else? “bigger headline”, “add a menu section”…"></textarea>
        <div class="actions">
          <button class="ghost" type="button" id="apply" disabled>Apply changes</button>
          <button class="go" type="button" id="write">Write my prompts <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </div>`;

  const frame = $(".viewer .frame", stage);
  sizer.observe(frame);
  frame.onclick = () => openLightbox(S.html[r.id]);
  if (S.html[r.id]) { paint(frame, S.html[r.id]); frame.classList.add("done"); }
  else streamPreview(r, frame);

  const dirty = () => {
    const edited = sp.palette.some((c, i) => c.hex.toLowerCase() !== S.original[i]);
    $("#apply").disabled = !(edited || S.tweaks.size || $("#note").value.trim());
  };
  $$(".sw input", stage).forEach((inp) => {
    inp.oninput = () => {
      const sw = inp.closest(".sw"), i = Number(sw.dataset.i);
      const prev = sp.palette[i].hex;
      sp.palette[i].hex = inp.value;
      $("label", sw).style.background = inp.value;
      $(".hex", sw).textContent = inp.value;
      sw.classList.toggle("edited", inp.value.toLowerCase() !== S.original[i]);
      // Instant recolor of the live preview before the model refines it.
      if (S.html[r.id]) {
        S.html[r.id] = S.html[r.id].replace(new RegExp(prev.replace("#", "#?"), "gi"), (m) => (m.startsWith("#") ? inp.value : inp.value.slice(1)));
        clearTimeout(frame._recolor);
        frame._recolor = setTimeout(() => paint(frame, S.html[r.id]), 120);
      }
      dirty();
    };
  });
  $$("[data-tweak]", stage).forEach((el) => (el.onclick = () => {
    const t = el.dataset.tweak;
    S.tweaks.has(t) ? S.tweaks.delete(t) : S.tweaks.add(t);
    el.classList.toggle("on", S.tweaks.has(t));
    dirty();
  }));
  $("#note").oninput = (e) => { e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + "px"; dirty(); };
  $("#back").onclick = () => showReadings();
  $("#apply").onclick = applyChanges;
  $("#write").onclick = writePrompts;
}

async function applyChanges() {
  const r = S.chosen;
  const edited = r.spec.palette.some((c, i) => c.hex.toLowerCase() !== S.original[i]);
  const changes = {
    palette: edited ? r.spec.palette.map((c) => ({ hex: c.hex, role: c.role })) : [],
    tweaks: [...S.tweaks],
    note: $("#note").value.trim(),
  };
  const btn = $("#apply");
  btn.disabled = true;
  btn.textContent = "Reworking…";
  $("#write").disabled = true;
  try {
    const out = await post("/api/refine", { brief: S.brief, reading: r, changes });
    S.chosen = out.reading;
    S.original = out.reading.spec.palette.map((c) => c.hex.toLowerCase());
    S.tweaks = new Set();
    delete S.html[r.id];
    const i = S.readings.findIndex((x) => x.id === r.id);
    if (i >= 0) S.readings[i] = structuredClone(out.reading);
    showFocus(out.changed || []);
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
    btn.textContent = "Apply changes";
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

async function writePrompts() {
  const btn = $("#write");
  btn.disabled = true;
  btn.innerHTML = "Writing…";
  $("#apply").disabled = true;
  try {
    const out = await post("/api/prompt", { brief: S.brief, reading: S.chosen });
    showOutput(out);
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
    btn.innerHTML = `Write my prompts <span aria-hidden="true">→</span>`;
  }
}

function copy(text, what = "Copied") {
  navigator.clipboard.writeText(text).then(() => toast(what), () => toast("Couldn't copy. Select the text instead.", true));
}

function showOutput(out) {
  const r = S.chosen, kit = out.styleKit;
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
  $$(".kh", stage).forEach((h) => (h.style.cssText = "font:500 11.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:30px 0 12px"));

  const frame = $(".side .frame", stage);
  sizer.observe(frame);
  frame.onclick = () => openLightbox(S.html[r.id]);
  if (S.html[r.id]) { paint(frame, S.html[r.id]); frame.classList.add("done"); }
  else streamPreview(r, frame);

  let current = 0;
  const show = (i) => {
    current = i;
    $("#promptText").textContent = out.prompts[i]?.prompt || "";
    $$(".tab", stage).forEach((t) => t.setAttribute("aria-selected", String(Number(t.dataset.i) === i)));
  };
  show(0);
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
  understand();
}

$("#askForm").onsubmit = (e) => { e.preventDefault(); start(input.value); };
input.addEventListener("input", autosize);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); start(input.value); }
});
$$("[data-try]").forEach((b) => (b.onclick = () => { input.value = b.dataset.try; autosize(); start(input.value); }));
$("#editSaid").onclick = () => {
  for (const f of $$(".frame", stage)) f._ctl?.abort();
  work.hidden = true;
  ask.hidden = false;
  input.value = S.text;
  autosize();
  input.focus();
};

fetch("/api/health").then((r) => r.json()).then((h) => { if (!h.ready) $("#keyNote").hidden = false; }).catch(() => {});
input.focus();
