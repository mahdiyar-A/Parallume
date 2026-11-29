// A tiny stand-in for the Anthropic Messages API (streaming SSE), so the whole
// pipeline can be tested offline without spending credits.
import http from "node:http";

const reading = (id, title, hex) => ({
  id, title, plain: `A ${title.toLowerCase()} take.`, whyFits: "Fits the words.",
  spec: {
    style: "Editorial",
    palette: [{ hex, name: "Main", role: "background" }, { hex: "#111111", name: "Ink", role: "text" }, { hex: "nothex", name: "Bad", role: "accent" }],
    typography: { display: "Fraunces", body: "Work Sans", treatment: "96px display" },
    layout: "Split hero", composition: "Z", motion: "600ms rise", texture: "grain", signature: "Big numerals", imagery: "SVG",
  },
});

export const FIXTURES = {
  understand: {
    medium: "website", mediumOptions: ["website", "poster"], subject: "bakery", audience: "locals", goal: "orders",
    heard: ["bakery", "fancy"], assumed: ["local audience"], format: { name: "Desktop", width: 1280, height: 800 },
    questions: [{ text: "Mostly bread or cakes?", chips: ["Bread", "Cakes"] }, { text: "Walk-in or online?", chips: ["Walk-in", "Online"] }, { text: "", chips: ["x"] }],
    readings: [reading("x", "Quiet Crumb", "#F5EFE3"), reading("y", "Night Oven", "#1A1410"), reading("z", "Sugar Riot", "#FFD3E0"), reading("w", "Extra", "#000000")],
  },
  refine: { reading: reading("q", "Quiet Crumb, darker", "#2B2420"), changed: ["Darker background"] },
  prompt: {
    prompts: [{ target: "v0", prompt: "V0 PROMPT" }, { target: "claude", prompt: "CLAUDE PROMPT" }, { target: "midjourney", prompt: "nope" }],
    styleKit: {
      palette: [{ hex: "#F5EFE3", name: "Flour", role: "background" }, { hex: "bad", name: "x", role: "y" }],
      fonts: [{ name: "Fraunces", role: "display", note: "warm" }], keywords: ["editorial"], motion: "slow",
    },
    avoid: ["purple gradients"],
  },
  edit: { html: "<h1 class=\"hero\">Fresh bread daily</h1>", summary: "Headline rewritten" },
  preview: "```html\n<!doctype html><html><head><style>body{background:#F5EFE3}</style></head><body><h1>Crumb</h1></body></html>\n```",
};

export function startMock() {
  const requests = [];
  const behavior = {};
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || "{}");
    if (req.url.includes("/ai/run/")) {
      // Stand-in for Cloudflare Workers AI image models.
      requests.push({ url: req.url, headers: req.headers, body, stage: "image" });
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ success: true, errors: [], result: { image: Buffer.from("fake-jpeg-bytes").toString("base64") } }));
    }
    const stage = (String(body.messages?.[0]?.content).match(/STAGE: (\w+)/) || [])[1];
    requests.push({ url: req.url, headers: req.headers, body, stage });
    const b = behavior[stage] || {};
    if (b.status && (!b.model || b.model === body.model)) {
      res.writeHead(b.status, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: b.type || "api_error", message: b.message || "mock error" } }));
    }
    const text = typeof FIXTURES[stage] === "string" ? FIXTURES[stage] : JSON.stringify(FIXTURES[stage] ?? {});
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send("message_start", { type: "message_start", message: { id: "msg_mock", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    for (let i = 0; i < text.length; i += 40) send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(i, i + 40) } });
    send("content_block_stop", { type: "content_block_stop", index: 0 });
    send("message_delta", { type: "message_delta", delta: { stop_reason: b.stop || "end_turn", stop_sequence: null }, usage: { output_tokens: 50 } });
    send("message_stop", { type: "message_stop" });
    res.end();
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}`, requests, behavior, close: () => server.close() })));
}
