<p align="center">
  <a href="https://parallume.vercel.app"><img src="docs/banner.png" alt="Parallume: say it badly, we'll design it" width="100%"></a>
</p>

<p align="center">
  <a href="https://parallume.vercel.app"><b>Open Parallume</b></a>
  &nbsp;·&nbsp;
  <a href="#run-it-locally">Run it locally</a>
  &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a>
  &nbsp;·&nbsp;
  <a href="#project-structure">Project structure</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/live-parallume.vercel.app-E4442B?style=flat-square" alt="Live at parallume.vercel.app">
  <img src="https://img.shields.io/badge/brain-Claude%20Opus%205.5-16130F?style=flat-square" alt="Claude Opus 5.5">
  <img src="https://img.shields.io/badge/images-FLUX.1%20schnell-4A443D?style=flat-square" alt="FLUX.1 schnell">
  <img src="https://img.shields.io/badge/node-%E2%89%A520-7A7268?style=flat-square" alt="Node 20 or newer">
</p>

---

## The problem

People know what they like. They rarely know what it's called.

So they type *"a website for my bakery, fancy but not snobby"* into an AI tool, and they get the same template everyone gets: a purple gradient, a centered hero and three cards. The tool did what it was told. The prompt just didn't say much.

A designer would hear "fancy" and ask which kind of fancy: quiet editorial luxury, dark and moody, or bright and playful. Each one has its own palette, type, layout and motion. Most people can't write that down, and they shouldn't have to.

## What Parallume does

Parallume sits between you and the AI tool you already use. You describe a design in your own words. Parallume works out what you mean, shows it to you, lets you shape it, and then writes the precise prompt for your tool.

1. **Reads the request.** It works out the medium (website, app screen, poster or social graphic), the format and size, and the audience. It shows what you said and what it assumed, so you can correct it.
2. **Asks a few questions, only when they help.** Three short questions first and two after, at most. Each has quick picks, or you can type your own answer.
3. **Shows three real directions.** Each one is a full professional spec rendered as a live design: palette with hex values, a Google Fonts pairing, layout, motion with timings, texture and one signature idea. The three are always different from each other and from anything you've already seen.
4. **Keeps everything it made.** Every round stays in a gallery, so a direction you skipped is still there later. When nothing fits, a last-resort **Show me new ones** brings directions unlike anything shown so far.
5. **Lets you shape the one you like.**
   - Edit any text or element in place, or ask the AI to change one element.
   - Recolor the palette and the design updates live.
   - Push the overall feel and leave a note.
   - **Save**, **Undo** and **Reset to saved** keep you in control. Prompts always use your saved version.
6. **Writes the prompt for your tool.** Each tool gets the format it works best with. You also get a style kit (palette, fonts, keywords and motion) and the list of generic patterns kept out. Image prompts can be rendered right there for free.

<p align="center">
  <img src="docs/screenshot-home.png" alt="The Parallume start screen" width="100%">
</p>

### Who it's for

- **Founders and small businesses** who need a site or a flyer and know the feeling they want, not the vocabulary.
- **Developers** who can build anything but get generic output from AI design tools.
- **Designers** who want to explore several directions fast, then hand a precise brief to a tool.
- **Anyone using AI builders** like Claude, ChatGPT, Gemini, v0 or Lovable who keeps getting the same look.

### Where the prompts go

| You're making | Prompts for |
| --- | --- |
| Website | Claude · ChatGPT · Gemini · v0 · Lovable |
| App screen | Claude · Gemini · v0 · Lovable · Figma Make |
| Poster or flyer | FLUX (renders here) · ChatGPT Images · Midjourney · Gemini (Nano Banana) · Ideogram |
| Social graphic | FLUX (renders here) · ChatGPT Images · Midjourney · Gemini (Nano Banana) · Ideogram |

Each tool has its own prompt style, written down in [`server/lexicon.js`](server/lexicon.js). For example, v0 gets Tailwind-friendly values and is told when to break the shadcn look. Midjourney gets weighted visual phrases and parameters, and Ideogram leads with typography.

