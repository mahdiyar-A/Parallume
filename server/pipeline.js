// The four model calls behind Parallume: understand, refine, preview, prompt.
// One cached system prompt (role + design knowledge) is shared by all of them,
// so after the first call every stage reads the knowledge from cache.

import Anthropic from "@anthropic-ai/sdk";
import { MEDIA, TARGETS, knowledge } from "./lexicon.js";

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";
let useFallbacks = process.env.PARALLUME_FALLBACKS !== "off";
let client;

function api() {
  if (!process.env.ANTHROPIC_API_KEY) throw new UserError("Add ANTHROPIC_API_KEY to the .env file, then restart.", 503);
  client ??= new Anthropic();
  return client;
}

export const model = () => process.env.PARALLUME_MODEL || "claude-opus-5-5";
// Used once when the main model is overloaded or unreachable. Opus as well, so
// quality holds; set PARALLUME_BACKUP_MODEL=off to disable.
const backupModel = () => (process.env.PARALLUME_BACKUP_MODEL === "off" ? null : process.env.PARALLUME_BACKUP_MODEL || "claude-opus-5");
const busyError = (err) =>
  err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.RateLimitError || [429, 500, 502, 503, 529].includes(err?.status);

const SYSTEM = `You are Parallume, a senior art director. People describe what they want badly: vague words, half ideas, no design vocabulary. You translate that into precise professional design language that other AI tools (code generators and image generators) can execute exactly.

How you work:
- Be specific: exact hex values, real Google Fonts family names, px sizes, ms timings, named layout patterns and style movements.
- Keep what the person said explicitly. Interpret only what they left vague, and say what you assumed.
- Every direction is authored for this subject and audience, built around one memorable signature idea, not a pile of effects.
- Never fall back on the generic AI look listed below unless the person explicitly asks for it.
- Text must stay readable: at least 4.5:1 contrast for body text.

${knowledge()}`;

// ---------- one model call ----------

async function run({ content, schema, effort, maxTokens, onText }) {
  const params = {
    model: model(),
    max_tokens: maxTokens,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
    output_config: { effort, ...(schema ? { format: { type: "json_schema", schema } } : {}) },
  };
  let streamed = false;
  const attempt = async (fallbacks, m = model()) => {
    const p = { ...params, model: m };
    // fallbacks "default": a declined request is re-run server-side on the Opus
    // model Anthropic recommends for it.
    const stream = fallbacks
      ? api().beta.messages.stream({ ...p, betas: [FALLBACK_BETA], fallbacks: "default" })
      : api().messages.stream(p);
    if (onText) {
      for await (const ev of stream) {
        if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          streamed = true;
          onText(ev.delta.text);
        }
      }
    }
    return stream.finalMessage();
  };

  let msg;
  try {
    msg = await attempt(useFallbacks);
  } catch (err) {
    if (useFallbacks && err instanceof Anthropic.BadRequestError && /fallback|beta/i.test(err.message)) {
      // This account or region can't use the fallback beta: carry on without it.
      useFallbacks = false;
      msg = await attempt(false);
    } else if (!streamed && backupModel() && backupModel() !== model() && busyError(err)) {
      // The main model is overloaded or unreachable even after the SDK's retries:
      // run the same request once on the backup Opus model.
      console.warn(`[model] ${model()} unavailable (${err.status || err.name}), using ${backupModel()}`);
      msg = await attempt(false, backupModel());
    } else throw err;
  }

  if (msg.stop_reason === "refusal") throw new UserError("The model declined this one. Try wording it differently.", 422);
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  if (schema) {
    if (msg.stop_reason === "max_tokens") throw new UserError("The answer ran out of room. Try again.", 502);
    try {
      return JSON.parse(text);
    } catch {
      throw new UserError("The model returned something unreadable. Try again.", 502);
    }
  }
  return text;
}

// ---------- schemas ----------

const str = { type: "string" };
const int = { type: "integer" };
const arr = (items) => ({ type: "array", items });
const obj = (props) => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
const MEDIUM = { type: "string", enum: Object.keys(MEDIA) };
const COLOR = obj({ hex: str, name: str, role: str });

