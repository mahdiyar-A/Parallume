// Real photos for previews. The model writes <img data-photo="query">; the
// page asks here for a URL per query. Providers are tried in order and a
// failing one (bad key, rate limit) falls through to the next: Pexels,
// Unsplash and Pixabay need a free key; Openverse needs none.
import { UserError } from "./pipeline.js";
import { fastImagesOn, seedFor } from "./imagegen.js";

const cache = new Map(); // query -> url | null
const TIMEOUT = 7000;

const decode = (s) => String(s).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

async function getJSON(url, headers = {}) {
  const res = await fetch(url, { headers: { "user-agent": "Parallume/0.1", ...headers }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`photo search ${res.status}`);
  return res.json();
}

const providers = [
  {
    name: "pexels",
    on: () => !!process.env.PEXELS_API_KEY,
    search: async (q, o) => {
      const j = await getJSON(`https://api.pexels.com/v1/search?per_page=8&orientation=${o}&query=${encodeURIComponent(q)}`, { authorization: process.env.PEXELS_API_KEY });
      return (j.photos || []).map((p) => p.src?.large2x || p.src?.large).filter(Boolean);
    },
  },
  {
    name: "unsplash",
    on: () => !!process.env.UNSPLASH_ACCESS_KEY,
    search: async (q, o) => {
      const j = await getJSON(`https://api.unsplash.com/search/photos?per_page=8&orientation=${o === "square" ? "squarish" : o}&query=${encodeURIComponent(q)}`, { authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` });
      return (j.results || []).map((p) => p.urls?.regular).filter(Boolean);
    },
  },
  {
    name: "pixabay",
    on: () => !!process.env.PIXABAY_API_KEY,
    search: async (q, o) => {
      const orientation = { landscape: "horizontal", portrait: "vertical", square: "all" }[o];
      const j = await getJSON(`https://pixabay.com/api/?key=${encodeURIComponent(process.env.PIXABAY_API_KEY)}&image_type=photo&safesearch=true&per_page=8&orientation=${orientation}&q=${encodeURIComponent(q.slice(0, 100))}`);
      return (j.hits || []).map((h) => h.largeImageURL || h.webformatURL).filter(Boolean);
    },
  },
  {
    name: "openverse",
    on: () => true,
    search: async (q, o) => {
      const ratio = { landscape: "wide", portrait: "tall", square: "square" }[o];
      const j = await getJSON(`https://api.openverse.org/v1/images/?page_size=20&mature=false&aspect_ratio=${ratio}&q=${encodeURIComponent(q)}`);
      // Openverse matches loosely, so rank by how many query words the title and tags share.
      const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
      const score = (r) => {
        const text = `${r.title || ""} ${(r.tags || []).map((t) => t.name).join(" ")}`.toLowerCase();
        // The subject comes first in every query, so the first two words count most.
        return words.reduce((n, w, i) => n + (text.includes(w) ? (i < 2 ? 3 : 1) : 0), 0);
      };
      const sharp = (r) => (r.width || 0) >= 560 && (r.height || 0) >= 560 && Math.max(r.width, r.height) >= 900;
      const all = (j.results || []).filter((r) => sharp(r) && /^https:/.test(r.url)).map((r) => ({ url: r.url, s: score(r) }));
      const urls = all.filter((r) => r.s >= 3).sort((a, b) => b.s - a.s).map((r) => r.url);
      urls.loose = all.map((r) => r.url); // used only if no query variant finds a real match
      return urls;
    },
  },
];

// Long art-directed queries rarely match on stock sites, so fall back to the
// first few words (the subject comes first by instruction).
function variants(q) {
  const words = q.replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter(Boolean);
  return [...new Set([words.join(" "), words.slice(0, 4).join(" "), words.slice(0, 2).join(" ")])].filter(Boolean);
}

async function find(q, orientation, used) {
  let loose = null;
  for (const p of providers.filter((x) => x.on())) {
    for (const v of variants(q)) {
      try {
        const urls = await p.search(v, orientation);
        const pick = urls.find((u) => !used.has(u)) || urls[0];
        if (pick) return pick;
        loose ||= urls.loose?.find((u) => !used.has(u)) || null;
      } catch {
        break; // this provider is failing; try the next one
      }
    }
  }
  return loose;
}

export async function photos(body) {
  // Answers are keyed by the exact text the page sent, so it can match them back
  // even when the text is a long image prompt. Only the search itself is shortened.
  const queries = [...new Set((body.queries || []).map((q) => decode(q).trim().slice(0, 1000)).filter(Boolean))].slice(0, 12);
  if (!queries.length) throw new UserError("No photo queries.");
  const orientation = ["landscape", "portrait", "square"].includes(body.orientation) ? body.orientation : "landscape";
  // With a fast open image model set up, previews get photos generated from the
  // exact prompt Claude wrote instead of the nearest stock match. The URL is
  // the recipe: prompt + seed, drawn by FLUX.1 [schnell].
  if (fastImagesOn() && process.env.PHOTO_SOURCE !== "stock" && !body.stock) {
    return { source: "FLUX.1 [schnell]", photos: Object.fromEntries(queries.map((q) => [q, `/api/image?p=${encodeURIComponent(q)}&seed=${seedFor(q)}&o=${orientation}`])) };
  }
  const used = new Set([...cache.values()].filter(Boolean));
  const out = {};
  await Promise.all(queries.map(async (q) => {
    const key = `${orientation}|${q}`;
    if (!cache.has(key)) {
      const url = await find(q.slice(0, 140), orientation, used);
      if (url) used.add(url);
      cache.set(key, url);
    }
    out[q] = cache.get(key);
  }));
  return { source: "stock", photos: out };
}
