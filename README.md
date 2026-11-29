<p align="center">
  <a href="https://parallume.vercel.app"><img src="docs/banner.png" alt="Parallume: say it badly, we'll design it" width="100%"></a>
</p>

<p align="center">
  <a href="https://parallume.vercel.app"><b>Try Parallume live</b></a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#run-it-locally">Run it locally</a>
</p>

<p align="center">
  <b>See your design before you build it.</b><br>
  Parallume asks about your idea, shows it to you as real designs you can edit and make your own,<br>
  then writes the exact prompt so any AI tool builds what you actually meant.
</p>

---

## The problem

You can picture the design. Getting an AI tool to build it is the hard part.

AI builders will make anything you ask for, but they only hear what you can put into words. So "modern, clean, a little bold" turns into the same template everyone gets. Then the back-and-forth starts:

- *No, warmer colors.*
- *Not that font.*
- *Less like a startup.*
- *Make it feel more like… you know.*

Twenty messages later, you have something close but not what you had in mind. You've also spent the evening describing instead of designing.

Professional designers hit the same wall from the other side. They know exactly what they want. But writing a brief an AI actually follows, with every color, typeface, spacing value and motion spelled out, takes almost as long as designing it by hand.

**The gap isn't the AI's skill. It's the brief.**

## What Parallume does

Parallume closes that gap. You describe what you want in your own words, however rough. Parallume asks the questions a good designer would ask. It shows your idea as real, live designs and lets you shape them until they look right. Then it hands you a prompt written for your AI tool that gets it built.

You stop arguing with the AI about what you meant, because you've already seen it, changed it and approved it.

<p align="center">
  <img src="docs/screenshot-home.png" alt="The Parallume start screen" width="100%">
</p>

## Features

### It asks before it guesses
A vague request has many right answers, so Parallume doesn't guess. It asks a few short questions that actually change the design: who it's for, the mood, what to show first. Answer with one tap, or type your own answer. It tells you what it understood and what it assumed, so nothing is decided behind your back.

### Your idea as three real designs
Not mood boards, not descriptions. Parallume builds three live designs from your idea, each a genuinely different take. "Fancy" might come back as quiet editorial luxury, a dark and dramatic version, and a bold, playful one. Each comes with real colors, real typefaces, layout and motion, so you can react to something real.

### Nothing you see is lost
Every round stays in your gallery, so the direction you skipped earlier is one click away. If none of them is right, ask for new ones and get ideas completely unlike anything you've seen so far.

### Make it yours
Pick a direction and shape it until it's right:
- **Edit the design directly.** Change any text by clicking on it.
- **Fine-tune any element.** Select it and adjust its color, weight, spacing, corners, shadow or animation.
- **Point and ask.** Or tell the AI what to change in your own words: "rewrite it punchier", "turn this into cards".
- **Recolor live.** Change any color in the palette and watch the whole design update.
- **Push the overall feel.** Calmer or bolder, lighter or darker, airier or tighter, more serious or more playful, plus a note in your own words.
- **Save, undo and reset** whenever you want, so trying ideas costs nothing.

### The prompt that builds exactly that
When it looks right, Parallume writes the prompt from your saved design, not from your first rough description. The prompt carries everything: exact hex colors, font names, sizes, layout, motion timings, the one signature detail that makes the design yours, and a list of generic AI clichés to stay away from.

Each prompt is written the way its tool understands best:

| You're making | Prompts for |
| --- | --- |
| Websites | Claude · ChatGPT · Gemini · v0 · Lovable |
| App screens | Claude · Gemini · v0 · Lovable · Figma Make |
| Posters and flyers | Midjourney · Ideogram · ChatGPT Images · Gemini · FLUX |
| Social graphics | Midjourney · Ideogram · ChatGPT Images · Gemini · FLUX |

### A style kit you can keep
Alongside the prompt you get the design's DNA: palette, font pairing, motion and keywords. You can reuse it across tools, hand it to a developer, or keep your brand consistent.

### Render images right there
For posters and social graphics, Parallume can draw the image in the app for free, so you see the result before taking it anywhere else.

## Who it's for

- **People with an idea and no design vocabulary.** These are founders, small businesses and creators who know the feeling they want but not what it's called.
- **Designers and creative professionals.** You can explore several directions in minutes, then hand an AI tool a brief precise enough to follow.
- **Developers and builders** who are tired of AI tools turning out the same generic look.

## How to use it

1. **Describe it.** For example: *"a website for my bakery, fancy but not snobby"*.
2. **Answer a few questions.** Tap or type.
3. **Pick a direction and shape it.** Edit, recolor, adjust, save.
4. **Copy your prompt.** Paste it into the tool you use and get what you designed.

**[Try it at parallume.vercel.app →](https://parallume.vercel.app)**

## Built with

- **Claude Opus 5.5** does the design thinking: the questions, the directions, the live designs and every prompt.
- **FLUX.1 [schnell]** is the open image model that draws photos and graphics.
- **Plain HTML, CSS and JavaScript** in the browser and **Node.js** on the server, with no framework and no build step.
- **Vercel** for hosting.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer and an [Anthropic API key](https://console.anthropic.com/).

```bash
git clone https://github.com/mahdiyar-A/Parallume.git
cd Parallume
npm install
cp .env.example .env     # add your ANTHROPIC_API_KEY
npm start                # open http://localhost:4800
```

Optional extras, such as free in-app image generation, are explained in [`.env.example`](.env.example). Run the tests with `npm test`.

## Project structure

```
Parallume/
├── public/       the app you see: page, flow, design editor, styles
├── server/       the design thinking: AI stages, design knowledge, images
│   ├── pipeline.js    how an idea becomes designs and prompts
│   └── lexicon.js     what Parallume knows about design and each AI tool
├── api/          hosting entry points
├── tests/        automated tests
└── docs/         banner, screenshot and brand files
```

## Design

Parallume's own look follows the same rules it gives AI tools: a few colors, real typography and nothing generic.

- **Colors:** warm paper `#F3EFE6`, deep ink `#16130F`, and one red accent `#E4442B`
- **Type:** Instrument Serif for headlines, Instrument Sans for text, JetBrains Mono for labels
- **Mark:** a red disc with a paper-colored core, which is also the dot that ends the headline

Brand sources are in [`docs/brand/`](docs/brand/).
