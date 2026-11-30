<p align="center">
  <a href="https://parallume.vercel.app"><img src="docs/banner.png" alt="Parallume: see it before you prompt it" width="100%"></a>
</p>

<p align="center">
  <a href="https://parallume.vercel.app"><b>Try Parallume live</b></a>
  &nbsp;·&nbsp;
  <a href="https://youtu.be/JX9BEMgvHk0"><b>Watch Demo Video</b></a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#run-it-locally">Run it locally</a>
</p>

<p align="center">
  <b>See it before you prompt it.</b><br>
  Parallume writes the prompt that gets AI to build your design right the first time,<br>
  and shows you what it will build before you use it, so you can change any part.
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

Parallume closes that gap by writing the prompt for you, and the prompt is the point. You describe what you want in your own words, however rough, and Parallume asks the questions a good designer would ask. Before you use the prompt, you see exactly what it will build, and you can change any part of it. When it looks right, you copy one prompt into your AI tool and get that design.

You stop arguing with the AI about what you meant, because you've already seen it, changed it and approved it.

<p align="center">
  <img src="docs/screenshot-home.png" alt="The Parallume start screen" width="100%">
</p>

## Features

### See it before you prompt it
Normally you write a prompt, run it, and hope. With Parallume the order flips: you see the design first, change it until it's right, and only then get the prompt. The design on your screen is what the prompt describes, so there are no surprises when you paste it into your tool.

### Questions written for your idea, not a form
Parallume reads what you typed and asks about that project only. A bakery website might get asked whether it should feel like a neighborhood shop or a pastry boutique. A gig poster might get asked whether it's for a punk show or a jazz night. That's up to five quick questions, each with suggested answers you can tap, or you can type your own. It also shows what it understood and what it assumed, so you can correct it before anything is built.

### Your idea as three real designs
Not mood boards, not descriptions. Parallume builds three live designs from your idea, each a genuinely different take with its own colors, typefaces, layout and motion. Every round stays in your gallery, so nothing you've seen is lost. If none of them is right, ask for new ones that look nothing like what came before.

### Change one part, keep the rest
You don't have to start over to fix one thing. Change just the headline, one button or one color, and everything else stays as it is.
- **Edit text directly** by clicking on it.
- **Fine-tune any element:** its color, weight, spacing, corners, shadow or animation.
- **Ask the AI** to change one element in your own words, like "rewrite it punchier" or "turn this into cards".
- **Recolor the palette** and watch the whole design update live.
- **Push the overall feel:** calmer or bolder, lighter or darker, airier or tighter, more serious or more playful, plus a note.
- **Save, undo and reset** at any time, so trying ideas costs nothing.

### One prompt with everything in it
You copy one prompt, paste it once, and you're done. There's no follow-up message explaining what you meant. The prompt holds the whole design:
- exact hex colors, font names and sizes
- layout and motion timings
- every edit you made and the feel you picked
- your note
- a list of generic AI clichés to stay away from

It's written the way your tool understands best:

| You're making | Prompts for |
| --- | --- |
| Websites | Claude · ChatGPT · Gemini · v0 · Lovable |
| App screens | Claude · Gemini · v0 · Lovable · Figma Make |
| Posters and flyers | Midjourney · Ideogram · ChatGPT Images · Gemini · FLUX |
| Social graphics | Midjourney · Ideogram · ChatGPT Images · Gemini · FLUX |

### Learn to speak design as you go
Every choice comes with the name a designer would give it, such as an editorial serif, generous whitespace or a staggered fade-in. You see what your taste is called, and next time you know how to ask for it.

### A style kit you can keep
Alongside the prompt you get the design's DNA: palette, font pairing, motion and keywords. Reuse it across tools, hand it to a developer, or keep a brand consistent.

### Render images right there
For posters and social graphics, Parallume can draw the image in the app for free, so you see the final picture before taking it anywhere else.

## Who it's for

Parallume makes design possible for anyone, with no training or design software needed.

- **Everyday people who want to make something.** You might be planning a birthday flyer, a portfolio, a menu for a café or a page for a side project. You know what you like, and Parallume handles the rest.
- **Founders, small businesses and creators** who need a site or a graphic that looks considered, not templated.
- **Designers and creative professionals** who want to explore several directions in minutes, then hand an AI tool a brief precise enough to follow.
- **Developers and builders** who are tired of AI tools turning out the same generic look.

## How to use it

1. **Describe it.** For example: *"a website for my bakery, fancy but not snobby"*.
2. **Answer a few questions** written for your idea. Tap or type.
3. **Pick a design and make it yours.** Change any part, see it update, save.
4. **Copy your one prompt.** Paste it into your tool and get the design you already saw.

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
