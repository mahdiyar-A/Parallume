// Parallume's design knowledge: the professional vocabulary the model uses to
// translate vague human words into specs another AI can follow. This is the
// part that makes the difference; the model supplies judgment, this supplies
// the language and the guard rails.

export const MEDIA = {
  website: {
    label: "Website",
    targets: ["claude", "chatgpt", "gemini", "v0", "lovable"],
    canvas: "Responsive web page. Preview at 1280px wide desktop.",
    conventions:
      "Navigation, a hero that states the offer in one line, 2-4 content sections, one primary call to action, footer. Mobile-first breakpoints. Real copy, never lorem ipsum.",
  },
  app: {
    label: "App screen",
    targets: ["claude", "gemini", "v0", "lovable", "figma"],
    canvas: "Mobile app screen at 390x844 (iPhone 15) unless the user means desktop software or a dashboard (1440x900).",
    conventions:
      "Status bar, clear screen title, thumb-reachable primary action, 44px minimum tap targets, tab bar or navigation pattern that fits the platform, empty/loading states named.",
  },
  poster: {
    label: "Poster / flyer",
    targets: ["flux", "chatgpt_image", "midjourney", "gemini_image", "ideogram"],
    canvas: "Portrait poster, 2:3 (e.g. 24x36 in, or 1080x1620 px for preview). A4/A3 if they say flyer or print.",
    conventions:
      "One dominant focal point, a strict type hierarchy (headline, key info, details), date/place/call to action legible from distance, safe margins, bleed for print.",
  },
  social: {
    label: "Social graphic",
    targets: ["flux", "chatgpt_image", "midjourney", "gemini_image", "ideogram"],
    canvas:
      "Instagram post 1080x1350 (4:5) by default. Story/Reel 1080x1920 (9:16). YouTube thumbnail 1280x720. LinkedIn banner 1584x396. X post 1600x900.",
    conventions:
      "Readable at thumbnail size, at most 7 words of large text, high contrast, one idea per graphic, brand color present, text kept out of the platform's UI overlay zones.",
  },
};

export const TARGETS = {
  claude: { label: "Claude", kind: "code", style: "Structured spec with headed sections and exact values (hex colors, font names, px sizes, ms timings). Ask for a single self-contained file or React component. Claude follows explicit constraints and 'avoid' lists closely." },
  chatgpt: { label: "ChatGPT", kind: "code", style: "Clear numbered requirements with exact values. Ask for complete runnable code in one file. Restate the most important constraint at the end." },
  gemini: { label: "Gemini", kind: "code", style: "Written for Gemini in Canvas or Google AI Studio's Build mode. Open with one line on what to build and for whom, then the visual direction with exact values (hex colors, Google Font names, px sizes, ms timings), then the page section by section. Ask for a single self-contained HTML file with inline CSS and JS that previews immediately, no build step. Gemini drifts toward generic Material styling: say plainly which defaults to avoid, and restate the signature idea at the end." },
  v0: { label: "v0", kind: "code", style: "Describe the page section by section in plain imperative sentences. v0 defaults to shadcn/ui and Tailwind: name Tailwind-friendly values and say explicitly when to break the shadcn look." },
  lovable: { label: "Lovable", kind: "code", style: "Product-first: one line on what the app is and who it is for, then pages, then the visual direction with exact values. Short paragraphs, no code." },
  figma: { label: "Figma Make", kind: "code", style: "Describe frames, auto-layout, components and variants, plus exact tokens (colors, type styles, spacing scale)." },
  chatgpt_image: { label: "ChatGPT Images", kind: "image", style: "Full descriptive sentences in natural language: subject, composition, style, lighting, palette, then the exact text to render in quotes with its placement. State the aspect ratio. It renders text well; keep text short." },
  midjourney: { label: "Midjourney", kind: "image", style: "Comma-separated visual phrases from most to least important: subject, medium/style, composition, lighting, color, texture, references to art movements (not living artists). End with parameters like --ar 4:5 --style raw --v 7. Midjourney is weak at exact text: keep words to 1-3 or plan to add type after." },
  gemini_image: { label: "Gemini (Nano Banana)", kind: "image", style: "Conversational and specific, like briefing a designer: what it is, the layout from top to bottom, exact text in quotes, colors by name and hex, mood. Mention the aspect ratio." },
  flux: { label: "FLUX (renders here, free)", kind: "image", style: "Parallume renders this prompt itself with the open FLUX.1 [schnell] model, exactly as written, so it must stand alone and leave nothing to chance. Plain descriptive sentences, most important first: the subject and focal point; composition and camera (angle, lens, framing, where empty space sits for type); lighting; colors by name with their hex in brackets (FLUX follows color words better than codes); materials and texture; mood and the style or medium (for example risograph print, Swiss poster, 35mm editorial photo). On-image text: at most 4 words, in double quotes, with its type style and placement; FLUX spells short text well and long text badly. No parameters, weights or negative prompt (schnell ignores them). 60-120 words." },
  ideogram: { label: "Ideogram", kind: "image", style: "Lead with the typography and text (Ideogram's strength), in quotes, with font character (e.g. 'condensed grotesque, all caps'). Then layout, palette, style. Choose the Design style for graphic work." },
};

