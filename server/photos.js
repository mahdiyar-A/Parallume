// Real photos for previews. The model writes <img data-photo="query">; the
// page asks here for a URL per query. Pexels (free key) gives the best
// stock photography; Unsplash also works; Openverse needs no key at all.
import { UserError } from "./pipeline.js";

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
    name: "openverse",
    on: () => true,
    search: async (q, o) => {
      const ratio = { landscape: "wide", portrait: "tall", square: "square" }[o];
      const j = await getJSON(`https://api.openverse.org/v1/images/?page_size=12&mature=false&aspect_ratio=${ratio}&q=${encodeURIComponent(q)}`);
      return (j.results || []).filter((r) => (r.width || 0) >= 700 && /^https:/.test(r.url)).map((r) => r.url);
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
  for (const p of providers.filter((x) => x.on())) {
    for (const v of variants(q)) {
      try {
        const urls = await p.search(v, orientation);
        const pick = urls.find((u) => !used.has(u)) || urls[0];
        if (pick) return pick;
      } catch {
        break; // this provider is failing; try the next one
      }
    }
  }
  return null;
}

export async function photos(body) {
  const queries = [...new Set((body.queries || []).map((q) => decode(q).trim().slice(0, 140)).filter(Boolean))].slice(0, 12);
  if (!queries.length) throw new UserError("No photo queries.");
  const orientation = ["landscape", "portrait", "square"].includes(body.orientation) ? body.orientation : "landscape";
  const used = new Set([...cache.values()].filter(Boolean));
  const out = {};
  await Promise.all(queries.map(async (q) => {
    const key = `${orientation}|${q}`;
    if (!cache.has(key)) {
      const url = await find(q, orientation, used);
      if (url) used.add(url);
      cache.set(key, url);
    }
    out[q] = cache.get(key);
  }));
  return { photos: out };
}
