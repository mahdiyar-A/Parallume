// HTTP handlers shared by the local server and the Vercel functions in api/.
import { understand, refine, preview, prompt, edit, describeError, model, UserError } from "./pipeline.js";
import { photos } from "./photos.js";
import { render, imageBytes, imagesStatus } from "./imagegen.js";

const MAX_BODY = 256 * 1024;

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body; // Vercel pre-parses JSON
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new UserError("Request too large.", 413);
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new UserError("Bad JSON.");
  }
}

function sendJSON(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

const JSON_STAGES = { understand, refine, prompt, edit, photos, render };

export async function handle(name, req, res) {
  if (name === "health") {
    return sendJSON(res, 200, { ok: true, ready: Boolean(process.env.ANTHROPIC_API_KEY), model: model(), images: imagesStatus() });
  }
  if (name === "image" && req.method === "GET") {
    // One generated photo for a live preview. Same URL, same image, so it caches forever.
    const q = Object.fromEntries(new URL(req.url, "http://local").searchParams);
    try {
      const out = await imageBytes(q);
      res.writeHead(200, { "content-type": out.type, "cache-control": "public, max-age=31536000, immutable", "x-recipe": encodeURIComponent(JSON.stringify(out.recipe)).slice(0, 4000) });
      return res.end(out.bytes);
    } catch (err) {
      // Never leave an empty slot in a design: fall back to a stock photo.
      const stock = await photos({ queries: [String(q.p || "")], orientation: q.o, stock: true }).catch(() => null);
      const url = stock && Object.values(stock.photos)[0];
      if (url) {
        res.writeHead(302, { location: url, "cache-control": "no-store" });
        return res.end();
      }
      const e = describeError(err);
      return sendJSON(res, e.status, { error: e.message });
    }
  }
  if (req.method !== "POST") return sendJSON(res, 405, { error: "Use POST." });

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    const e = describeError(err);
    return sendJSON(res, e.status, { error: e.message });
  }

  if (name === "understand" && body.stream) {
    // Streams {t:"brief"}, {t:"reading"} x3, then {t:"done", result}.
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
    let closed = false;
    res.on("close", () => (closed = true));
    const send = (ev) => !closed && res.write(JSON.stringify(ev) + "\n");
    try {
      send({ t: "done", result: await understand(body, send) });
    } catch (err) {
      send({ t: "error", message: describeError(err).message });
    }
    return res.end();
  }

  if (JSON_STAGES[name]) {
    try {
      sendJSON(res, 200, await JSON_STAGES[name](body));
    } catch (err) {
      const e = describeError(err);
      sendJSON(res, e.status, { error: e.message });
    }
    return;
  }

  if (name === "preview") {
    // Newline-delimited JSON events so the page can render the HTML as it streams.
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
    const send = (ev) => res.write(JSON.stringify(ev) + "\n");
    let closed = false;
    res.on("close", () => (closed = true));
    try {
      await preview(body, (text) => !closed && send({ t: "d", v: text }));
      if (!closed) send({ t: "done" });
    } catch (err) {
      if (!closed) send({ t: "error", message: describeError(err).message });
    }
    return res.end();
  }

  sendJSON(res, 404, { error: "Unknown route." });
}
