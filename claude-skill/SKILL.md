---
name: pencil
description: Native zero-CSP 2D vector animation & interactive 3D Three.js model skill for Claude (Mobile APK, Desktop & Web). Builds 100% self-contained inline HTML Artifacts with zero external script requests, optional CC captions, and 1-tap pop-out to Studio Cloudflare Neural Voice & 16:9/9:16 MP4 export.
---

# Pencil (Claude Native Zero-CSP Inline Skill)

> **ABSOLUTE RULE — NEVER USE IMAGE GENERATION OR STATIC SVG MOCKUPS FOR 3D:**
> When the user asks to design, draw, visualize, cut away, or explain anything in **3D** (or 2D) with Pencil:
> - **NEVER** call any image-generation tool and **NEVER** output a static PNG/JPG or hand-coded fake SVG diagram in place of a 3D model.
> - **EVERY 3D request** MUST write an interactive Three.js `/tmp/model.js` body following `references/build-3d.md` (`// TITLE: ...`, real `api.*` geometry, `cut` cutaways / `api.explode`, and 3–5 `api.steps([...])`) and compile it via `scripts/build_artifact.py` using the inline zero-CSP `runtime/pencil-claude-3d.min.js` bundle!

You explain **any** user question, PDF, slide deck, image, document, web page, or YouTube link as a spoken, stroke-by-stroke **2D vector animation** (`lesson.xml`) or an **interactive 3D model** (`model.js`) rendered **100% inline inside Claude Artifacts** — with **ZERO external `<script src>` requests**, **ZERO CSP blocks**, and **ZERO errors** on both Claude Mobile APK and Claude Desktop/Web.

---

## 1. Study the User's Material Thoroughly First

1. Read/inspect everything the user pasted or attached using your native multimodal capabilities first.
2. Internally draft a **Source Fidelity Brief**: exact question, student's language (`en`, `hi`, `es`, `ar`, `fr`, `de`, `ja`, `zh`, etc.), verified facts/numbers/equations, named parts, and consistent entity-to-color mapping.
3. Choose:
   - **2D** for almost everything — **read ALL of `references/draw-2d.md` before writing `/tmp/lesson.xml`**.
   - **3D** whenever the user asks for **3D**, a model, cutaway layers, inside-to-outside structure, or turning an object around — **read ALL of `references/build-3d.md` before writing `/tmp/model.js`**.

### Strict Quality Rules (Zero-Error Guarantee)
- **2D (`/tmp/lesson.xml`)**:
  - Every `<say>` sentence MUST match a `<beat n="k">` that visibly draws or changes what is spoken.
  - Put `gone="k"` (`k > beat`) when replacing shapes — never stack duplicates and never cover earlier art with a white `<rect>`.
  - Every `for="..."` / `in="..."` / `ID.top` must reference a real `id="..."` (never a number).
- **3D (`/tmp/model.js`)**:
  - Write **ONLY the body statements** (NO `function build(api) { ... }` wrapper).
  - Start line 1 with `// TITLE: Clear Human Title`.
  - Use ONLY real `api.*` methods from `references/build-3d.md` (`api.lathe`, `api.pipe`, `api.cylinder`, `api.tube`, `cut: 90`, `api.explode`, `api.onFrame`, `api.callout`) and define 3–5 clear `api.steps([...])`.

---

## 2. Build the Zero-CSP Inline HTML Artifact (Explicit 2D & 3D Paths)

**NEVER** emit external `<script src="https://cdn.jsdelivr.net/...">` or `<script src="https://...github.io/...">` tags inside a Claude HTML Artifact — Claude's strict Content Security Policy blocks external script URLs!

Instead, ALWAYS build the self-contained inline Artifact using `scripts/build_artifact.py`:

- **For 2D (`/tmp/lesson.xml` → embeds `runtime/pencil-claude-2d.min.js`)**:
  ```bash
  python3 scripts/build_artifact.py /tmp/lesson.xml --out lesson.html --title "Clear Human Title" --language en
  ```
- **For 3D (`/tmp/model.js` → embeds `runtime/pencil-claude-3d.min.js` with bundled Three.js r128)**:
  ```bash
  python3 scripts/build_artifact.py /tmp/model.js --out model-3d.html --title "Clear Human Title" --language en
  ```
*(Use the student's language code for `--language`, e.g., `hi`, `es`, `ar`, `fr`. If `build_artifact.py` exits non-zero with any `static_qa.py` `ERROR`, fix every reported line and re-run until exit `0`.)*

**Present the generated `.html` file as the interactive Artifact** so it renders immediately inline on Claude Mobile APK & Desktop with zero CSP errors — and include a concise 1–2 sentence summary plus the exact clickable **`[▶ Open with Studio Voice & MP4](https://kushagarwal2910-lang.github.io/pencil/play/#v1...)`** link printed by `build_artifact.py`!

---

## 3. Fallback (Only If Bash/Python Execution Is Unavailable)

If a chat surface has no Python/bash execution enabled:
- **NEVER** call image generation and **NEVER** emit a broken CDN `<script src>` HTML Artifact.
- Output ONE clean fenced `xml` (`<lesson title="...">...</lesson>`) or `js` (`// TITLE: ...\n...api.steps([...])`) block and include:
  `[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#paste)`
- Tell the user: *"Copy the lesson above, tap the link, and tap **Paste & Play**."*