## How it works

```
browser ─► /api/understand ─► Claude  medium, format, questions, 3 directions (structured JSON)
        ─► /api/preview ×3  ─► Claude  streams each direction as self-contained HTML
        ─► /api/edit        ─► Claude  changes one element you picked
        ─► /api/refine      ─► Claude  updated spec from palette, feel and notes
        ─► /api/prompt      ─► Claude  per-tool prompts, style kit, avoid list
        ─► /api/photos      ─► FLUX or stock photos for the images inside previews
        ─► /api/render      ─► FLUX draws an image prompt and returns the image and its recipe
```

**Claude is the brain, and open models draw.** Claude Opus 5.5 does all the thinking: reading the request, the questions, the directions, the live previews and every prompt. Images go to free, open-weight models:

- **FLUX.1 [schnell] on Cloudflare Workers AI.** It has a free daily allowance and takes a few seconds per image. It draws the photos inside previews and renders FLUX prompts on the output page.
- **AI Horde** is the slow fallback, using volunteer GPUs and open SDXL models, with no key needed.
- **Stock photos** are used when no image model is set up. They come from Pexels, Unsplash and Pixabay, or Openverse with no key at all.

**Every image keeps its recipe.** That's the model, the exact prompt Claude wrote, the seed, the size and the steps. The seed comes from the prompt, so the same prompt on the same model draws the same image. The recipe also goes back to Claude when it writes the final prompts.

**Design knowledge is data, not vibes.** [`server/lexicon.js`](server/lexicon.js) holds:

- vague words mapped to the professional readings they can mean
- style movements and layout patterns
- motion vocabulary with real parameters
- canvas conventions for each medium
- a blacklist of the "generic AI look"
- how each target tool wants to be prompted

It goes into one cached system prompt that every stage shares.

**It is built to always return something.**
- If Claude declines a request, it is retried on another Opus model with server-side fallbacks.
- If the API is busy or down before anything streams, the same call goes to a backup Opus model.
- Images fall through Cloudflare, then AI Horde, then stock photos.
- A photo that fails to load shows the design's own background instead of a broken icon.

**Generated designs are sandboxed.** Previews run in `sandbox="allow-scripts"` iframes with no same-origin access.

## Tech stack

| Layer | Choice |
| --- | --- |
| Front end | Plain HTML, CSS and ES modules, with no framework and no build step |
| Server | Node 20+ with the built-in `http` module |
| AI | Anthropic SDK (`@anthropic-ai/sdk`, the only dependency), Claude Opus 5.5 with streaming, JSON-schema outputs, adaptive thinking and prompt caching |
| Images | FLUX.1 [schnell] on Cloudflare Workers AI, AI Horde, and Pexels / Unsplash / Pixabay / Openverse |
| Hosting | Vercel (static `public/` and serverless `api/` functions) |
| Tests | `node --test` against a local mock of the Messages API |

## Run it locally