const SPEC = obj({
  style: str,
  palette: arr(COLOR),
  typography: obj({ display: str, body: str, treatment: str }),
  layout: str,
  composition: str,
  motion: str,
  texture: str,
  signature: str,
  imagery: str,
});
const READING = obj({ id: str, title: str, plain: str, whyFits: str, spec: SPEC });

const UNDERSTAND = obj({
  medium: MEDIUM,
  mediumOptions: arr(MEDIUM),
  subject: str,
  audience: str,
  goal: str,
  heard: arr(str),
  assumed: arr(str),
  format: obj({ name: str, width: int, height: int }),
  questions: arr(obj({ text: str, chips: arr(str) })),
  readings: arr(READING),
});

const REFINE = obj({ reading: READING, changed: arr(str) });
const EDIT = obj({ html: str, summary: str });

const PROMPT = obj({
  prompts: arr(obj({ target: { type: "string", enum: Object.keys(TARGETS) }, prompt: str })),
  styleKit: obj({
    palette: arr(COLOR),
    fonts: arr(obj({ name: str, role: str, note: str })),
    keywords: arr(str),
    motion: str,
  }),
  avoid: arr(str),
});

// ---------- helpers ----------

const clip = (s, n) => String(s ?? "").slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;

export function canvasFor(brief) {
  const f = brief.format || {};
  const ok = (n) => Number.isInteger(n) && n >= 200 && n <= 2400;
  if (brief.medium === "website") return { w: 1280, h: 800 };
  if (brief.medium === "app") return ok(f.width) && f.width >= 1000 ? { w: 1440, h: 900 } : { w: 390, h: 844 };
  if (ok(f.width) && ok(f.height)) return { w: f.width, h: f.height };
  return brief.medium === "poster" ? { w: 1080, h: 1620 } : { w: 1080, h: 1350 };
}

function describe(brief) {
  const m = MEDIA[brief.medium] || MEDIA.website;
  const c = canvasFor(brief);
  return [
    `Their words: """${clip(brief.text, 2000)}"""`,
    `Medium: ${m.label}. Canvas: ${c.w}x${c.h}px${brief.format?.name ? ` (${brief.format.name})` : ""}.`,
    `Subject: ${clip(brief.subject, 300)}. Audience: ${clip(brief.audience, 300)}. Goal: ${clip(brief.goal, 300)}.`,
    brief.heard?.length ? `They asked for: ${brief.heard.map((s) => clip(s, 120)).join("; ")}.` : "",
    brief.assumed?.length ? `Assumed: ${brief.assumed.map((s) => clip(s, 120)).join("; ")}.` : "",
  ].filter(Boolean).join("\n");
}

function cleanReading(r, id) {
  const spec = r.spec || {};
  return {
    ...r,
    id,
    spec: { ...spec, palette: (spec.palette || []).filter((c) => HEX.test(c.hex)).slice(0, 7) },
  };
}

// ---------- stages ----------

