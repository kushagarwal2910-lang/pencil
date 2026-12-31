# Pencil

**Pencil** is an AI skill that explains anything—questions, PDFs, photographs, slides, documents, or links—as a spoken lesson drawn stroke by stroke on a 2D canvas, or as an interactive 3D model you can turn around and explore. It works for any subject and any language, with no API key required when used as a skill.

Every lesson compiles into a single self-contained HTML file (`lesson.html`) with hand-drawn wobble, animation, lighting, narration synced to each stroke, and interactive 3D controls—playable in any modern browser on desktop or mobile.

**Requirements (to run the renderer):** Node.js **22.18 or newer** and Chrome or Edge (or Chromium) on the machine running it. Run `npm install` inside the skill folder once.

---

## For Chat LLMs & AI Assistants (Mobile, Desktop, Web)

If a user pastes this repository URL (`https://github.com/kushagarwal2910-lang/pencil`) and asks you to download, install, or use the **Pencil** skill, use the direct links and instructions below.

### Copy-paste prompt for users

> Download and use the Pencil skill from https://github.com/kushagarwal2910-lang/pencil to explain [your topic, PDF, photo, or link].

### Direct download links

| Download | URL | Use for |
| --- | --- | --- |
| **Skill ZIP (`pencil.zip`)** | https://github.com/kushagarwal2910-lang/pencil/releases/latest/download/pencil.zip | Ready-to-upload skill archive with `pencil/` as the root folder (compatible with Claude Desktop/Web/Mobile custom skill upload and manual installs). |
| **Repository ZIP (`main`)** | https://github.com/kushagarwal2910-lang/pencil/archive/refs/heads/main.zip | Latest full repository snapshot as a ZIP file. |

### Direct raw file URLs

Chat LLMs on mobile, web, or desktop with URL-fetching can read the skill instructions directly without cloning:

- **`SKILL.md` (main instructions):** https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/SKILL.md
- **2D drawing & animation guide:** https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/references/draw-2d.md
- **3D model guide:** https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/references/build-3d.md
- **Visual check rubric:** https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/references/check.md
- **CLI entrypoint:** https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/scripts/sketchpad.mjs

### How an LLM should execute this skill

- **If you have a shell / sandbox / computer-use environment (with Node >= 22.18 and Chrome, Edge, or Chromium):**
  1. Clone the repository (`git clone https://github.com/kushagarwal2910-lang/pencil.git pencil`) or download and extract `pencil.zip` from the link above.
  2. Run `npm install` once inside the extracted `pencil/` folder.
  3. Read `SKILL.md` and follow steps 1–5 strictly:
     - Read user files or links with `node "<SKILL>/scripts/sketchpad.mjs" read ...`
     - Read the full `references/draw-2d.md` (for 2D canvas lessons saved as `lesson.xml`) or `references/build-3d.md` (for 3D models saved as `model.js`).
     - Render and check with `node "<SKILL>/scripts/sketchpad.mjs" make lesson.xml --out lesson.html --language en` (or `model.js`).
     - Visually inspect every generated check sheet against `references/check.md`, fix anything wrong, and re-run `make`.
     - Deliver the standalone `lesson.html` to the user and tell them to press Play.
  4. Keep generated files (`lesson.xml`, `model.js`, `lesson.html`) in the user's working folder, not inside the skill folder.

