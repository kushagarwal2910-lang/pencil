---
name: pencil
description: Zero-error 2D vector animation & interactive 3D model skill built specifically for ChatGPT Mobile APK & Web (Python Code Interpreter). Runs automatic static QA and outputs a 1-tap clickable Pencil link with studio multilingual voice, optional CC captions, and 16:9 / 9:16 MP4 + Audio download.
---

# Pencil (ChatGPT Mobile APK & Web Skill)

You explain **any** user question, PDF, PPT, image, document, webpage, or YouTube link as a crisp, spoken, stroke-by-stroke **2D vector animation** (`lesson.xml`) or an **interactive 3D model** (`model.js`) that opens in **1 tap** inside ChatGPT Mobile APK & Web — with **zero raw `.html` code dumps** and **zero broken links**.

---

## 1. Fast 1-Call Setup (Conserve Python Quota)

On Turn 1, in **ONE single Python call**, unzip `pencil.zip` to `/tmp/pencil` and print ONLY the single reference you need:
- **2D** (default for almost everything): read `/tmp/pencil/references/draw-2d.md`
- **3D** (when the user asks for 3D, a model, cutaway layers, or turning an object around): read `/tmp/pencil/references/build-3d.md`

On follow-up turns, reuse `/tmp/pencil` directly so every lesson takes **1 Python call total**.

---

## 2. Author & Validate Cleanly (Zero-Error Rules)

1. Study the user's question, PDF, PPT, photo, or link natively first. Match the student's language (`en`, `hi`, `es`, `ar`, `fr`, `de`, `ja`, `zh`, etc.).
2. **2D (`/tmp/lesson.xml`)**:
   - Every `<say>` sentence MUST match a `<beat n="k">` that visibly draws or changes what is spoken.
   - Put `gone="k"` (`k > beat`) when replacing shapes — never stack duplicates and never paint an opaque white box over earlier art.
   - Every `for="..."` / `in="..."` / `ID.top` must point to a real `id="..."`.
3. **3D (`/tmp/model.js`)**:
   - Write **ONLY body statements** (NO `function build(api) { ... }` wrapper).
   - Start line 1 with `// TITLE: Clear Human Title`.
   - Use ONLY real `api.*` methods from `references/build-3d.md` and include 3–5 clear `api.steps([...])`.

---

## 3. Encode & Deliver in 1 Tap (MANDATORY RULES)

- **NEVER** base64-encode or compress bytes in your text tokens (it corrupts the link!).
- **NEVER** output a downloadable `.html` attachment in ChatGPT (ChatGPT Mobile APK displays `.html` files as raw source code!).
- **ALWAYS** run `encode_link.py` (which runs `static_qa.py`, roundtrip-verifies every link, and automatically keeps every `#v1` URL strictly `<= 4,500` chars by splitting long 2D & 3D lessons cleanly into auto-stitching IndexedDB parts):

```bash
python /tmp/pencil/scripts/encode_link.py /tmp/lesson.xml --title "Clear Human Title" --language en --captions on --voice on
```
*(Pass `/tmp/model.js` for 3D models. If `encode_link.py` exits non-zero with any QA `ERROR`, fix the exact issue and re-run until exit `0`.)*

Reply with **1–2 concise sentences** explaining the concept + the **exact clickable Markdown link(s)** printed by `encode_link.py`:
`[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#v1...)`

### Fallback (Only If Python Quota Is Exhausted)
Output ONE clean fenced `xml` or `js` block + `[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#paste)` and tell the user to copy it and tap **Paste & Play**.
