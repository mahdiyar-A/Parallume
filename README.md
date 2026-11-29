# Parallume

**Say it badly. We'll design it.**

People know what they like but not what it's called. They type "a website for my bakery, fancy but not snobby" into an AI tool and get the same purple-gradient, three-card template everyone gets.

Parallume sits in between. You describe a design in your own words. It works out what you mean, shows you three genuinely different interpretations as live designs, lets you shape the one you like, and then writes the precise prompt for the tool you use.

## What it does

1. **Understands the ask.** Works out the medium (website, app screen, poster, social graphic), the format and size, and the audience. It shows what you said and what it assumed, so you can correct it.
2. **Shows three readings.** "Fancy" can mean editorial luxury, kinetic experimental, or glossy product. Each reading comes with a full professional spec (palette with hex values, Google Fonts pairing, layout pattern, motion with timings, texture, and one signature idea), and it renders live as it streams in.
3. **Lets you shape it.** Recolor any swatch and the preview updates instantly. Push it with tweaks (bolder, calmer, more motion…) or a note. "None of these" with a reason gets you three new directions.
4. **Writes the prompt.** Each target gets a prompt in the format that tool works best with:
   - Websites and apps: Claude, ChatGPT, v0, Lovable, Figma Make.
   - Posters and social graphics: ChatGPT Images, Midjourney, Gemini, Ideogram.

   You also get a style kit (palette, fonts, search keywords, motion) and the list of generic patterns kept out.

## How it works

```
browser ──► /api/understand ──► Claude (structured JSON: medium, format, 3 readings with specs)
        ──► /api/preview ×3 ──► Claude (streams self-contained HTML, rendered in sandboxed iframes)
        ──► /api/refine     ──► Claude (updated spec from palette edits, tweaks, notes)
        ──► /api/prompt     ──► Claude (per-tool prompts + style kit + avoid list)
        ──► /api/photos     ──► open image model or stock photos for <img data-photo> slots
        ──► /api/render     ──► open image model draws an image prompt, returns image + recipe
```

**Claude is the brain, open models draw.** Claude Opus does all the thinking: reading the request, the creative questions, the directions, the previews and every prompt. Image generation goes to free, open-weight models:

- **FLUX.1 [schnell] on Cloudflare Workers AI** (free daily allowance, a few seconds per image). It draws the photos inside previews and renders the FLUX prompt on the output page.
- **AI Horde** (no key, volunteer GPUs, open SDXL models) as a slow fallback for on-demand renders when Cloudflare isn't set up. Expect a queue of several minutes.

Every image keeps its **recipe**: model, the exact prompt Claude wrote, seed, size and steps. The seed comes from the prompt, so the same prompt on the same model draws the same image, and the recipe goes back to Claude when it writes the final prompts. Preview photo URLs are the recipe themselves (`/api/image?p=<prompt>&seed=<n>`).

- The design knowledge lives in `server/lexicon.js`. It holds:
  - vague words mapped to their professional interpretations
  - style movements
  - motion vocabulary with real parameters
  - layout patterns
  - per-medium canvas conventions
  - a blacklist of the "generic AI look"
  - how each target tool wants to be prompted

  It goes into one cached system prompt that every stage shares.
- It uses the Anthropic SDK with `claude-opus-5-5`, adaptive thinking, JSON-schema structured outputs and streaming.
- Server-side refusal fallbacks are on (`server-side-fallback-2026-07-01`). Set `PARALLUME_FALLBACKS=off` to disable them.
- Generated previews run in `sandbox="allow-scripts"` iframes with no same-origin access.
- No framework, no build step. The only dependency is the SDK.

## Run it

```bash
npm install
cp .env.example .env      # then put your key in ANTHROPIC_API_KEY
npm start                 # http://localhost:4800
```

Optional settings in `.env`:

| Variable | Default | What it does |
| --- | --- | --- |
| `PARALLUME_MODEL` | `claude-opus-5-5` | The model every stage uses. |
| `PARALLUME_EFFORT` | `low` | Thinking effort for understanding and refining (prompt writing uses `medium`). Raise it for richer specs at the cost of speed. |
| `PARALLUME_PREVIEW_EFFORT` | `low` | Effort for previews. The spec already holds the design thinking, so this keeps previews fast. |
| `UNSPLASH_ACCESS_KEY` | none | Optional free Access Key from unsplash.com/developers for high-quality stock photos in previews. |
| `PIXABAY_API_KEY` | none | Optional free key from pixabay.com/api/docs, also a fallback when Unsplash hits its rate limit. |
| `PEXELS_API_KEY` | none | Optional key from pexels.com/api. Photo providers are tried Pexels, Unsplash, Pixabay; with none set, photos come from Openverse (no key needed). |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | none | Turns on free image generation with FLUX.1 [schnell] (Workers AI token). With these set, preview photos are generated from Claude's prompts instead of searched. |
| `PHOTO_SOURCE` | `auto` | Set to `stock` to keep stock photos in previews even when an image model is set up. |
| `HORDE` | `on` | Set to `off` to disable the AI Horde fallback. `HORDE_API_KEY` (free at aihorde.net) gives better queue priority than anonymous. |
| `PORT` | `4800` | The local port the server listens on. |

## Tests

```bash
npm test
```

The tests run the full pipeline against a local mock of the Messages API, so they cost nothing. They cover:
- request shape (model, caching, structured output, fallbacks)
- output cleanup
- streaming
- refusals, truncation and auth errors
- the fallback-beta retry

## Deploying (optional)

`api/` holds Vercel function wrappers and `vercel.json` serves `public/`. To deploy:
1. Import the repo into Vercel.
2. Set `ANTHROPIC_API_KEY` as an environment variable.
3. Set a spending limit on the key.

Long previews need function durations of a few minutes.

## Built with

Built during a hackathon. Parallume grew out of an earlier prompt-building project of ours. This version is a new codebase focused on design.
