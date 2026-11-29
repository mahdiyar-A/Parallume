import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startMock } from "./mock-anthropic.js";
import { seedFor } from "../server/imagegen.js";

let mock, app, base;
const brief = { text: "a fancy bakery site", medium: "website", subject: "bakery", audience: "locals", goal: "orders", heard: ["fancy"], assumed: [], format: { name: "Desktop", width: 1280, height: 800 } };

before(async () => {
  mock = await startMock();
  process.env.ANTHROPIC_BASE_URL = mock.url;
  process.env.ANTHROPIC_API_KEY = "test-key";
  process.env.ANTHROPIC_MAX_RETRIES = "0";
  const { handle } = await import("../server/routes.js");
  app = http.createServer((req, res) => handle(new URL(req.url, "http://x").pathname.split("/").pop(), req, res));
  await new Promise((ok) => app.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); mock.close(); });

const post = async (name, body) => {
  const r = await fetch(`${base}/api/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
};

test("understand returns three cleaned readings and sends the right request", async () => {
  const { status, text } = await post("understand", { text: "a fancy bakery site" });
  assert.equal(status, 200, text);
  const out = JSON.parse(text);
  assert.deepEqual(out.readings.map((r) => r.id), ["a", "b", "c"]);
  assert.ok(out.readings.every((r) => r.spec.palette.every((c) => /^#[0-9a-f]{6}$/i.test(c.hex))), "invalid hex removed");
  assert.deepEqual(out.mediumOptions, ["poster"], "current medium removed from options");
  assert.deepEqual(out.canvas, { w: 1280, h: 800 });
  const req = mock.requests.at(-1);
  assert.equal(req.body.model, "claude-opus-5-5");
  assert.equal(req.body.fallbacks, "default");
  assert.match(req.headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
  assert.equal(req.body.output_config.format.type, "json_schema");
  assert.equal(req.body.output_config.effort, "low");
  assert.equal(req.body.system[0].cache_control.type, "ephemeral");
  assert.match(req.body.system[0].text, /generic AI look/);
  assert.equal(req.body.thinking, undefined);
  assert.equal(req.body.temperature, undefined);
});

test("understand passes answers, forced medium and rejections to the model", async () => {
  await post("understand", { text: "bakery", medium: "poster", answers: [{ q: "Bread or cakes?", a: "Cakes" }], rejected: { titles: ["Quiet Crumb"], feedback: "too beige" } });
  const msg = mock.requests.at(-1).body.messages[0].content;
  assert.match(msg, /confirmed the medium: poster/);
  assert.match(msg, /answered: "Cakes"/);
  assert.match(msg, /Quiet Crumb/);
  assert.match(msg, /too beige/);
});

test("questions come 3 first, then the last 2, and stop at 5 answered", async () => {
  const qa = (n) => Array.from({ length: n }, (_, i) => ({ q: `Q${i}`, a: `A${i}` }));
  const last = () => mock.requests.at(-1).body.messages[0].content;

  let out = JSON.parse((await post("understand", { text: "bakery" })).text);
  assert.deepEqual(out.questions.map((q) => q.text), ["Mostly bread or cakes?", "Walk-in or online?"], "empty questions dropped");
  assert.equal(out.questionsLeft, 5);
  assert.match(last(), /ask exactly 3 this round/);

  out = JSON.parse((await post("understand", { text: "bakery", answers: qa(3) })).text);
  assert.equal(out.questions.length, 2);
  assert.match(last(), /ask exactly 2 this round/);

  out = JSON.parse((await post("understand", { text: "bakery", answers: qa(4) })).text);
  assert.equal(out.questions.length, 1, "trimmed to the one question left");

  out = JSON.parse((await post("understand", { text: "bakery", answers: qa(8) })).text);
  assert.deepEqual(out.questions, [], "no questions once 5 are answered");
  assert.match(last(), /return \[\] and commit/);
  assert.match(last(), /answered: "A4"/);
  assert.doesNotMatch(last(), /answered: "A5"/, "answers past the cap are ignored");

  out = JSON.parse((await post("understand", { text: "bakery", rejected: { seen: [{ title: "X" }], count: 1 } })).text);
  assert.deepEqual(out.questions, [], "a fresh round asks nothing");
});

test("each round is told what was already shown so it does not repeat it", async () => {
  await post("understand", { text: "bakery", answers: [{ q: "Bread?", a: "Cakes" }], seen: [{ title: "Quiet Crumb", summary: "Editorial; palette #F5EFE3" }] });
  const msg = mock.requests.at(-1).body.messages[0].content;
  assert.match(msg, /Directions already shown[\s\S]*- Quiet Crumb: Editorial; palette #F5EFE3/);
  assert.match(msg, /not a variation of any direction above/);
});

test("every stage shares the identical cached system prompt", async () => {
  const systems = new Set(mock.requests.map((r) => r.body.system[0].text));
  assert.equal(systems.size, 1);
});

test("empty input is rejected without calling the model", async () => {
  const n = mock.requests.length;
  const { status } = await post("understand", { text: "   " });
  assert.equal(status, 400);
  assert.equal(mock.requests.length, n);
});

test("preview streams HTML as NDJSON and ends with done", async () => {
  const { status, text } = await post("preview", { brief, reading: { id: "a", title: "Quiet Crumb", spec: {} } });
  assert.equal(status, 200);
  const evs = text.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(evs.at(-1).t, "done");
  const html = evs.filter((e) => e.t === "d").map((e) => e.v).join("");
  assert.match(html, /<h1>Crumb<\/h1>/);
  const req = mock.requests.at(-1);
  assert.equal(req.body.output_config.effort, "low");
  assert.equal(req.body.output_config.format, undefined);
  assert.match(req.body.messages[0].content, /exactly 1280x800px/);
});

test("poster previews get the poster canvas", async () => {
  await post("preview", { brief: { ...brief, medium: "poster", format: { name: "24x36", width: 1080, height: 1620 } }, reading: { id: "a", spec: {} } });
  assert.match(mock.requests.at(-1).body.messages[0].content, /exactly 1080x1620px/);
});

test("refine keeps the reading id and reports changes", async () => {
  const { status, text } = await post("refine", { brief, reading: { id: "b", title: "Quiet Crumb", spec: {} }, changes: { tweaks: ["Darker"], palette: [{ hex: "#222222", role: "background" }] } });
  assert.equal(status, 200, text);
  const out = JSON.parse(text);
  assert.equal(out.reading.id, "b");
  assert.deepEqual(out.changed, ["Darker background"]);
  assert.match(mock.requests.at(-1).body.messages[0].content, /#222222 as background/);
});

test("refine with no changes is rejected", async () => {
  const { status } = await post("refine", { brief, reading: { id: "a", spec: {} }, changes: {} });
  assert.equal(status, 400);
});

test("prompt keeps only this medium's tools, in order, with labels", async () => {
  const { status, text } = await post("prompt", { brief, reading: { id: "a", title: "Quiet Crumb", spec: {} } });
  assert.equal(status, 200, text);
  const out = JSON.parse(text);
  assert.deepEqual(out.prompts.map((p) => p.target), ["claude", "v0"]);
  assert.equal(out.prompts[0].label, "Claude");
  assert.equal(out.styleKit.palette.length, 1);
});

test("an overloaded main model falls back to the backup Opus model", async () => {
  mock.behavior.refine = { status: 529, type: "overloaded_error", model: "claude-opus-5-5" };
  try {
    const { status, text } = await post("refine", { brief, reading: { id: "b", title: "Q", spec: {} }, changes: { tweaks: ["Darker"] } });
    assert.equal(status, 200, text);
    assert.equal(mock.requests.at(-1).body.model, "claude-opus-5");
    assert.equal(mock.requests.at(-2).body.model, "claude-opus-5-5");
  } finally {
    delete mock.behavior.refine;
  }
});

test("'Show me others' steers clear of every direction seen, three times at most", async () => {
  const seen = [{ title: "Quiet Crumb", summary: "Editorial; palette #F5EFE3 #111111; type Fraunces / Work Sans" }, { title: "Night Oven", summary: "Dark luxe" }];
  let r = await post("understand", { text: "bakery", rejected: { seen, feedback: "too beige", count: 1 } });
  assert.equal(r.status, 200, r.text);
  const msg = mock.requests.at(-1).body.messages[0].content;
  assert.match(msg, /- Quiet Crumb: Editorial; palette #F5EFE3/);
  assert.match(msg, /- Night Oven: Dark luxe/);
  assert.match(msg, /nothing like any direction above/);
  assert.match(msg, /too beige/);

  const n = mock.requests.length;
  r = await post("understand", { text: "bakery", rejected: { seen, count: 4 } });
  assert.equal(r.status, 429);
  assert.equal(mock.requests.length, n, "no model call past the cap");
});

test("refusals, auth errors and truncation become clear messages", async () => {
  mock.behavior.understand = { stop: "refusal" };
  let r = await post("understand", { text: "x" });
  assert.equal(r.status, 422);
  assert.match(JSON.parse(r.text).error, /declined/);

  mock.behavior.understand = { stop: "max_tokens" };
  r = await post("understand", { text: "x" });
  assert.equal(r.status, 502);

  mock.behavior.understand = { status: 401, type: "authentication_error" };
  r = await post("understand", { text: "x" });
  assert.equal(r.status, 401);
  assert.match(JSON.parse(r.text).error, /API key/);

  mock.behavior.preview = { status: 401, type: "authentication_error" };
  r = await post("preview", { brief, reading: { id: "a", spec: {} } });
  assert.equal(JSON.parse(r.text.trim().split("\n").at(-1)).t, "error");
  delete mock.behavior.understand;
  delete mock.behavior.preview;
});

// Runs last: it switches the fallback beta off for the rest of the process.
test("drops the fallback beta and retries if the API rejects it", async () => {
  mock.behavior.understand = { status: 400, type: "invalid_request_error", message: "fallbacks: unknown beta" };
  const n = mock.requests.length;
  await post("understand", { text: "x" });
  const tries = mock.requests.slice(n);
  assert.equal(tries.length, 2);
  assert.equal(tries[0].body.fallbacks, "default");
  assert.equal(tries[1].body.fallbacks, undefined);
  delete mock.behavior.understand;
});

test("health reports readiness and model", async () => {
  const r = await fetch(`${base}/api/health`);
  const h = await r.json();
  assert.equal(h.ok, true);
  assert.equal(h.ready, true);
  assert.equal(h.model, "claude-opus-5-5");
  assert.ok("fast" in h.images && "queue" in h.images, "reports which image models are available");
});

test("scanner hands over the brief and each reading as the JSON streams in", async () => {
  const { readingScanner } = await import("../server/pipeline.js");
  const full = JSON.stringify({ medium: "website", subject: 'a "quoted" {brace}', readings: [{ id: "x", title: "A {b} ]" }, { id: "y", title: "B \ slash" }, { id: "z", title: "C" }] });
  const seen = [];
  const scan = readingScanner((b) => seen.push("brief:" + b.subject), (r) => seen.push("reading:" + r.title));
  for (let i = 0; i < full.length; i += 5) scan(full.slice(i, i + 5));
  assert.deepEqual(seen, ['brief:a "quoted" {brace}', "reading:A {b} ]", "reading:B \ slash", "reading:C"]);
});

test("streaming understand sends brief, three readings, then the full result", async () => {
  const { status, text } = await post("understand", { text: "a fancy bakery site", stream: true });
  assert.equal(status, 200);
  const evs = text.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(evs.map((e) => e.t), ["brief", "reading", "reading", "reading", "done"]);
  assert.deepEqual(evs[0].brief.canvas, { w: 1280, h: 800 });
  assert.deepEqual(evs.slice(1, 4).map((e) => e.reading.id), ["a", "b", "c"]);
  assert.equal(evs[4].result.readings.length, 3);
});

test("edit reworks one element and returns markup", async () => {
  const { status, text } = await post("edit", { brief, reading: { id: "a", title: "Q", spec: {} }, snippet: "<h1 class=\"hero\">Bread</h1>", css: ".hero{}", instruction: "make it say fresh bread" });
  assert.equal(status, 200, text);
  assert.match(JSON.parse(text).html, /^<h1/);
  assert.match(mock.requests.at(-1).body.messages[0].content, /make it say fresh bread/);
});

test("hand edits are passed into the prompt stage", async () => {
  await post("prompt", { brief, reading: { id: "a", title: "Q", spec: {} }, edits: ['Headline text changed to "Fresh daily"'] });
  assert.match(mock.requests.at(-1).body.messages[0].content, /hand-tuned[\s\S]*Fresh daily/);
});

test("Overall feel picks and the note reach the prompt stage without a rebuild", async () => {
  await post("prompt", { brief, reading: { id: "a", title: "Q", spec: {} }, adjust: { tweaks: ["Mood: Bolder", "Light: Darker"], note: "add a menu section" } });
  const msg = mock.requests.at(-1).body.messages[0].content;
  assert.match(msg, /Overall feel: Mood: Bolder, Light: Darker/);
  assert.match(msg, /add a menu section/);
  await post("prompt", { brief, reading: { id: "a", title: "Q", spec: {} }, adjust: { tweaks: [], note: "" } });
  assert.doesNotMatch(mock.requests.at(-1).body.messages[0].content, /they asked for these changes/);
});

test("photos rejects an empty request without searching", async () => {
  const { status } = await post("photos", { queries: [] });
  assert.equal(status, 400);
});

test("previews are told to request real photos by query", async () => {
  await post("preview", { brief, reading: { id: "a", spec: {} } });
  assert.match(mock.requests.at(-1).body.messages[0].content, /data-photo="image prompt"/);
});

// ---------- open image models ----------

function withCloudflare(fn) {
  return async () => {
    Object.assign(process.env, { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_API_BASE: `${mock.url}/client/v4` });
    try { await fn(); } finally {
      for (const k of ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_BASE"]) delete process.env[k];
    }
  };
}

test("render rejects an empty prompt", async () => {
  const { status } = await post("render", { prompt: "   " });
  assert.equal(status, 400);
});

test("render draws with FLUX on Cloudflare and returns the exact recipe", withCloudflare(async () => {
  const { status, text } = await post("render", { prompt: "red riso poster --ar 4:5 --style raw", width: 1080, height: 1350 });
  assert.equal(status, 200);
  const out = JSON.parse(text);
  assert.equal(out.done, true);
  assert.match(out.image, /^data:image\/jpeg;base64,/);
  assert.equal(out.recipe.model, "FLUX.1 [schnell]");
  assert.equal(out.recipe.prompt, "red riso poster", "Midjourney flags stripped");
  assert.equal(out.recipe.seed, seedFor("red riso poster"), "seed comes from the prompt, so it is reproducible");
  const req = mock.requests.at(-1);
  assert.match(req.url, /\/accounts\/acct\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
  assert.equal(req.headers.authorization, "Bearer tok");
  assert.deepEqual(req.body, { prompt: "red riso poster", seed: out.recipe.seed, steps: 4 });

  const again = JSON.parse((await post("render", { prompt: "red riso poster", seed: 7 })).text);
  assert.equal(again.recipe.seed, 7);
}));

test("with a fast image model, preview photos are generated from Claude's prompt", withCloudflare(async () => {
  const out = JSON.parse((await post("photos", { queries: ["pizza overhead, walnut table"] })).text);
  assert.equal(out.source, "FLUX.1 [schnell]");
  assert.match(out.photos["pizza overhead, walnut table"], /^\/api\/image\?p=pizza%20overhead%2C%20walnut%20table&seed=\d+&o=landscape$/);
}));

test("long image prompts come back under the exact text the page sent", withCloudflare(async () => {
  const long = "gentle senior golden retriever mix lying on a knitted blanket by a sunlit window, eye-level 50mm portrait, warm natural light, soft shallow focus, calm cozy home corner";
  assert.ok(long.length > 140);
  const out = JSON.parse((await post("photos", { queries: [long] })).text);
  assert.deepEqual(Object.keys(out.photos), [long]);
}));

test("the image endpoint serves the generated bytes and its recipe", withCloudflare(async () => {
  const r = await fetch(`${base}/api/image?p=pizza&seed=5`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.match(r.headers.get("cache-control"), /immutable/);
  assert.equal(JSON.parse(decodeURIComponent(r.headers.get("x-recipe"))).seed, 5);
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), "fake-jpeg-bytes");
}));

test("the prompt stage gets the record of every photo and the FLUX target", async () => {
  const social = { ...brief, medium: "social", format: { name: "Instagram post", width: 1080, height: 1350 } };
  await post("prompt", { brief: social, reading: { id: "a", title: "T", spec: {} }, images: [{ query: "pizza overhead", source: "generated by FLUX.1 [schnell], seed 5" }] });
  const content = mock.requests.at(-1).body.messages[0].content;
  assert.match(content, /Photos in the design[\s\S]*"pizza overhead": generated by FLUX\.1 \[schnell\], seed 5/);
  assert.match(content, /Targets, in this order: flux/);
});
