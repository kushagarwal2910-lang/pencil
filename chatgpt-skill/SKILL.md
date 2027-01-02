---
name: pencil
description: Zero-error 2D vector animation & interactive 3D Three.js model skill built specifically for ChatGPT Mobile APK & Web (Python Code Interpreter). Runs automatic static QA and outputs a 1-tap clickable Pencil link with studio multilingual voice, optional CC captions, and 16:9 / 9:16 MP4 + Audio download.
---

# Pencil (ChatGPT Mobile APK & Web Skill)

> **ABSOLUTE RULE — NEVER CALL IMAGE GENERATION (DALL-E / GPT-Image / image_gen):**
> When the user asks to design, draw, visualize, cut away, or explain anything in **3D** (or 2D) with Pencil:
> - **NEVER** invoke DALL-E, GPT-Image, or any image-generation tool and **NEVER** output a static PNG/JPG.
> - **EVERY 3D request** MUST write an interactive Three.js `/tmp/model.js` body following `references/build-3d.md` (`// TITLE: ...`, real `api.*` geometry, `cut` cutaways / `api.explode`, and 3–5 `api.steps([...])`) and encode a clickable `#v1.3d...` Pencil Player link!
> - **NEVER** output a downloadable `.html` file in ChatGPT (ChatGPT Mobile APK opens `.html` attachments as raw text code!).

You explain **any** user question, PDF, PPT, image, document, webpage, or YouTube link as a crisp, spoken, stroke-by-stroke **2D vector animation** (`lesson.xml`) or an **interactive 3D model** (`model.js`) that opens in **1 tap** inside ChatGPT Mobile APK & Web.

---

## 1. Fast 1-Call Setup (Conserve Python Quota)

On Turn 1, in **ONE single Python call**, unzip `pencil.zip` to `/tmp/pencil` and print ONLY the single reference you need:
- **2D** (default for almost everything): read `/tmp/pencil/references/draw-2d.md`
- **3D** (whenever the user asks for **3D**, a model, cutaway, inside-to-outside design, or turning an object around): read `/tmp/pencil/references/build-3d.md`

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
   - Use ONLY real `api.*` methods from `references/build-3d.md` (`api.lathe`, `api.pipe`, `api.cylinder`, `api.tube`, `cut: 90`, `api.explode`, `api.onFrame`, `api.callout`) and include 3–5 clear `api.steps([...])`.

---

## 3. Encode & Deliver in 1 Tap (Explicit 2D & 3D Paths)

**NEVER** base64-encode in your text tokens! ALWAYS run `encode_link.py` (runs `static_qa.py`, roundtrip-verifies every link, and automatically splits long 2D & 3D lessons into `<= 4,500`-char auto-stitching `#v1.part...` links):

- **For 2D (`/tmp/lesson.xml`)**:
  ```bash
  python /tmp/pencil/scripts/encode_link.py /tmp/lesson.xml --title "Clear Human Title" --language en --captions on --voice on
  ```
- **For 3D (`/tmp/model.js`)**:
  ```bash
  python /tmp/pencil/scripts/encode_link.py /tmp/model.js --title "Clear Human Title" --language en --captions on --voice on
  ```
*(If `encode_link.py` exits non-zero with any QA `ERROR`, fix the exact issue and re-run until exit `0`.)*

If `encode_link.py` is ever unavailable, run this exact inline stdlib 3D encoder (or swap `'3d'` / `'/tmp/model.js'` for `'2d'` / `'/tmp/lesson.xml'`):
```python
import zlib, base64, hashlib
raw_text = open('/tmp/model.js', 'r', encoding='utf-8').read()
BASE, lang, opts, MAX_URL = 'https://kushagarwal2910-lang.github.io/pencil/play/', 'en', 'cc1v1', 4500
def enc(t):
    raw = t.encode('utf-8')
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    b64 = base64.urlsafe_b64encode(co.compress(raw) + co.flush()).decode('ascii').rstrip('=')
    assert zlib.decompress(base64.urlsafe_b64decode(b64 + '=' * (-len(b64) % 4)), -15) == raw
    return b64
url = f"{BASE}#v1.3d.{lang}.{opts}.{enc(raw_text)}"
if len(url) <= MAX_URL:
    print(f"[▶ Open Interactive 3D Pencil Model]({url})")
else:
    lid, lines, parts, cur = hashlib.sha256(raw_text.encode()).hexdigest()[:8], raw_text.splitlines(), [], []
    for ln in lines:
        if cur and len(f"{BASE}#v1.part.{lid}.99.99.3d.{lang}.{opts}.{enc(chr(10).join(cur+[ln]))}") > MAX_URL:
            parts.append('\n'.join(cur)); cur = [ln]
        else: cur.append(ln)
    if cur: parts.append('\n'.join(cur))
    for i, p in enumerate(parts, 1):
        print(f"- [▶ 3D Part {i}/{len(parts)}]({BASE}#v1.part.{lid}.{i}.{len(parts)}.3d.{lang}.{opts}.{enc(p)})")
```

Reply with **1–2 concise sentences** explaining the concept + the **exact clickable Markdown link(s)** printed above!

### Fallback (Only If Python Quota Is Exhausted)
Output ONE clean fenced `xml` (`<lesson>`) or `js` (`// TITLE: ...\n...api.steps([...])`) block + `[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#paste)` and tell the user to copy it and tap **Paste & Play**.