// Vague words people actually use, with the several things each can mean.
// The model picks readings that disagree with each other on purpose.
export const VAGUE = {
  fancy: ["Editorial luxury: high-contrast serif display (Didone), vast whitespace, monochrome plus one metallic or deep accent, slow 600-900ms fades", "Kinetic experimental: scroll-driven animation, kinetic typography, cursor-reactive hero, WebGL gradient or shader background", "Glossy product: layered depth, glassmorphism panels, soft glows, bento-grid features, spring-physics hover (stiffness 300, damping 20)"],
  modern: ["Swiss/International: strict 12-column grid, neo-grotesque sans, flush-left ragged-right, generous negative space", "Neo-brutalist: raw borders, hard 4-6px offset shadows, clashing flat colors, monospace accents", "Soft tech: rounded 16-24px radii, subtle gradients, frosted surfaces, micro-interactions"],
  clean: ["Swiss minimal: one typeface family, neutral palette with one accent, rigid grid, no decoration", "Japanese-inspired ma: asymmetric balance, lots of breathing room, hairline rules, muted naturals", "Scandinavian: warm whites, light woods/beiges, rounded humanist sans, soft shadows"],
  minimal: ["Monochrome typographic: type is the only image, one weight contrast, huge scale jumps", "Gallery white: content floats on white, thin captions, grid of images, no chrome", "Quiet warm: off-white paper, one earthy accent, humanist serif body"],
  premium: ["Quiet luxury: restrained serif, cream/ink palette, thin rules, slow reveals, no gradients", "Dark luxe: near-black with warm metallic accent (champagne #C8A96A), cinematic full-bleed imagery", "Architectural: big grid, sharp edges, oversized numerals, concrete grays with one saturated accent"],
  professional: ["Corporate clarity: navy/slate, solid neo-grotesque, clear hierarchy, trust signals", "Consultancy editorial: serif headlines, data callouts, generous margins", "Modern SaaS done well: one confident brand color, crisp product shots, no gradient clichés"],
  fun: ["Memphis revival: squiggles, confetti shapes, clashing pastels and primaries, tilted elements", "Playful 3D: chunky clay-render shapes, bouncy springs, rounded display type", "Sticker-book collage: cut-out shapes, hand-drawn doodles, rotated stickers, marker textures"],
  bold: ["Big-type maximalism: viewport-wide headline, extreme weight contrast, two saturated colors", "Color blocking: large flat fields of complementary color, hard edges, no gradients", "Poster-grade: one striking image, condensed all-caps display, high contrast"],
  cozy: ["Warm craft: terracotta/cream/olive, rounded serif, paper grain texture, hand-drawn accents", "Cottage editorial: botanical illustrations, soft muted greens, italic serif accents", "Lo-fi warm: film grain, sunset gradients, rounded friendly sans"],
  techy: ["Terminal aesthetic: monospace, green/amber on black, ASCII ornaments, blinking caret", "Data-viz futurism: thin grid lines, glowing nodes, technical annotations, dark mode", "Engineering spec: blueprint blue, dimension lines, mono labels, precise grid"],
  futuristic: ["Chrome Y2K: liquid metal, iridescent gradients, bubble type, lens flares", "Cyber minimal: deep black, single neon line accent, wide-tracked sans, HUD details", "Bio-organic: soft blobs, morphing shapes, translucent membranes, pearlescent palette"],
  elegant: ["Classic serif: Didone headlines, ivory and black, centered symmetric layout", "Art Deco: geometric ornament, gold on deep green or navy, stepped forms", "Fashion editorial: oversized italic serif, model-scale imagery, asymmetric crop"],
  edgy: ["Grunge collage: photocopy textures, torn paper, distressed type", "Acid graphics: chrome type, warped grids, neon on black, rave posters", "Brutalist raw: default fonts on purpose, visible structure, harsh contrast"],
  retro: ["70s groovy: warm orange/brown/mustard, rounded bold serifs (Cooper-like), sunbursts", "80s synthwave: grid horizon, magenta/cyan, chrome type", "90s web: pixel fonts, bevels, tiled backgrounds, intentionally kitsch"],
  organic: ["Natural earthy: clay, sage, sand, irregular blob shapes, hand-made textures", "Botanical: leaf illustrations, flowing lines, serif italics", "Fluid: soft gradients that morph, curved section dividers, liquid motion"],
  "moving / alive / things running": ["Scroll-triggered reveals: staggered 60-80ms fade-and-rise as sections enter", "Parallax depth: 3-4 layers moving at different speeds", "Ambient motion: slowly drifting gradient mesh, floating particles, marquee ticker", "Interactive: magnetic buttons, cursor-follow highlight, hover distortion"],
  "not boring / unique / different": ["Broken grid: overlapping elements, off-axis type, intentional asymmetry", "Unexpected material: risograph texture, halftone, paper cut-out, embossed", "Signature interaction: one memorable behavior the site is known for"],
};

