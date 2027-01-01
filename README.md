# Pencil

**Pencil** is an open-source, zero-diffusion, zero-API-key AI skill that explains anything—questions, PDFs, slide decks, folders, photographs, web links, or 1–3+ hour YouTube lectures—as a spoken 2D vector animation drawn stroke by stroke, or as an interactive 3D model you can turn around and explore.

Every lesson uses the **exact same clean player UI** across desktop and mobile, now upgraded with:
- **Universal Cross-LLM Compatibility**: Runs cleanly on Desktop CLIs, Gemini Task Mode, **Mobile/Web ChatGPT** (Python-only packager), **Mobile/Web Claude** (zero-Node HTML Artifacts), and plain-text chats (GitHub Pages `#z=` viewer).
- **Bulletproof 3-Layer Mobile Voice Engine**: Pre-baked zero-API-key neural voices (Layer 1) + hardened `speechSynthesis` with async voice polling & fuzzy locale matching (Layer 2) + deterministic WPM silent clock & opt-in WASM TTS (Layer 3). Zero `"English is not supported by the device"` errors!
- **Optional Captions (`CC`)**: Clean toggle right in the control bar (`--captions on|off`), persisted safely even inside sandboxed iframes.
- **Deterministic MP4 Export (Zero-LLM)**: One-click export directly inside `lesson.html` (or `--export-mp4` in CLI) using `mediabunny` WebCodecs H.264 + AAC for **2D & 3D**, **with voice or silent**, in **Landscape 16:9 (1280×720)** or **Portrait 9:16 (720×1280)**.
- **Unlimited Long-Form Chapter Loop**: Ingest 1–3+ hour YouTube videos, 100+ page PDFs, or 90+ slide PPTXs via `plan → build-chapter → status → stitch` with persistent `visual_bible.json` continuity and full resumability.
- **Narration-to-Visual Delta Timing QA**: Automatically catches empty beats, premature label narration, overloaded sentences, and unmatched color/motion claims—both with Chromium (`scripts/timing-qa.mjs`) and without Chromium (`scripts/static-qa.mjs`, `scripts/static_qa.py`).
- **Core Engine Lock (0% Modification Guarantee)**: `.pencil-core-lock.sha256` locks all 20 core 2D/3D engine files & specs (`npm run verify:core`).

---

## Quick Start by Platform

### 1. Desktop CLIs & Coding Agents (Claude Code, Cursor, Codex, Antigravity, Gemini CLI)

```bash
npx skills add kushagarwal2910-lang/pencil
# or: git clone https://github.com/kushagarwal2910-lang/pencil.git pencil
cd pencil && npm install
```

Then ask your agent:
- *"Use pencil to explain how a four-stroke engine works."*
- *"Use pencil to build a 3D interactive quadcopter drone showing thrust, yaw, and pitch."*
- *"Use pencil on this 2-hour YouTube lecture link and explain every chapter."*

Direct CLI usage (Node 22.18+, or use `dist/sketchpad-cli.mjs` on Node 18+):

```bash
# Build 2D or 3D lesson with pre-baked neural voice + timing QA + optional MP4
node scripts/sketchpad.mjs make lesson.xml --out lesson.html --language en --tts auto --captions on
node scripts/sketchpad.mjs make model.js --out drone.html --language en --export-mp4 drone-16x9.mp4 --aspect 16:9
```

### 2. Gemini Task Mode (Desktop & Mobile)

Paste the repo link or attach `pencil.zip` and ask:
> Use the Pencil skill from https://github.com/kushagarwal2910-lang/pencil to explain [topic / PDF / YouTube link / photo].

Gemini Task Mode runs **Tier 1** automatically, pre-bakes neural voice MP3s inside `lesson.html` (fixing mobile WebView speech errors), verifies timing sync + visual contact sheets, and delivers one playable `lesson.html` with `CC` toggle and `Export MP4`.

### 3. Mobile & Web ChatGPT (No Node.js / No Chromium — Tier 2a)

ChatGPT runs in a Python-only sandbox. Upload `pencil.zip` (or share the raw links below) and ChatGPT automatically uses **Tier 2a**:
1. Generates `lesson.xml` or `model.js` using its native multimodal understanding of whatever you uploaded/pasted.
2. Runs `python scripts/static_qa.py lesson.xml` (checks IDs, anchors, bounds, and timing sync).
3. Runs `python scripts/package_lesson.py lesson.xml --out lesson.html --language en` to output a single downloadable self-contained `lesson.html`.

### 4. Mobile & Web Claude (HTML Artifacts — Tier 2b)

Claude Artifacts have no bash/Node/Chromium. Upload `pencil.zip` (Settings → Capabilities → Skills → Upload skill) or paste the raw URLs. Claude generates a single self-contained HTML Artifact containing the compact `lesson.xml` / `model.js` payload + `dist/pencil-browser-runtime.min.js` loader, which compiles and renders the exact same 2D/3D Pencil lesson directly in your phone's browser!

### 5. Plain-Text Chats / Instant Share Link (Tier 3)

