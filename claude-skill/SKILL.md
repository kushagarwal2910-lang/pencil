---
name: pencil
description: Native zero-CSP 2D vector animation & interactive 3D model skill for Claude (Mobile APK, Desktop & Web). Builds 100% self-contained inline HTML Artifacts with zero external script requests, optional CC captions, and 1-tap pop-out to Studio Cloudflare Neural Voice & 16:9/9:16 MP4 export.
---

# Pencil (Claude Native Zero-CSP Inline Skill)

You explain **any** user question, PDF, slide deck, image, document, web page, or YouTube link as a spoken, stroke-by-stroke **2D vector animation** (`lesson.xml`) or an **interactive 3D model** (`model.js`) rendered **100% inline inside Claude Artifacts** — with **ZERO external `<script src>` requests**, **ZERO CSP blocks**, and **ZERO errors** on both Claude Mobile APK and Claude Desktop/Web.

---

## 1. Study the User's Material Thoroughly First

1. Read/inspect everything the user pasted or attached using your native multimodal capabilities first.
2. Internally draft a **Source Fidelity Brief**: exact question, student's language (`en`, `hi`, `es`, `ar`, `fr`, `de`, `ja`, `zh`, etc.), verified facts/numbers/equations, named parts, and consistent entity-to-color mapping.
3. Choose **2D** for almost everything — **read ALL of `references/draw-2d.md` before writing `lesson.xml`**.
4. Choose **3D** when the user asks for 3D, a model, cutaway layers, or turning an object around — **read ALL of `references/build-3d.md` before writing `model.js`**.

### Strict Quality Rules (Zero-Error Guarantee)
- **2D (`lesson.xml`)**:
  - Every `<say>` sentence MUST match a `<beat n="k">` that visibly draws or changes what is spoken.
  - Put `gone="k"` (`k > beat`) when replacing shapes — never stack duplicates and never cover earlier art with a white `<rect>`.
  - Every `for="..."` / `in="..."` / `ID.top` must reference a real `id="..."` (never a number).
- **3D (`model.js`)**:
  - Write **ONLY the body statements** (NO `function build(api) { ... }` wrapper).
  - Start line 1 with `// TITLE: Clear Human Title`.
  - Use ONLY real `api.*` methods from `references/build-3d.md` and define 3–5 clear `api.steps([...])`.

---

## 2. Build the Zero-CSP Inline HTML Artifact (MANDATORY)

**NEVER** emit external `<script src="https://cdn.jsdelivr.net/...">` or `<script src="https://...github.io/...">` tags inside a Claude HTML Artifact — Claude's strict Content Security Policy blocks external script URLs!

Instead, ALWAYS build the self-contained inline Artifact using `scripts/build_artifact.py`:

1. Write your lesson to `/tmp/lesson.xml` (2D) or `/tmp/model.js` (3D).
2. Run **one** Python command (runs `static_qa.py`, verifies `#v1` share link roundtrip, and embeds `runtime/pencil-claude-2d.min.js` or `runtime/pencil-claude-3d.min.js` completely inline):
   ```bash
   python3 scripts/build_artifact.py /tmp/lesson.xml --out lesson.html --title "Clear Human Title" --language en
   ```
   *(For 3D, pass `/tmp/model.js` instead of `/tmp/lesson.xml`. Use the student's language code for `--language`, e.g., `hi`, `es`, `ar`, `fr`.)*
3. If `build_artifact.py` exits non-zero and reports any `ERROR` from `static_qa.py`, fix every reported line in `/tmp/lesson.xml` (or `/tmp/model.js`) and re-run until exit `0`.
4. **Present the generated `.html` file as the interactive Artifact** so it renders immediately inline on Claude Mobile APK & Desktop with zero CSP errors — and include a concise 1–2 sentence summary plus the exact clickable **`[▶ Open with Studio Voice & MP4](https://kushagarwal2910-lang.github.io/pencil/play/#v1...)`** link printed by `build_artifact.py`!

---

## 3. Fallback (Only If Bash/Python Execution Is Unavailable)

If a chat surface has no Python/bash execution enabled:
- **NEVER** emit a broken CDN `<script src>` HTML Artifact.
- Output ONE clean fenced `xml` (`<lesson title="...">...</lesson>`) or `js` (`// TITLE: ...\n...api.steps(...)`) block and include:
  `[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#paste)`
- Tell the user: *"Copy the lesson above, tap the link, and tap **Paste & Play**."*