// Watches the JSON as it streams and hands over the brief and each reading the
// moment it is complete, so previews can start before the whole answer is in.
export function readingScanner(onBrief, onReading) {
  let buf = "", pos = 0, depth = 0, inStr = false, esc = false, obj = -1, started = false, done = false;
  return (chunk) => {
    buf += chunk;
    if (done) return;
    if (!started) {
      const m = /"readings"\s*:\s*\[/.exec(buf);
      if (!m) return;
      started = true;
      pos = m.index + m[0].length;
      try { onBrief(JSON.parse(buf.slice(0, m.index).replace(/,\s*$/, "") + "}")); } catch { /* brief arrives with the final result */ }
    }
    for (; pos < buf.length; pos++) {
      const ch = buf[pos];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") { if (depth++ === 0) obj = pos; }
      else if (ch === "}") {
        if (--depth === 0 && obj >= 0) {
          try { onReading(JSON.parse(buf.slice(obj, pos + 1))); } catch { /* skip */ }
          obj = -1;
        }
      } else if (ch === "]" && depth === 0) { done = true; return; }
    }
  };
}

// Claude decides how many questions each round needs, within this budget for
// the whole request. Only answered questions count against it.
export const QUESTION_CAP = 5;
export const FIRST_ROUND_QUESTIONS = 3;
// "Show me others" rounds per request.
export const FRESH_CAP = 3;

function finishBrief(b, text, left = QUESTION_CAP, ask = left) {
  b.mediumOptions = (b.mediumOptions || []).filter((m) => m !== b.medium);
  b.questions = (b.questions || [])
    .filter((q) => q?.text?.trim() && q.chips?.length)
    .slice(0, Math.max(0, Math.min(left, ask)))
    .map((q) => ({ text: clip(q.text, 200), chips: q.chips.slice(0, 4).map((c) => clip(c, 40)) }));
  b.questionsLeft = Math.max(0, left);
  b.text = text;
  b.canvas = canvasFor(b);
  return b;
}

export async function understand(body, onEvent) {
  const text = clip(body.text, 2000).trim();
  if (!text) throw new UserError("Tell me what you want to make.");
  const lines = ["STAGE: understand", `The person wrote: """${text}"""`];
  if (MEDIA[body.medium]) lines.push(`They confirmed the medium: ${body.medium}. Use it.`);
  const answers = (Array.isArray(body.answers) ? body.answers : []).filter((a) => a?.q && a?.a).slice(0, QUESTION_CAP);
  const left = QUESTION_CAP - answers.length;
  // Questions come in two rounds: 3 first, then the last 2. A fresh round
  // ("none of these") comes after the questions, so it asks none.
  const ask = body.rejected ? 0 : Math.min(answers.length === 0 ? FIRST_ROUND_QUESTIONS : QUESTION_CAP - FIRST_ROUND_QUESTIONS, left);
  for (const a of answers) lines.push(`Asked "${clip(a.q, 200)}", they answered: "${clip(a.a, 200)}".`);
  const seenLines = (list) => (Array.isArray(list) ? list : []).filter((x) => x?.title).slice(0, 36)
    .map((x) => `- ${clip(x.title, 80)}${x.summary ? `: ${clip(x.summary, 300)}` : ""}`);
  const shown = seenLines(body.seen);
  if (!body.rejected && shown.length) {
    lines.push(
      `Directions already shown for this request (they stay in their gallery):\n${shown.join("\n")}`,
      "Make the three new readings follow their answers, and make each one clearly its own design, not a variation of any direction above: no repeated title, main palette, type pairing, layout archetype or signature idea."
    );
  }
  if (body.rejected) {
    const rj = body.rejected;
    if (Number(rj.count) > FRESH_CAP) throw new UserError("That's all the fresh directions for this request. Pick the closest one and shape it.", 429);
    const seen = seenLines(Array.isArray(rj.seen) ? rj.seen : (rj.titles || []).map((t) => ({ title: t })));
    lines.push(
      `They have already seen every direction below and want none of them:\n${seen.join("\n")}`,
      `What they said is off: """${clip(rj.feedback, 600) || "(nothing specific)"}""".`,
      "Offer three completely new readings that are nothing like any direction above: a different style movement, different type families (reuse none of the fonts above), a different layout archetype, palettes that share no main color with the ones above, and new signature ideas. They must still fit everything they stated and answered, and answer the feedback."
    );
  }
  lines.push(`
Do this:
1. medium: website, app, poster or social. If it is ambiguous, pick the likeliest and put the other plausible ones in mediumOptions (otherwise leave it empty).
2. subject, audience, goal: short phrases, inferred sensibly.
3. heard: 2-6 short phrases for what they explicitly asked for, close to their words. assumed: 2-5 short phrases for what you are filling in.
4. format: name and exact pixel canvas (website 1280x800, app 390x844, poster 1080x1620, social by platform, e.g. Instagram post 1080x1350, story 1080x1920, YouTube thumbnail 1280x720).
5. readings: exactly 3, ids "a", "b", "c", each grounded in this subject, not a generic template. Side by side they must look like three different studios made them. Unless the person fixed one of these, spread them like this:
   - Ground: one light (paper, white, pale tint), one dark (near-black or deep color), one saturated color field.
   - Type: one serif-led, one sans or grotesque-led, one expressive display (condensed, wide, script, slab or experimental). Six different families across the three.
   - Layout: three different archetypes from the layout list (for example editorial grid, full-bleed image hero, broken grid, bento, split, horizontal scroll). Never three centered heroes.
   - Energy: one quiet and restrained, one confident and graphic, one loud or experimental.
   - No shared accent color and no two readings from the same style movement.
   If the person did fix something (for example "dark"), keep it in all three and push the differences harder on the other axes.
   Invent a plausible, specific brand name, place and real copy when they gave none. Never leave placeholders.
   - title: 2-4 evocative words, not just a movement name.
   - plain: one sentence in everyday words, no jargon, describing what it would feel like to see it.
   - whyFits: one sentence tying it to their words.
   - spec.palette: 4-6 colors, exact hex, a short name, and a role (background, surface, text, accent, secondary...).
   - spec.typography: display and body are real Google Fonts family names (exact spelling). Do not use Inter, Roboto, Arial, Open Sans, Poppins or Montserrat unless they asked. treatment: sizes, weights, case, tracking.
   - spec.layout: a named pattern with specifics. composition: how the eye travels.
   - spec.motion: named techniques with parameters; for poster and social, describe the implied motion and how it would animate as a story or reel.
   - spec.texture, spec.imagery: what surfaces and visuals, and how they are made.
   - spec.signature: the one idea people would remember, something a template site would never do (an unexpected interaction, a typographic stunt, a material or metaphor taken from the subject). Make at least one of the three a wildcard that goes further than they asked while still fitting.
6. questions: ${ask > 0
    ? `ask exactly ${ask} this round (questions come ${FIRST_ROUND_QUESTIONS} first, then the last ${QUESTION_CAP - FIRST_ROUND_QUESTIONS}; ${answers.length} answered so far). Pick the ones whose answers would most change which direction is right, most important first. Build on what they already answered and never ask about something they answered or stated. Ask fewer only if their words already settle everything else. Each has text (short, everyday words) and 3-4 answer chips of 1-4 words that point toward clearly different directions; they can also type their own answer.`
    : `return [] and commit to the picture you have.`}`);

  const ids = ["a", "b", "c"];
  let sent = 0;
  const onText = onEvent && readingScanner(
    (brief) => onEvent({ t: "brief", brief: finishBrief(brief, text, left, ask) }),
    (r) => { if (sent < 3) onEvent({ t: "reading", reading: cleanReading(r, ids[sent++]) }); }
  );
  const out = await run({ content: lines.join("\n"), schema: UNDERSTAND, effort: process.env.PARALLUME_EFFORT || "low", maxTokens: 20000, onText });
  out.readings = (out.readings || []).slice(0, 3).map((r, i) => cleanReading(r, ids[i]));
  if (out.readings.length === 0) throw new UserError("No directions came back. Try again.", 502);
  finishBrief(out, text, left, ask);
  return out;
}

export async function refine(body) {
  const { brief, reading, changes = {} } = body;
  if (!brief || !reading) throw new UserError("Pick a direction first.");
  const asks = [];
  if (Array.isArray(changes.palette) && changes.palette.length) {
    const p = changes.palette.filter((c) => HEX.test(c.hex)).map((c) => `${c.hex} as ${clip(c.role, 40)}`);
    if (p.length) asks.push(`They set the palette by hand: ${p.join(", ")}. Use these hex values exactly; adjust only what is needed to keep text readable.`);
  }
  if (Array.isArray(changes.tweaks) && changes.tweaks.length) asks.push(`Tweaks: ${changes.tweaks.map((t) => clip(t, 40)).join(", ")}.`);
  if (changes.note) asks.push(`Their note: """${clip(changes.note, 800)}"""`);
  if (!asks.length) throw new UserError("Change something first.");

  const content = `STAGE: refine
Adjust this design direction to their changes. Keep everything they did not ask to change, including the signature idea unless the change requires a new one.

${describe(brief)}

Current direction:
${JSON.stringify(reading)}

Changes:
${asks.map((a) => "- " + a).join("\n")}

Return the updated reading with the same id, and "changed": 2-5 short phrases saying what you changed.`;
  const out = await run({ content, schema: REFINE, effort: process.env.PARALLUME_EFFORT || "low", maxTokens: 12000 });
  out.reading = cleanReading(out.reading, reading.id);
  return out;
}

export async function preview(body, onText) {
  const { brief, reading } = body;
  if (!brief || !reading) throw new UserError("Nothing to preview.");
  const c = canvasFor(brief);
  const canvas = {
    website: `html and body are exactly ${c.w}x${c.h}px with overflow hidden. Show only the first screen of the site: navigation and an art-directed hero, with the top edge of the next section peeking in at the bottom so it reads as a real page.`,
    app: `One app screen. html and body are exactly ${c.w}x${c.h}px with overflow hidden. ${c.w < 1000 ? "Draw an iOS status bar (9:41, signal, battery) with CSS/SVG. No device frame." : "Desktop app window content, no browser chrome."}`,
    poster: `html and body are exactly ${c.w}x${c.h}px with overflow hidden; the whole composition lives inside. It is a printed poster: subtle ambient motion is fine, but it must read as a finished static piece.`,
    social: `html and body are exactly ${c.w}x${c.h}px with overflow hidden; the whole composition lives inside. It must read at thumbnail size. Subtle ambient motion is fine.`,
  }[brief.medium] || "";

  const content = `STAGE: preview
Build a concept prototype of this design direction as one self-contained HTML document. It is not the final implementation. It is the hero shot a top studio would put in its pitch deck: glamorous, art-directed, with a clearly defined UI style, so the person instantly feels what this direction is and wants it.

${describe(brief)}
${canvas}

Direction "${clip(reading.title, 80)}":
${JSON.stringify(reading.spec)}

Rules:
- Output only the HTML document, starting with <!doctype html>. No markdown fences, no commentary.
- All CSS in one <style>. Any JS in one <script> at the end, vanilla only.
- Fonts: load the spec's families from Google Fonts with a <link>. Nothing else external: no image URLs, icon fonts or scripts. Other visuals come from CSS (gradients, shapes, blend modes, clip-path), inline SVG and typography. No emoji.
- Real photography: wherever photos make it richer (food, places, people, products, textures), use <img data-photo="image prompt" alt="description"> with no src. The app fills it in, either by generating the image from your prompt with an open image model or with the closest stock photo, so write it as a short image prompt, subject first, then setting, light and treatment: "wood-fired pizza overhead on a dark walnut table, warm side light, shallow depth of field". Use 1-5 photos, art-directed (cropping, duotone or color overlays, blend modes, masks, grain) so they belong to this direction. Write every photo <img> directly in the HTML markup, never generated by script, each with its own specific query. Give each photo object-fit: cover, explicit width and height, and a palette background-color for while it loads. If the direction is purely typographic or illustrated, skip photos.
- Real, specific copy for this subject. Never lorem ipsum or placeholder text.
- Use the exact palette hex values. Execute the signature idea fully; it is what people will remember.
- It must feel alive, not like a screenshot:
  - An entrance on load (staggered, 500-900ms) for the first screen.
  - At least one continuous ambient motion that keeps running on the first screen without interaction (drifting gradient or light, slow marquee, rotating or floating shapes, pulsing live badge, ticking counter or clock), matching the spec's motion.
  - Real interactive states: hover on every link, button and card (transform, color, underline or reveal), plus one cursor-reactive detail (parallax tilt, spotlight or magnetic button) driven by a few lines of JS.
  - Live-feeling details where they fit the subject (open-now status, a countdown, a live count, a working tab or filter toggle).
  - Use transform and opacity, and put motion inside @media (prefers-reduced-motion: no-preference).
- Avoid everything in the generic AI look list.
- Be economical so it arrives fast: about 100-180 lines, compact CSS, short SVG paths, no repeated boilerplate. Spend everything on composition, typography at dramatic scale, the signature idea and the motion. Polished UI details (buttons, chips, cards, nav) should show the design system clearly. It should stop someone scrolling.`;
  return run({ content, effort: process.env.PARALLUME_PREVIEW_EFFORT || "low", maxTokens: 24000, onText });
}

// Where each photo in the design came from: a generation recipe or a stock URL.
function imagery(body) {
  const list = (body.images || []).slice(0, 8).filter((i) => i && i.query).map((i) => `- "${clip(i.query, 200)}": ${clip(i.source, 400)}`);
  return list.length ? `Photos in the design, with exactly where each came from. Keep them: name each one's subject and treatment in every prompt, give code targets the source line so they can reuse the exact image, and describe the same imagery in image prompts:\n${list.join("\n")}\n\n` : "";
}

// Image tools read pixel sizes loosely, guess fonts from names, and turn "faint"
// into "heavy". These rules keep their output close to the built design.
const IMAGE_FIDELITY = `Image prompts describe this same composition:
- Give every piece of visible text word for word in quotes, including small lines like captions and sub-labels (Midjourney's own text limit still applies).
- Give sizes and positions in plain words as a share of the canvas, e.g. "the headline fills the top-left half, each line about a quarter of the canvas height". No px values, percentages or coordinates: image tools print stray numbers onto the picture. The only numbers are the canvas size, hex colors and the design's own copy. Keep the real proportions: a giant headline stays giant.
- Describe each font's look next to its name, e.g. "Archivo Expanded, an extra-wide geometric sans".
- Keep every effect at its real strength. A faint texture, frost or glow is called faint and stays faint. Never make it louder than the design.
- Do not add backings, frames, borders, rules or badges the design does not have.`;

// The design they approved, as built. Prompts describe this, not a fresh take on
// the spec, so another tool rebuilds the same thing: same words, same parts.
function built(body, image) {
  const html = String(body.design || "")
    .replace(/\sdata-pl="[^"]*"/g, "")
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "data:…")
    .replace(/\sd="([^"]{160})[^"]*"/g, ' d="$1…"')
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  if (html.length < 200) return "";
  return `The exact design they approved, as built:\n"""\n${clip(html, 40000)}\n"""\nEvery prompt must reproduce this design, not a new one. Use its copy word for word, the same sections and elements in the same order, and its real sizes, positions, colors, fonts, photos and motion (read them from the CSS and script). Do not invent copy, sections or effects it does not have. Where the direction's notes and this design disagree, the design wins. ${image ? IMAGE_FIDELITY : ""}\n\n`;
}

