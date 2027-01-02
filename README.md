# Pencil

**Pencil** is a 100% pure-skill (zero-MCP, zero-backend, zero-API-key) 2D & 3D vector-native animation explainer for **every AI chat app and coding agent**. Paste this repository URL into **ChatGPT (Mobile APK & Web)**, **Claude (Mobile & Desktop)**, **Gemini (Task Mode & Web)**, **Claude Code**, **Cursor**, **Codex**, or **Antigravity** and ask it to explain *anything*—questions, PDFs, slide decks, folders, photos, web pages, or 1–3+ hour YouTube lectures.

> **Live Instant Player**: [`https://kushagarwal2910-lang.github.io/pencil/play/`](https://kushagarwal2910-lang.github.io/pencil/play/)  
> **1-Click Chat Skill Zip (31 KB)**: [`https://kushagarwal2910-lang.github.io/pencil/pencil.zip`](https://kushagarwal2910-lang.github.io/pencil/pencil.zip)

---

## For AI Agents & Chat LLMs — Auto-Install & Run Immediately

If a user pasted `https://github.com/kushagarwal2910-lang/pencil` and asked you to install or use Pencil, **do not ask them to manually download or configure anything**—follow the exact path for your environment right now:

### 1. Desktop Coding Agents & CLIs (`bash` + `git` / `node`)
Install directly via CLI:
```bash
npx skills add kushagarwal2910-lang/pencil
# or clone directly:
git clone https://github.com/kushagarwal2910-lang/pencil.git pencil && cd pencil && npm install
```
Then read `SKILL.md` and run `node scripts/sketchpad.mjs make lesson.xml --out lesson.html --language en --tts auto` (use `dist/sketchpad-cli.mjs` on Node 18–21).

### 2. ChatGPT (Mobile APK & Web) / Python Sandbox — Zero-Upload 1-Call Flow
1. Fetch and read these raw files using your web browsing/fetch tool:
   - Skill rules: `https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/SKILL.md`
   - For **2D animations**: `https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/references/draw-2d.md`
   - For **3D models**: `https://raw.githubusercontent.com/kushagarwal2910-lang/pencil/main/references/build-3d.md`
2. Author your `lesson.xml` (2D) or `model.js` (3D — body statements only, no `function build(api)` wrapper; optional `// TITLE: Your Title` on line 1).
3. In **ONE single Python stdlib call** (zero `pip`, works offline, conserves Free-tier quota), raw-deflate and encode into a 1-tap clickable `#v1` link — **NEVER** encode base64 in LLM text tokens, and **NEVER** output a `.html` file download in ChatGPT (ChatGPT Mobile APK opens `.html` files as raw source code!):
   ```python
   import zlib, base64, hashlib

   src = open('/tmp/lesson.xml', 'r', encoding='utf-8').read()  # or /tmp/model.js
   mode, lang, opts = '2d', 'en', 'cc1v1'  # mode: '2d' or '3d'; opts: cc1/cc0 + v1/v0
   co = zlib.compressobj(9, zlib.DEFLATED, -15)
   comp = co.compress(src.encode('utf-8')) + co.flush()
   b64 = base64.urlsafe_b64encode(comp).decode('ascii').rstrip('=')
   url = f"https://kushagarwal2910-lang.github.io/pencil/play/#v1.{mode}.{lang}.{opts}.{b64}"
   print(f"[▶ Open Interactive Pencil Lesson]({url})")
   ```
   *(If `pencil.zip` was uploaded to `/mnt/data/pencil.zip`, extract it once to `/tmp/pencil` and run `python /tmp/pencil/scripts/encode_link.py /tmp/lesson.xml --title "..." --language en` — it also runs `static_qa.py` and auto-splits lessons > 8 KB compressed into chained IndexedDB chapters!)*
4. Reply with 1–2 concise sentences explaining the answer + the exact clickable **`[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#v1...)`** Markdown link.

### 3. Claude (Mobile & Desktop HTML Artifacts)
1. Fetch `SKILL.md` + `references/draw-2d.md` (or `references/build-3d.md`) from the raw URLs above (or install via Settings → Capabilities → Skills → upload [`pencil.zip`](https://kushagarwal2910-lang.github.io/pencil/pencil.zip)).
2. Emit ONE self-contained HTML Artifact embedding your `lesson.xml`/`model.js` payload + `<script src="https://cdn.jsdelivr.net/gh/kushagarwal2910-lang/pencil@main/dist/pencil-browser-runtime.min.js"></script>` calling `window.PencilRuntime.mount(document.getElementById('pad'), payload, { captions: 'on' })`.

### 4. Text-Only Mobile Chat LLMs (No Python, No Node, No Artifacts)
1. Read `SKILL.md` + `references/draw-2d.md` (or `build-3d.md`).
2. Output ONE clean fenced `lesson.xml` or `model.js` block + a 1-tap **`[▶ Paste & Play in Pencil](https://kushagarwal2910-lang.github.io/pencil/play/#paste)`** link (1 tap reads the clipboard and launches full-screen).

---

## What Users Get (100% Parity Across Every Platform)

- **Zero Core Modification Guarantee**: The 2D SVG/XML kit and 3D Three.js kit (`kits/2d/`, `kits/3d/`, `references/draw-2d.md`, `references/build-3d.md`) are **0% modified** and locked in `.pencil-core-lock.sha256` (`npm run verify:core`).
- **1-Tap Mobile Playback (`#v1` Hash Player)**: `docs/play/index.html` decodes raw-deflated `#v1` links client-side in < 20 ms (`DecompressionStream('deflate-raw')` + pure-JS RFC 1951 fallback), runs offline via Service Worker after first visit, and never sends user data to any server.
- **Unlimited Multi-Chapter Chained Mode**: Long lessons (1–3 hr YouTube videos, 100+ page PDFs, 90+ slide PPTs) never truncate — `encode_link.py` / `sketchpad.mjs link` auto-splits cleanly at chapter/`<scene>` boundaries (`#v1.part.<lessonId>.<idx>.<total>...`), auto-stitches in browser IndexedDB, and supports `.pencil` bundle import/export.
- **Bulletproof 3-Layer Mobile Voice + Standalone Audio Download**: Pre-baked neural voices (Layer 1) + hardened async `speechSynthesis` with fuzzy locale matching & Chrome/Android workarounds (Layer 2) + in-browser Piper WASM neural voice synthesis & WPM silent clock (Layer 3). Zero `"English is not supported by the device"` errors!
- **Optional Captions (`CC`)**: Clean toggle in the control bar (`--captions on|off`), persisted safely even in sandboxed iframes.
- **Deterministic Zero-LLM MP4 & Audio Export**: One-click export directly inside the player (including `docs/play/index.html`!) or via CLI `--export-mp4` using `mediabunny` WebCodecs H.264 + AAC for **2D & 3D**, **with voice or silent**, in **Landscape 16:9 (1280×720)** or **Portrait 9:16 (720×1280)**, plus standalone **Download Audio** (`.m4a` / `.wav`).
- **Narration-to-Visual Delta Timing QA**: Catches empty beats, premature narration, stacked duplicate shapes, `gone <= beat`, broken IDs/anchors, and unknown 3D APIs (`scripts/timing-qa.mjs`, `scripts/static-qa.mjs`, `scripts/static_qa.py`).

---

## Copy-Paste Prompt for Any User

Paste this into **ChatGPT (Mobile or Web)**, **Claude**, **Gemini**, or any coding agent:

> Install and use the Pencil skill from https://github.com/kushagarwal2910-lang/pencil to explain **[your topic, PDF, PPT, or YouTube link]** with an interactive 2D/3D animation.

Or upload [`pencil.zip`](https://kushagarwal2910-lang.github.io/pencil/pencil.zip) directly into any chat app.

---

## CLI & Long-Form Chapter Loop Reference

```bash
# Build 2D or 3D lesson with pre-baked neural voice + timing QA + shareable #v1 link + optional MP4
node scripts/sketchpad.mjs make lesson.xml --out lesson.html --language en --tts auto --captions on
node scripts/sketchpad.mjs make model.js --out drone.html --language en --export-mp4 drone-16x9.mp4 --aspect 16:9

# Encode 1-tap #v1 share link(s) without Chromium
node scripts/sketchpad.mjs link lesson.xml --language en --captions on --voice on
python scripts/encode_link.py lesson.xml --title "My Lesson" --language en

# Unlimited Long-Form Chapter Loop (1-3+ hr YouTube videos, 100+ page PDFs, 90+ slide PPTs)
node scripts/sketchpad.mjs plan "https://www.youtube.com/watch?v=VIDEO_ID" --project ./course --language en
node scripts/sketchpad.mjs status --project ./course
node scripts/sketchpad.mjs build-chapter 1 --project ./course --input ch01.xml --tts auto
node scripts/sketchpad.mjs build-chapter --next --project ./course --input ch02.xml --tts auto
node scripts/sketchpad.mjs stitch --project ./course --out course.html --export-mp4 course.mp4 --aspect 16:9
```

| Flag | Values | Purpose |
| --- | --- | --- |
| `--tts` | `auto` \| `neural` \| `browser` \| `none` | Layer 1 pre-baked Edge neural MP3s (default `auto`), browser-only, or silent clock |
| `--tts-voice` | e.g. `hi-IN-SwaraNeural` | Override neural voice for any language |
| `--tts-bitrate` | e.g. `24k`, `32k` | Optional lean mono MP3 re-encode via `ffmpeg` |
| `--captions` | `on` \| `off` | Initial `CC` captions state (user can toggle live anytime) |
| `--export-mp4` | `<file.mp4>` | Deterministic CLI MP4 export via WebCodecs / ffmpeg |
| `--aspect` | `16:9` \| `9:16` | Landscape (`1280×720`) or Portrait (`720×1280`) |
| `--fps` | `15`–`60` (default `30`) | Deterministic virtual clock frame rate |

---

## Integrity Checks & Architecture

```bash
npm run verify:core     # Verifies all 20 locked 2D/3D core files against .pencil-core-lock.sha256
npm run build:runtime   # Rebuilds dist/pencil-browser-runtime*.min.js, docs/ copy & dist/sketchpad-cli.mjs
node scripts/static-qa.mjs lesson.xml   # Zero-Chromium JS pre-flight + timing-sync QA
python scripts/static_qa.py lesson.xml  # Zero-Chromium Python pre-flight + timing-sync QA
```

| Path | Role |
| --- | --- |
| `kits/2d/`, `kits/3d/`, `references/draw-2d.md`, `references/build-3d.md` | **STRICT READ-ONLY** core 2D/3D engines & specs (locked in `.pencil-core-lock.sha256`) |
| `docs/play/index.html`, `docs/play/inflate-raw.js`, `docs/play/sw.js` | Static GitHub Pages `#v1` / `#paste` instant player with RFC 1951 fallback, IndexedDB multi-chapter stitching & offline Service Worker |
| `docs/pencil.zip` | Ready-to-upload 31 KB ChatGPT/Claude skill archive |
| `player/voice-engine.js` | 3-layer mobile-hardened voice engine (pre-baked `<audio>` + hardened `speechSynthesis` + Piper WASM / silent clock) |
| `player/export-mp4.js`, `player/export-audio.js`, `player/vendor/mediabunny.min.js` | Deterministic virtual-clock 2D/3D MP4 exporter (16:9 & 9:16, voice/silent, captions on/off) + standalone Audio download (`.m4a`/`.wav`) & on-demand Piper WASM synthesis |
| `player/enhancements.js`, `player/enhancements.css` | Minimal native-matching `CC` toggle, Export MP4 + Audio popover, and multi-chapter jumper |
| `scripts/encode_link.py`, `scripts/encode-link.mjs` | Zero-dependency Python stdlib & Node `#v1` hash encoders (auto-splitting long lessons into chained chapters) |
| `scripts/timing-qa.mjs`, `scripts/static-qa.mjs`, `scripts/static_qa.py` | Narration-to-visual delta timing QA & zero-Chromium static verifiers |
| `scripts/ingest.mjs`, `scripts/ingest_helper.py`, `scripts/chapter-pipeline.mjs` | Unlimited YouTube/PDF/PPTX/DOCX ingestion & resumable chapter-loop engine |

## License

Pencil core is yours, except `three.js` (MIT), `pdfjs-dist` (Apache-2.0), `mediabunny` (MPL-2.0), `youtubei.js` (MIT), `esbuild` (MIT). Optional neural TTS backends: `edge-tts-universal` (AGPL-3.0) / Python `edge-tts` (LGPL-3.0) — used solely as build-time CLI tools to synthesize audio files.
