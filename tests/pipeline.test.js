import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startMock } from "./mock-anthropic.js";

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
  assert.deepEqual(await r.json(), { ok: true, ready: true, model: "claude-opus-5-5" });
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

test("photos rejects an empty request without searching", async () => {
  const { status } = await post("photos", { queries: [] });
  assert.equal(status, 400);
});

test("previews are told to request real photos by query", async () => {
  await post("preview", { brief, reading: { id: "a", spec: {} } });
  assert.match(mock.requests.at(-1).body.messages[0].content, /data-photo="search query"/);
});