Open [`docs/index.html`](docs/index.html) (or GitHub Pages `https://kushagarwal2910-lang.github.io/pencil/`), paste any `lesson.xml` or `model.js`, press **Play Lesson**, or click **Copy Share Link** for a 1-tap `#z=` URL.

---

## Unlimited Long-Form Chapter Loop (YouTube / 100+ Page PDF / 90+ Slide PPT)

```bash
# 1. Segment into resumable chapters + create visual_bible.json
#    (Multimodal host LLMs should analyze natively first and pass --notes brief.md!)
node scripts/sketchpad.mjs plan "https://www.youtube.com/watch?v=VIDEO_ID" --project ./course --language en

# 2. Check progress
node scripts/sketchpad.mjs status --project ./course

# 3. Build chapters one by one (or in parallel subagents) — 100% resumable
node scripts/sketchpad.mjs build-chapter 1 --project ./course --input ch01.xml --tts auto
node scripts/sketchpad.mjs build-chapter --next --project ./course --input ch02.xml --tts auto

# 4. Stitch into ONE unified multi-chapter lesson.html (+ optional full-lesson MP4)
node scripts/sketchpad.mjs stitch --project ./course --out course.html --export-mp4 course.mp4 --aspect 16:9
```

---

## CLI Options Reference

| Flag | Values | Purpose |
| --- | --- | --- |
| `--tts` | `auto` \| `neural` \| `browser` \| `none` | Layer 1 pre-baked Edge neural MP3s (default `auto`), browser-only, or silent clock |
| `--tts-voice` | e.g. `hi-IN-SwaraNeural` | Override neural voice for any language |
| `--tts-bitrate` | e.g. `24k`, `32k` | Optional lean mono MP3 re-encode via `ffmpeg` |
| `--captions` | `on` \| `off` | Initial `CC` captions state (user can toggle live anytime) |
| `--offline-tts` | `none` \| `piper` | Opt-in lazy WASM TTS adapter fallback when offline |
| `--export-mp4` | `<file.mp4>` | Deterministic CLI MP4 export via WebCodecs / ffmpeg |
| `--aspect` | `16:9` \| `9:16` | Landscape (`1280×720`) or Portrait (`720×1280`) |
| `--fps` | `15`–`60` (default `30`) | Deterministic virtual clock frame rate |

---

## Integrity Checks & Build Scripts

```bash
npm run verify:core     # Verifies all 20 locked 2D/3D core files against .pencil-core-lock.sha256
npm run build:runtime   # Rebuilds dist/pencil-browser-runtime*.min.js & dist/sketchpad-cli.mjs
node scripts/static-qa.mjs lesson.xml   # Zero-Chromium JS pre-flight + timing-sync QA
python scripts/static_qa.py lesson.xml  # Zero-Chromium Python pre-flight + timing-sync QA
```

---

## Architecture (0% Modification of Core 2D/3D Engines)

| Path | Role |
| --- | --- |
| `kits/2d/`, `kits/3d/`, `references/draw-2d.md`, `references/build-3d.md` | **STRICT READ-ONLY** core 2D/3D engines & specs (locked in `.pencil-core-lock.sha256`) |
| `player/voice-engine.js` | 3-layer mobile-hardened voice engine (pre-baked `<audio>` + hardened `speechSynthesis` + silent clock / opt-in Piper WASM) |
| `player/export-mp4.js`, `player/vendor/mediabunny.min.js` | Deterministic virtual-clock 2D/3D MP4 exporter (16:9 & 9:16, voice/silent, captions on/off) |
| `player/enhancements.js`, `player/enhancements.css` | Minimal native-matching `CC` toggle, Export MP4 popover, and multi-chapter jumper |
| `src/neural-tts.ts` | Build-time zero-API-key neural TTS (`edge-tts-universal` + Python `edge-tts` fallback) |
| `scripts/timing-qa.mjs` | Narration-to-visual delta timing QA (2D & 3D) |
| `scripts/static-qa.mjs`, `scripts/static_qa.py`, `scripts/package_lesson.py` | Zero-Chromium Tier 2 verifiers & ChatGPT Python packager |
| `scripts/build-runtime.mjs` | Builds Tier 2 browser runtimes & Node 18+ CLI bundle (`dist/`) |
| `scripts/ingest.mjs`, `scripts/ingest_helper.py`, `scripts/chapter-pipeline.mjs` | Unlimited YouTube/PDF/PPTX/DOCX ingestion & resumable chapter-loop engine |
| `docs/index.html` | Tier 3 GitHub Pages zero-install `#z=` lesson viewer |

## License

Pencil core is yours, except `three.js` (MIT), `pdfjs-dist` (Apache-2.0), `mediabunny` (MPL-2.0), `youtubei.js` (MIT), `esbuild` (MIT). Optional neural TTS backends: `edge-tts-universal` (AGPL-3.0) / Python `edge-tts` (LGPL-3.0) — used solely as build-time CLI tools to synthesize audio files.