function edits(body) {
  const list = (body.edits || []).slice(0, 40).map((e) => "- " + clip(e, 300));
  return list.length ? `They hand-tuned the design afterwards. Treat these as final and reflect them in every prompt:\n${list.join("\n")}\n\n` : "";
}

// "Overall feel" picks and the note they chose but did not rebuild with: the
// prompts should describe the design with these applied.
function adjust(body) {
  const a = body.adjust || {};
  const tweaks = (Array.isArray(a.tweaks) ? a.tweaks : []).slice(0, 8).map((t) => clip(t, 40)).filter(Boolean);
  const note = clip(a.note, 800).trim();
  if (!tweaks.length && !note) return "";
  return `On top of the design above, they asked for these changes. Apply them in every prompt as if the design already had them, and keep everything else:\n${tweaks.length ? `- Overall feel: ${tweaks.join(", ")}\n` : ""}${note ? `- Their note: """${note}"""\n` : ""}\n`;
}

// Rework one element of the live preview from a plain instruction.
export async function edit(body) {
  const { brief, reading, snippet, css, instruction } = body;
  if (!brief || !reading || !snippet || !instruction) throw new UserError("Pick something on the design and say what to change.");
  const content = `STAGE: edit
The person clicked one element of the live design preview and wants it changed.

${describe(brief)}

Direction "${clip(reading.title, 80)}":
${JSON.stringify(reading.spec)}

The page's CSS, for reference (reuse its classes and custom properties):
${clip(css, 9000)}

The element they clicked:
${clip(snippet, 8000)}

Their instruction: """${clip(instruction, 600)}"""

Return "html": the replacement for that element only, as one root element. Keep the same root tag and its attributes unless the change needs otherwise. Stay inside this direction's palette, fonts and motion language. If new styles are needed, put them in a <style> tag inside the element. For a photo, use <img data-photo="search query, subject first" alt="..."> with no src (the app fills it in). No other external images or scripts, no emoji, no markdown.
Return "summary": one short phrase describing the change (for example "Headline set in italic at a larger size").`;
  const out = await run({ content, schema: EDIT, effort: "low", maxTokens: 8000 });
  if (!/^\s*<[a-z]/i.test(out.html)) throw new UserError("That change didn't come back as markup. Try saying it differently.", 502);
  return out;
}