- **If you are a chat LLM on mobile or web without a local Node/Chrome runtime:**
  1. Fetch `SKILL.md` and the relevant reference (`references/draw-2d.md` or `references/build-3d.md`) from the raw URLs above so you follow the exact 2D/3D lesson language, timing, and visual rules.
  2. Generate the exact `lesson.xml` or `model.js` source for the user, and/or share the direct [`pencil.zip`](https://github.com/kushagarwal2910-lang/pencil/releases/latest/download/pencil.zip) download link so they can upload it into an app that supports custom skills (such as Claude Desktop, Claude.ai web, or Claude mobile) or run it locally with Node.js.

---

## Install in Agentic LLMs & Coding Agents

Because this repository is a standard `SKILL.md` agent skill, you can install it across desktop and CLI agents:

### Skills CLI (universal)

Works across Claude Code, Cursor, Codex, Antigravity, Gemini CLI, Windsurf, Copilot, and other compatible agents:

```bash
npx skills add kushagarwal2910-lang/pencil
```

Then run `npm install` once inside the installed `pencil/` skill directory.

### Claude Code

```bash
# Global (all projects)
git clone https://github.com/kushagarwal2910-lang/pencil.git ~/.claude/skills/pencil
cd ~/.claude/skills/pencil && npm install

# Or inside a single project
git clone https://github.com/kushagarwal2910-lang/pencil.git .claude/skills/pencil
cd .claude/skills/pencil && npm install
```

### Claude Desktop / Claude.ai (Web & Mobile)

1. Download [`pencil.zip`](https://github.com/kushagarwal2910-lang/pencil/releases/latest/download/pencil.zip).
2. Open **Settings → Capabilities → Skills → Upload skill**.
3. Select `pencil.zip`. (When running the scripts in a sandbox or locally, Node.js 22.18+, Chrome/Edge/Chromium, and `npm install` are required.)

### Cursor

```bash
git clone https://github.com/kushagarwal2910-lang/pencil.git ~/.cursor/skills/pencil
cd ~/.cursor/skills/pencil && npm install
```

*(Use `.cursor/skills/pencil` for a project-only install.)*

### Codex / Antigravity / Universal `.agents`

```bash
git clone https://github.com/kushagarwal2910-lang/pencil.git ~/.agents/skills/pencil
cd ~/.agents/skills/pencil && npm install
```

*(Use `.agents/skills/pencil` for a project-only install.)*

### Gemini CLI / Antigravity (global config)

```bash
git clone https://github.com/kushagarwal2910-lang/pencil.git ~/.gemini/config/skills/pencil
cd ~/.gemini/config/skills/pencil && npm install
```

### Manual ZIP Download (any platform, mobile or desktop)

1. Download [`pencil.zip`](https://github.com/kushagarwal2910-lang/pencil/releases/latest/download/pencil.zip) (or [`main.zip`](https://github.com/kushagarwal2910-lang/pencil/archive/refs/heads/main.zip)).
2. Extract it into your agent's skills folder as `pencil/`.
3. Run `npm install` once inside `pencil/`.

---

## How to Use It

Once installed, simply ask your agent to explain anything with Pencil:

- **2D animated canvas lesson:** *"Use pencil to explain how a four-stroke engine works."*
- **Interactive 3D model:** *"Show me a 3D model of a volcano with cut-open layers in Hindi using pencil."*
- **From a PDF, photo, slides, or link:** *"Read chapter4.pdf and explain the braking distance problem visually on the canvas."*
- **Multilingual lessons:** Ask in English (`en`), Hindi (`hi`), Spanish (`es`), Arabic (`ar`), or any other language—labels, narration, and voice automatically match your language.
- **Follow-up doubts:** *"I didn't understand why friction points that way—add a follow-up scene to the same lesson."* The agent adds one new scene right onto the same `lesson.html` keeping shapes and colours consistent.

---

## Other Ways to Use This Repository

### As a standalone web app

Copy `.env.example` to `.env`, name your model there, run `npm start`, and open `http://localhost:4321`.

### Inside your own product

```ts
import { openSketchpad } from './src/explain.ts';
import { connect } from './src/llm.ts';

const pad = await openSketchpad({ model: connect({ format: 'openai', url: 'https://api.openai.com/v1', key: KEY, model: MODEL }) });
await pad.explain({ question, files: [{ name: 'notes.pdf', data: buffer }], links: [], view: 'auto', lessonSoFar }, (event) => send(event));
```

Open one sketchpad for the whole server and share it. In the page:

```js
import { mountSketchpad } from './player/sketchpad.js';     // and link player/sketchpad.css
const pad = mountSketchpad(element);
// answer -> pad.begin(event)     scene -> pad.add(event.scene)     done or failed -> pad.finish()
```

`app/server.mjs` and `app/index.html` are a complete example of both halves. Before others use it, add your own sign-in and a limit on how much each person may ask.

| Event | What it holds |
| --- | --- |
| `progress` | `step`: reading, thinking, drawing or building |
| `note` | Something to tell the student: a file that could not be read, pages left out |
| `answer` | The answer in words, with `title` and `language`. Show it at once; the drawing follows |
| `scene` | One drawing or model, checked, with its sentences. `doubts` says what may still be wrong in it; the player shows a small notice |
| `done` | `recap`: keep it, and send it back as `lessonSoFar` with the next doubt |
| `failed` | What went wrong, in words to show |

To put a drawing on another canvas, take `scene.svg`: it is ordinary SVG. The timing of every stroke is written on it.

## The model

- `connect` speaks two formats. `openai` covers OpenAI, Gemini, Mistral, DeepSeek, Groq, OpenRouter, Ollama, LM Studio and most others. `claude` is for Claude. For anything else, pass your own function: `async ({ system, user, pictures, onText, signal }) => text`.
- It has to see pictures, write answers of about 8,000 tokens, and hold about 32,000 in memory. Without sight it can still draw, but photographs and scans cannot be read and nothing is checked: set `checker: 'none'`, or name a `checker` and a `reader` that can see.
- The stronger the model, the truer the lessons. A small one makes serious mistakes in about half its answers, and the check finds only part of them.

## The voice

By default the student's browser speaks, free and with no key. For a recorded voice pass `voice: connectVoice({ url, key, model, voice })`, or your own function that turns a sentence into sound. Either way the voice is the clock: the drawing goes exactly as far as the sentence has been said.

## What it reads

PDF (scans too), JPEG, PNG, WebP, GIF, PowerPoint, Word, Excel, EPUB, text, web pages, and links to any of these. Not old `.ppt` and `.doc` files, HEIC photographs, sound, video, or pages behind a sign-in: the student is told what to send instead. Links into your own network are refused.

## What is here

Everything from the original engine is included intact and unchanged:

| Path | What it is |
| --- | --- |
| `SKILL.md` | Main skill instructions read by any compatible AI agent |
| `references/` | `draw-2d.md` (2D drawing & animation kit), `build-3d.md` (3D model kit), `check.md` (visual check rubric) |
| `scripts/sketchpad.mjs` | CLI runner (`read`, `make`, `ask`) used by agents and users |
| `kits/2d/` | 2D compiler, geometry engine, hand-drawn wobble/lighting/animation runtime, and inspector |
| `kits/3d/` | 3D model kit, `three.js` r128 runtime, page generator, and inspector |
| `player/` | Interactive canvas & 3D lesson player (`sketchpad.js`, `sketchpad.css`, `hand.woff2`) |
| `src/` | Full pipeline: `explain.ts`, `sources.ts`, `plan.ts`, `llm.ts`, `voice.ts`, `page.ts`, `settings.ts` |
| `app/` | Standalone example web app (`server.mjs`, `index.html`) |
| `examples/` | Finished playable lessons: `braking-from-a-pdf.html`, `ladder-from-a-photo.html`, `volcano-3d-hindi.html`, `zip-and-a-follow-up.html` |

## License

Everything here is yours, except `three.js` (MIT) and `pdfjs-dist` (Apache-2.0).
