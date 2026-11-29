// Image generation with free, open-weight models. Claude writes the prompts;
// these models only draw. Every image comes with its recipe (model, exact
// prompt, seed, size, steps), and the same recipe on the same model draws the
// same image, so each result can be traced to the prompt that made it.
//
// Providers, best first:
//   Cloudflare Workers AI, FLUX.1 [schnell]: fast (a few seconds), free daily
//     allowance. Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.
//   AI Horde: a volunteer GPU network running open SDXL/FLUX models. No key
//     needed (HORDE_API_KEY raises priority), but it is a queue: often a minute
//     or more. Used for on-demand renders only, never inside live previews.
import { UserError } from "./pipeline.js";

const CF_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const HORDE = "https://aihorde.net/api/v2";
const HORDE_MODELS = (process.env.HORDE_MODELS || "AlbedoBase XL 3.1,AlbedoBase XL (SDXL),Juggernaut XL").split(",").map((s) => s.trim()).filter(Boolean);
const HORDE_NEGATIVE = "watermark, signature, misspelled text, garbled letters, blurry, lowres, jpeg artifacts, deformed hands, extra fingers";

export const cloudflareOn = () => Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
const hordeOn = () => process.env.HORDE !== "off";
export const fastImagesOn = cloudflareOn;

// Same prompt -> same seed, so an image is reproducible without storing anything.
export function seedFor(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return (h >>> 0) % 2147483647;
}

const clean = (p) => String(p || "")
  .replace(/\s--[a-z]+(\s+[^\s-][^\s]*)?/gi, "") // Midjourney-style flags mean nothing to these models
  .replace(/\s+/g, " ")
  .trim()
  .slice(0, 2000);

const snap64 = (n) => Math.max(512, Math.min(1024, Math.round(n / 64) * 64));

// Pick a generation size with the canvas's aspect ratio (Horde wants multiples of 64).
function sizeFor(w, h) {
  const r = (w || 1) / (h || 1);
  return r >= 1 ? { width: 1024, height: snap64(1024 / r) } : { width: snap64(1024 * r), height: 1024 };
}

const cache = new Map(); // recipe key -> { bytes, type }
const keyOf = (r) => JSON.stringify([r.model, r.prompt, r.seed, r.width, r.height, r.steps]);
function remember(key, value) {
  cache.set(key, value);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
}

async function cloudflare(prompt, seed) {
  const base = process.env.CLOUDFLARE_API_BASE || "https://api.cloudflare.com/client/v4";
  const recipe = { provider: "Cloudflare Workers AI", model: "FLUX.1 [schnell]", modelId: CF_MODEL, prompt, seed, width: 1024, height: 1024, steps: 4 };
  const key = keyOf(recipe);
  if (!cache.has(key)) {
    const res = await fetch(`${base}/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${CF_MODEL}`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ prompt, seed, steps: recipe.steps }),
      signal: AbortSignal.timeout(60000),
    });
    const j = await res.json().catch(() => ({}));
    const b64 = j.result?.image;
    if (!res.ok || !b64) throw new Error(`Cloudflare ${res.status}: ${j.errors?.[0]?.message || "no image"}`);
    remember(key, { bytes: Buffer.from(b64, "base64"), type: "image/jpeg" });
  }
  return { recipe, ...cache.get(key) };
}

const hordeHeaders = () => ({ "content-type": "application/json", apikey: process.env.HORDE_API_KEY || "0000000000", "client-agent": "parallume:0.2:anon" });