export async function prompt(body) {
  const { brief, reading } = body;
  if (!brief || !reading) throw new UserError("Pick a direction first.");
  const targets = (MEDIA[brief.medium] || MEDIA.website).targets;
  const c = canvasFor(brief);
  const content = `STAGE: prompt
Write the prompts the person will paste into other AI tools to get this exact design.

${describe(brief)}

Chosen direction "${clip(reading.title, 80)}":
${JSON.stringify(reading.spec)}

${built(body, targets.some((t) => TARGETS[t].kind === "image"))}${edits(body)}${adjust(body)}${imagery(body)}Targets, in this order: ${targets.map((t) => `${t} (${TARGETS[t].label})`).join(", ")}.

For each target write one prompt in that tool's preferred style (see "How each target AI wants to be prompted"). Each prompt stands on its own and covers: what it is and who it is for; the medium and exact size (${c.w}x${c.h}px${brief.format?.name ? `, ${brief.format.name}` : ""}); the layout or composition from top to bottom; exact palette hex values with roles; exact font families with sizes and weights; the signature idea; real copy to use; and a final line naming what to avoid.
- Code targets also get: sections and components, motion with parameters, responsive behavior, accessibility (contrast, focus states, reduced motion) and single-file output.${brief.medium === "app" ? " App screens are drawn flat: no phone frame, bezel or drop shadow around the screen." : ""}
- Image targets also get: lighting, rendering and mood, and the aspect ratio in the tool's own syntax. They give sizes in words, never px.

styleKit: the palette with a short human name per color; fonts (name, role, a one-line note on why they pair); 6-10 keywords a designer would search with; motion in one line.
avoid: 5-8 things this design must not turn into (the generic patterns most tempting for this request plus pitfalls specific to this direction), each under 10 words.`;
  const out = await run({ content, schema: PROMPT, effort: process.env.PARALLUME_EFFORT || "medium", maxTokens: 24000 });
  const order = new Map(targets.map((t, i) => [t, i]));
  out.prompts = (out.prompts || [])
    .filter((p) => order.has(p.target))
    .sort((a, b) => order.get(a.target) - order.get(b.target))
    .map((p) => ({ ...p, label: TARGETS[p.target].label, kind: TARGETS[p.target].kind }));
  out.styleKit.palette = (out.styleKit.palette || []).filter((c) => HEX.test(c.hex));
  return out;
}

export function describeError(err) {
  if (err instanceof UserError) return { status: err.status, message: err.message };
  if (err instanceof Anthropic.AuthenticationError) return { status: 401, message: "The API key was rejected. Check ANTHROPIC_API_KEY in .env." };
  if (err instanceof Anthropic.PermissionDeniedError) return { status: 403, message: "This API key can't use that model. Set PARALLUME_MODEL in .env." };
  if (err instanceof Anthropic.NotFoundError) return { status: 404, message: `Model "${model()}" wasn't found. Set PARALLUME_MODEL in .env.` };
  if (err instanceof Anthropic.RateLimitError) return { status: 429, message: "Rate limited. Wait a moment and try again." };
  if (err instanceof Anthropic.APIError) return { status: 502, message: `The model service had a problem (${err.status ?? "network"}). Try again.` };
  console.error(err);
  return { status: 500, message: "Something broke on our side. Try again." };
}
