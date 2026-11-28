// Local server: serves public/ and the /api routes. Run with `npm start`.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Minimal .env loader (keeps the project dependency-free apart from the SDK).
const envFile = join(root, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}

const { handle } = await import("./routes.js");
const { model } = await import("./pipeline.js");

const pub = join(root, "public");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json",
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const api = url.pathname.match(/^\/api\/([a-z]+)\/?$/);
  if (api) return handle(api[1], req, res);

  let path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
  let file = join(pub, path || "index.html");
  if (!file.startsWith(pub)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
});

const port = Number(process.env.PORT) || 4800;
server.listen(port, "127.0.0.1", () => {
  console.log(`Parallume running at http://localhost:${port}`);
  console.log(process.env.ANTHROPIC_API_KEY ? `Model: ${model()}` : "No ANTHROPIC_API_KEY yet: add it to .env and restart.");
});