async function hordeSubmit(prompt, seed, size, retry = true) {
  const steps = 24;
  const res = await fetch(`${HORDE}/generate/async`, {
    method: "POST",
    headers: hordeHeaders(),
    body: JSON.stringify({
      prompt: `${prompt} ### ${HORDE_NEGATIVE}`,
      params: { ...size, steps, cfg_scale: 5.5, sampler_name: "k_euler_a", seed: String(seed), n: 1 },
      models: HORDE_MODELS,
      nsfw: false, censor_nsfw: true, r2: true, slow_workers: true,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await res.json().catch(() => ({}));
  if (!j.id && retry && /kudos|resolution|size/i.test(j.message || "")) {
    // Anonymous requests can be capped; try again at a smaller size.
    const k = 640 / Math.max(size.width, size.height);
    return hordeSubmit(prompt, seed, { width: Math.round((size.width * k) / 64) * 64, height: Math.round((size.height * k) / 64) * 64 }, false);
  }
  if (!j.id) throw new Error(`AI Horde ${res.status}: ${j.message || "rejected"}`);
  return { ticket: j.id, recipe: { provider: "AI Horde", model: HORDE_MODELS[0], prompt, negative: HORDE_NEGATIVE, seed, ...size, steps, cfg: 5.5, sampler: "k_euler_a" } };
}

async function hordePoll(ticket) {
  if (!/^[\w-]{8,64}$/.test(ticket)) throw new UserError("Bad ticket.");
  const c = await (await fetch(`${HORDE}/generate/check/${ticket}`, { headers: hordeHeaders(), signal: AbortSignal.timeout(15000) })).json();
  if (c.faulted) throw new UserError("The free render queue dropped this one. Try again.", 502);
  if (!c.done) return { done: false, wait: c.wait_time ?? null, position: c.queue_position ?? null };
  const s = await (await fetch(`${HORDE}/generate/status/${ticket}`, { headers: hordeHeaders(), signal: AbortSignal.timeout(15000) })).json();
  const g = s.generations?.[0];
  if (!g?.img) throw new UserError("The render came back empty. Try again.", 502);
  if (g.censored) throw new UserError("The free model's safety filter blocked this image. Try rewording.", 422);
  const img = await fetch(g.img, { signal: AbortSignal.timeout(20000) });
  const type = img.headers.get("content-type") || "image/webp";
  const bytes = Buffer.from(await img.arrayBuffer());
  return { done: true, image: `data:${type};base64,${bytes.toString("base64")}`, actual: { model: g.model, seed: Number(g.seed) || g.seed, worker: g.worker_name } };
}

// POST /api/render: { prompt, width, height, seed? } -> finished image, or a
// ticket to poll with { ticket } while the free queue works.
export async function render(body) {
  if (body.ticket) return hordePoll(String(body.ticket));
  const prompt = clean(body.prompt);
  if (!prompt) throw new UserError("Nothing to render.");
  const seed = Number.isInteger(body.seed) && body.seed >= 0 ? body.seed % 2147483647 : seedFor(prompt);
  if (cloudflareOn()) {
    try {
      const out = await cloudflare(prompt, seed);
      return { done: true, image: `data:${out.type};base64,${out.bytes.toString("base64")}`, recipe: out.recipe };
    } catch (err) {
      if (!hordeOn()) throw new UserError(`Image model failed: ${err.message}`, 502);
      console.warn("[render] Cloudflare failed, using AI Horde:", err.message);
    }
  }
  if (!hordeOn()) throw new UserError("No image model is set up. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.", 503);
  const job = await hordeSubmit(prompt, seed, sizeFor(Number(body.width), Number(body.height)));
  return { done: false, ...job, wait: null, position: null };
}

// GET /api/image?p=prompt&seed=n: the bytes of one generated photo, for
// <img data-photo> slots in live previews. Fast provider only.
export async function imageBytes(query) {
  const prompt = clean(query.p);
  if (!prompt) throw new UserError("Nothing to render.");
  if (!cloudflareOn()) throw new UserError("No fast image model.", 503);
  const seed = /^\d{1,10}$/.test(query.seed || "") ? Number(query.seed) % 2147483647 : seedFor(prompt);
  return cloudflare(prompt, seed);
}

export function imagesStatus() {
  return { fast: cloudflareOn() ? "FLUX.1 [schnell] on Cloudflare Workers AI" : null, queue: hordeOn() ? "AI Horde (open SDXL)" : null };
}