You need Node 20 or newer and an [Anthropic API key](https://console.anthropic.com/).

```bash
git clone https://github.com/mahdiyar-A/Parallume.git
cd Parallume
npm install
cp .env.example .env     # then set ANTHROPIC_API_KEY in .env
npm start                # http://localhost:4800
```

That's enough to run the whole app. Previews then use free stock photos from Openverse. To have images drawn instead, add a Cloudflare account ID and a Workers AI token (both free).

### Configuration

Everything else is optional and goes in `.env`.

| Variable | Default | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | required | Your Claude API key. |
| `PARALLUME_MODEL` | `claude-opus-5-5` | The model every stage uses. |
| `PARALLUME_BACKUP_MODEL` | `claude-opus-5` | Used when the main model is busy or unreachable. Set `off` to disable. |
| `PARALLUME_FALLBACKS` | `on` | Server-side refusal fallbacks. Set `off` to disable. |
| `PARALLUME_EFFORT` | `low` | Thinking effort for reading the request and refining. Prompt writing uses `medium` unless this is set. |
| `PARALLUME_PREVIEW_EFFORT` | `low` | Effort for live previews. The spec already holds the design thinking. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | none | Turns on free image generation with FLUX.1 [schnell]. Use the "Workers AI" token template. |
| `PHOTO_SOURCE` | `auto` | Set `stock` to keep stock photos in previews even when FLUX is set up. |
| `HORDE` | `on` | Set `off` to disable the AI Horde fallback. `HORDE_API_KEY` (free at aihorde.net) gets better queue priority. |
| `PEXELS_API_KEY`, `UNSPLASH_ACCESS_KEY`, `PIXABAY_API_KEY` | none | Better stock photos. Without them, Openverse is used. |
| `PORT` | `4800` | The local port. |

### Tests

```bash
npm test
```

The tests run the whole pipeline against a local mock of the Messages API, so they cost nothing. They cover:

- request shape and caching
- structured output and output cleanup
- streaming
- refusals and the backup model
- the question budget
- avoiding repeated directions
- the editor's adjustments reaching the prompt
- image recipes and photo keys

## Project structure

```
Parallume/
├── public/                 the app (served as-is, no build)
│   ├── index.html          page shell and views
│   ├── app.js              flow: ask, questions, gallery, editor, prompts
│   ├── editor.js           in-place editing inside the preview iframe
│   ├── styles.css          Parallume's own design
│   ├── favicon.svg         the mark
│   └── apple-touch-icon.png
├── server/
│   ├── pipeline.js         every Claude stage, its schema, fallbacks, question budget
│   ├── lexicon.js          the design knowledge and per-tool prompt styles
│   ├── imagegen.js         FLUX on Cloudflare, AI Horde, image recipes
│   ├── photos.js           photo slots: generated or stock, with fallbacks
│   ├── routes.js           API routes shared by local and Vercel
│   └── index.js            local server (npm start)
├── api/                    thin Vercel function wrappers, one per route
├── tests/
│   ├── pipeline.test.js    end-to-end pipeline tests
│   └── mock-anthropic.js   local mock of the Messages API
├── docs/
│   ├── banner.png          README header and social preview
│   ├── screenshot-home.png
│   └── brand/              sources for the logo, icon and banner
├── vercel.json
└── .env.example
```

**Where to start reading:**
- [`server/pipeline.js`](server/pipeline.js) shows how a request becomes directions and prompts.
- [`server/lexicon.js`](server/lexicon.js) holds what Parallume knows about design.
- [`public/app.js`](public/app.js) is everything you see and click.

## Design

Parallume's own interface follows the same rules it gives the tools: a few colors, real type and no generic AI look.

| Role | Value |
| --- | --- |
| Paper | `#F3EFE6` (and `#EBE5D8` for surfaces) |
| Ink | `#16130F` (and `#4A443D` for secondary text) |
| Muted and lines | `#7A7268` / `#D8D0C1` |
| Accent | `#E4442B`, used sparingly |
| Type | Instrument Serif for headlines, Instrument Sans for text, JetBrains Mono for labels |

The mark is a red disc with a paper-colored core, which also sits as the dot at the end of the headline. Sources for the logo, app icon and banner live in [`docs/brand/`](docs/brand/), and each file notes the command that re-renders it.

## Deploy your own

1. Import the repo into [Vercel](https://vercel.com/new). `vercel.json` already serves `public/` and gives the `api/` functions up to 5 minutes for long previews.
2. Add `ANTHROPIC_API_KEY` as an environment variable, plus the Cloudflare pair if you want images drawn.
3. Set a spending limit on your Anthropic key.

## Status

Parallume was built during a hackathon and is live at **[parallume.vercel.app](https://parallume.vercel.app)**. It grew out of an earlier prompt-building project of ours, but this is a new codebase focused on design.

Known limits:
- Every request uses Claude Opus, so it costs real API credit, and a full run takes a minute or two.
- Free image generation has a daily allowance. After that, AI Horde can take minutes.
- Previews are design sketches to react to, not production code. The prompt is the deliverable.