export const STYLES = [
  "Swiss / International Typographic: grid, sans, objectivity, asymmetric layouts",
  "Bauhaus: primary colors, circles/squares/triangles, geometric sans",
  "Brutalism / neo-brutalism: raw structure, hard shadows, flat clashing color",
  "Editorial / magazine: serif display, columns, pull quotes, big imagery",
  "Art Deco: geometric ornament, metallic accents, symmetry",
  "Memphis: squiggles, terrazzo, clashing pastels, playful geometry",
  "Y2K / chrome: iridescence, liquid metal, bubble type",
  "Glassmorphism: frosted translucent layers over vivid backgrounds",
  "Claymorphism / soft 3D: puffy rounded shapes, inner shadows",
  "Risograph / print: grain, misregistered overlays, limited spot colors",
  "Bento grid: modular rounded tiles of varied size, product storytelling",
  "Organic / biophilic: natural palette, blobs, hand-made texture",
  "Cyberpunk / HUD: neon on black, scan lines, technical labels",
  "Japanese minimalism: ma (negative space), asymmetry, restraint",
  "Constructivism: diagonals, red/black, bold blocks, photomontage",
  "Psychedelic / acid: warped type, saturated gradients, liquid forms",
  "Scrapbook / collage: cut-outs, tape, stickers, mixed media",
  "Dark academia: deep browns/greens, classic serifs, paper and ink",
];

export const MOTION = [
  "Fade-and-rise reveal: opacity 0->1, translateY 16->0, 600ms, cubic-bezier(.2,.7,.2,1), 70ms stagger",
  "Parallax: background layers at 0.3x-0.6x scroll speed",
  "Kinetic type: letters split and animate in sequence, 30ms per character",
  "Marquee: infinite horizontal ticker, 30-40s per loop, pauses on hover",
  "Magnetic button: element pulls up to 8px toward the cursor within 80px",
  "Spring hover: scale 1.03 with spring (stiffness 300, damping 20)",
  "Gradient drift: background mesh animates hue/position over 12-20s, ease-in-out, infinite",
  "Scroll-linked progress: element transforms tied directly to scroll position",
  "Page transition: shared-element morph or curtain wipe, 500-700ms",
  "Always: honor prefers-reduced-motion by removing non-essential animation",
];

export const LAYOUTS = [
  "Split hero (text one side, visual other)", "Full-bleed image hero with overlaid type", "Centered statement hero",
  "Asymmetric editorial grid", "Bento grid", "Broken grid with overlaps", "Single-column long-read",
  "Horizontal scroll gallery", "Sticky side navigation with scrolling content", "Card masonry", "Z-pattern alternating sections",
];

// What makes AI-generated design recognisable. Every prompt bans these unless
// the user explicitly asked for one.
export const GENERIC_AI_LOOK = [
  "Purple-to-blue or indigo-to-pink gradients",
  "A centered hero with a headline, subline and two buttons, followed by three identical feature cards with icons",
  "Inter or system font for everything with no typographic personality",
  "Uniform 8-12px rounded corners and the same soft drop shadow on every element",
  "Generic 'glow' blobs behind the hero",
  "Stock 3D abstract shapes or isometric illustrations",
  "Emoji used as icons",
  "Fade-up animation applied identically to every element",
  "Gray-on-white low-contrast body text",
  "Filler copy like 'Revolutionize your workflow' or 'Unlock the power of'",
];

export function knowledge() {
  const block = (title, lines) => `## ${title}\n${lines.map((l) => "- " + l).join("\n")}`;
  return [
    "# Parallume design knowledge",
    block("Media we design (canvas and conventions)", Object.entries(MEDIA).map(([k, m]) => `${k} (${m.label}): ${m.canvas} ${m.conventions}`)),
    block("Vague words and what they can mean (pick readings that disagree with each other)", Object.entries(VAGUE).map(([w, list]) => `"${w}" -> ${list.join(" | ")}`)),
    block("Style movements to draw from and combine", STYLES),
    block("Motion vocabulary with real parameters", MOTION),
    block("Layout patterns", LAYOUTS),
    block("The generic AI look: never produce these unless the user explicitly asks", GENERIC_AI_LOOK),
    block("How each target AI wants to be prompted", Object.entries(TARGETS).map(([k, t]) => `${k} (${t.label}, ${t.kind}): ${t.style}`)),
  ].join("\n\n");
}
