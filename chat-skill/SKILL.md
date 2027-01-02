---
name: pencil
description: Pure zero-script visual explainer skill for Gemini Chat, Claude (Mobile & Desktop), ChatGPT (Mobile & Web), DeepSeek, Kimi, and Qwen. Turns any question, PDF, slide deck, image, web link, or YouTube video into a spoken, stroke-by-stroke 2D vector animation or an interactive 3D Three.js model with multilingual voice, optional CC captions, and 16:9 / 9:16 MP4 + Audio download.
---

# Pencil (Universal Zero-Script Chat Skill)

> **ABSOLUTE RULE — NEVER USE IMAGE GENERATION (DALL-E, GPT-Image, Imagen, etc.):**
> When the user asks to design, draw, visualize, cut away, or explain anything in **3D** (or 2D) with Pencil:
> - **NEVER** call image-generation tools (DALL-E, GPT-Image, Imagen, `image_gen`) and **NEVER** output a static PNG/JPG.
> - **EVERY 3D request** MUST write an interactive Three.js `model.js` body following `references/build-3d.md` (`// TITLE: ...`, real `api.*` geometry, `cut` cutaways / `api.explode`, and 3–5 `api.steps([...])`) and deliver it via Pencil's interactive 3D runtime!
> - **Never refuse because of "no script execution"**: This skill requires **ZERO executable scripts**. Always deliver a working interactive 2D or 3D lesson using the exact path for your chat app below.

---

## 1. Study the User's Material Thoroughly First

Whenever the user uploads or pastes a PDF, PPT, photo, document, webpage, or YouTube link:
1. Read/inspect everything using your native multimodal capabilities first.
2. Internally prepare an accurate **Source Fidelity Brief**: exact question, language (`en`, `hi`, `es`, `ar`, `fr`, `de`, `ja`, `zh`, etc.), true facts, verified numbers/calculations, named parts, and consistent entity-to-color mapping across scenes.
3. Choose:
   - **2D Animated Canvas (`<lesson>`)** for almost everything — read ALL of `references/draw-2d.md` first.
   - **Interactive 3D Model (`model.js`)** whenever the user asks for **3D**, a model, cutaway layers, inside-to-outside structure, or turning an object around — read ALL of `references/build-3d.md` first.

### Quality Rules Before Outputting
- **2D (`<lesson>`)**: Every `<say>` sentence must match a `<beat n="k">` that visibly draws or changes what is spoken. Put `gone="k"` (`k > beat`) when replacing shapes — never stack duplicates and never cover earlier art with an opaque white box. Every `for="..."` / `in="..."` must reference a real `id="..."` (never a number).
- **3D (`model.js`)**: Output **ONLY the body statements** (NO `function build(api) { ... }` wrapper). Start line 1 with `// TITLE: Clear Human Title`. Use ONLY real `api.*` methods from `references/build-3d.md` (`api.lathe`, `api.cylinder`, `api.pipe`, `api.tube`, `cut: 90`, `api.explode`, `api.onFrame`, `api.callout`) and include 3–5 clear `api.steps([...])`.

---

## 2. Deliver Immediately Using Your Chat App's Best Native Path

### Path A — Gemini Canvas, DeepSeek HTML Preview, Kimi HTML Preview (Zero Scripts, Instant Popup!)
Output **ONE** compact self-contained HTML artifact with a built-in **3-second CSP watchdog** (`Copy & Open in Pencil Player ↗`):

#### Path A — 2D Animated Lesson (`type="text/pencil-xml"`)
```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lesson Title</title>
<style>html,body{margin:0;height:100%;background:#fbf8ef}#pad{height:100vh;height:100dvh}</style></head>
<body>
<main id="pad"></main>
<script id="pencil-src" type="text/pencil-xml" data-lang="en" data-captions="on">
<lesson title="Lesson Title">
  <!-- your 2D scenes here -->
</lesson>
</script>
<script src="https://cdn.jsdelivr.net/gh/kushagarwal2910-lang/pencil@main/dist/pencil-browser-runtime.min.js" onerror="var s=document.createElement('script');s.src='https://kushagarwal2910-lang.github.io/pencil/pencil-browser-runtime-full.min.js';document.head.append(s);"></script>
<script>(function(){var t0=Date.now(),U='https://kushagarwal2910-lang.github.io/pencil/play/#paste';(function go(){if(window.PencilRuntime)return window.PencilRuntime.mountFromElement('#pad','#pencil-src');if(Date.now()-t0<3000)return setTimeout(go,50);var p=document.getElementById('pad'),el=document.getElementById('pencil-src'),src=(el&&el.textContent||'').trim(),tp=(el&&el.getAttribute('type')||''),tt=(el&&el.getAttribute('data-title')||'');if(tp.indexOf('3d')>-1&&tt&&!/^\/\/\s*TITLE:/m.test(src))src='// TITLE: '+tt+'\n'+src;p.style.cssText='display:grid;place-items:center;padding:20px;min-height:100vh;font:16px/1.5 -apple-system,system-ui,sans-serif;background:#fbf8ef;color:#1d212b;box-sizing:border-box';p.innerHTML='<div style="width:min(440px,100%);background:#fff;border-radius:22px;padding:28px 24px;text-align:center;box-shadow:0 0 0 1px #e4decb,0 16px 40px #00000014"><h1 style="margin:0 0 8px;font-size:22px">Open Interactive Pencil Lesson</h1><p style="margin:0 0 18px;color:#636875;font-size:14px">This preview blocks external scripts. Open your lesson in Pencil Player with full voice &amp; MP4 export.</p><button id="p-go" type="button" style="width:100%;border:0;border-radius:14px;padding:14px 18px;font:600 15px system-ui,sans-serif;background:#2f5fc4;color:#fff;cursor:pointer">Copy &amp; Open in Pencil Player &#8599;</button><div id="p-fb" style="display:none;margin-top:14px;text-align:left"><p style="margin:0 0 6px;font-size:12px;color:#636875">Copy the lesson below, then tap Open Pencil Player:</p><textarea id="p-ta" readonly style="width:100%;height:110px;padding:10px;border-radius:10px;border:1px solid #d9d2bf;font:12px/1.4 monospace;box-sizing:border-box"></textarea><a href="'+U+'" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px;color:#2f5fc4;font-weight:600;font-size:13px">Open Pencil Player &#8599;</a></div></div>';document.getElementById('p-go').onclick=function(){var ta=document.getElementById('p-ta'),fb=document.getElementById('p-fb');function showFb(){ta.value=src;fb.style.display='block';ta.focus();ta.select();}function launch(){var w=window.open(U,'_blank','noopener');if(!w)showFb();}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(src).then(launch,function(){showFb();try{if(document.execCommand('copy'))launch();}catch(e){}});}else{showFb();try{if(document.execCommand('copy'))launch();}catch(e){}}};})();})();</script>
</body></html>
```

#### Path A — Interactive 3D Model (`type="text/pencil-3d"`)
```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rocket Thruster 3D</title>
<style>html,body{margin:0;height:100%;background:#fbf8ef}#pad{height:100vh;height:100dvh}</style></head>
<body>
<main id="pad"></main>
<script id="pencil-src" type="text/pencil-3d" data-title="Rocket Thruster Inside to Outside" data-lang="en" data-captions="on">
// TITLE: Rocket Thruster Inside to Outside
// your Three.js api.* body statements + api.steps([...]) here
</script>
<script src="https://cdn.jsdelivr.net/gh/kushagarwal2910-lang/pencil@main/dist/pencil-browser-runtime.min.js" onerror="var s=document.createElement('script');s.src='https://kushagarwal2910-lang.github.io/pencil/pencil-browser-runtime-full.min.js';document.head.append(s);"></script>
<script>(function(){var t0=Date.now(),U='https://kushagarwal2910-lang.github.io/pencil/play/#paste';(function go(){if(window.PencilRuntime)return window.PencilRuntime.mountFromElement('#pad','#pencil-src');if(Date.now()-t0<3000)return setTimeout(go,50);var p=document.getElementById('pad'),el=document.getElementById('pencil-src'),src=(el&&el.textContent||'').trim(),tp=(el&&el.getAttribute('type')||''),tt=(el&&el.getAttribute('data-title')||'');if(tp.indexOf('3d')>-1&&tt&&!/^\/\/\s*TITLE:/m.test(src))src='// TITLE: '+tt+'\n'+src;p.style.cssText='display:grid;place-items:center;padding:20px;min-height:100vh;font:16px/1.5 -apple-system,system-ui,sans-serif;background:#fbf8ef;color:#1d212b;box-sizing:border-box';p.innerHTML='<div style="width:min(440px,100%);background:#fff;border-radius:22px;padding:28px 24px;text-align:center;box-shadow:0 0 0 1px #e4decb,0 16px 40px #00000014"><h1 style="margin:0 0 8px;font-size:22px">Open Interactive Pencil Lesson</h1><p style="margin:0 0 18px;color:#636875;font-size:14px">This preview blocks external scripts. Open your lesson in Pencil Player with full voice &amp; MP4 export.</p><button id="p-go" type="button" style="width:100%;border:0;border-radius:14px;padding:14px 18px;font:600 15px system-ui,sans-serif;background:#2f5fc4;color:#fff;cursor:pointer">Copy &amp; Open in Pencil Player &#8599;</button><div id="p-fb" style="display:none;margin-top:14px;text-align:left"><p style="margin:0 0 6px;font-size:12px;color:#636875">Copy the lesson below, then tap Open Pencil Player:</p><textarea id="p-ta" readonly style="width:100%;height:110px;padding:10px;border-radius:10px;border:1px solid #d9d2bf;font:12px/1.4 monospace;box-sizing:border-box"></textarea><a href="'+U+'" target="_blank" rel="noopener" style="display:inline-block;margin-top:8px;color:#2f5fc4;font-weight:600;font-size:13px">Open Pencil Player &#8599;</a></div></div>';document.getElementById('p-go').onclick=function(){var ta=document.getElementById('p-ta'),fb=document.getElementById('p-fb');function showFb(){ta.value=src;fb.style.display='block';ta.focus();ta.select();}function launch(){var w=window.open(U,'_blank','noopener');if(!w)showFb();}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(src).then(launch,function(){showFb();try{if(document.execCommand('copy'))launch();}catch(e){}});}else{showFb();try{if(document.execCommand('copy'))launch();}catch(e){}}};})();})();</script>
</body></html>
```

*(Note: For Claude Artifacts, prefer `pencil.skill` which embeds the zero-CSP inline runtime with zero external `<script src>` requests.)*

---

### Path B — ChatGPT Mobile APK & Web (When Python Is Available — 1-Tap `#v1` Link for BOTH 2D & 3D!)
**CRITICAL RULES FOR CHATGPT**:
- **NEVER** call DALL-E / GPT-Image / image generation when asked for 2D or 3D!
- **NEVER** base64-encode or compress bytes in your own text tokens (it corrupts the link!).
- **NEVER** output a downloadable `.html` file in ChatGPT (ChatGPT Mobile APK opens `.html` files as raw source code!).
- Keep every single `#v1` URL strictly **under 4,500 characters** (auto-splitting 2D along `<scene>` boundaries and 3D along newline/statement boundaries into auto-stitching IndexedDB `#v1.part...` links!).

#### Path B — 2D (`/tmp/lesson.xml`) OR 3D (`/tmp/model.js`) Stdlib Python Encoder
- For **2D**, write `/tmp/lesson.xml` and set `mode, src_path = '2d', '/tmp/lesson.xml'`.
- For **3D**, write `/tmp/model.js` (line 1 `// TITLE: ...`, body statements only, NO `function build(api)` wrapper!) and set `mode, src_path = '3d', '/tmp/model.js'`:

```python
import zlib, base64, hashlib, re

mode, src_path, lang, opts = '3d', '/tmp/model.js', 'en', 'cc1v1'  # For 2D: '2d', '/tmp/lesson.xml'
raw_text = open(src_path, 'r', encoding='utf-8').read()
BASE = 'https://kushagarwal2910-lang.github.io/pencil/play/'
MAX_URL = 4500

def enc(txt):
    raw = txt.encode('utf-8')
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    b64 = base64.urlsafe_b64encode(co.compress(raw) + co.flush()).decode('ascii').rstrip('=')
    pad = '=' * (-len(b64) % 4)
    assert zlib.decompress(base64.urlsafe_b64decode(b64 + pad), -15) == raw
    return b64

b64 = enc(raw_text)
url = f"{BASE}#v1.{mode}.{lang}.{opts}.{b64}"
if len(url) <= MAX_URL:
    cta = 'Open Interactive 3D Pencil Model' if mode == '3d' else 'Open Interactive Pencil Lesson'
    print(f"[▶ {cta}]({url})")
else:
    lid = hashlib.sha256(raw_text.encode('utf-8')).hexdigest()[:8]
    parts = []
    if mode == '2d':
        scenes = re.findall(r'<scene\b[^>]*>[\s\S]*?</scene>', raw_text, re.I)
        title = (re.search(r'<lesson[^>]*title="([^"]*)"', raw_text) or [None, 'Lesson'])[1]
        cur = []
        for sc in scenes:
            cand = f'<lesson title="{title}">\n' + '\n'.join(cur + [sc]) + '\n</lesson>'
            if cur and len(f"{BASE}#v1.part.{lid}.99.99.2d.{lang}.{opts}.{enc(cand)}") > MAX_URL:
                parts.append(f'<lesson title="{title} (Part {len(parts)+1})">\n' + '\n'.join(cur) + '\n</lesson>')
                cur = [sc]
            else:
                cur.append(sc)
        if cur:
            parts.append(f'<lesson title="{title} (Part {len(parts)+1})">\n' + '\n'.join(cur) + '\n</lesson>')
    else:
        lines, cur = raw_text.splitlines(), []
        for ln in lines:
            cand = '\n'.join(cur + [ln])
            if cur and len(f"{BASE}#v1.part.{lid}.99.99.3d.{lang}.{opts}.{enc(cand)}") > MAX_URL:
                parts.append('\n'.join(cur))
                cur = [ln]
            else:
                cur.append(ln)
        if cur:
            parts.append('\n'.join(cur))
        assert '\n'.join(parts) == '\n'.join(lines)
    label = 'Chapter' if mode == '2d' else '3D Part'
    for i, p in enumerate(parts, 1):
        u = f"{BASE}#v1.part.{lid}.{i}.{len(parts)}.{mode}.{lang}.{opts}.{enc(p)}"
        assert len(u) <= MAX_URL, f"Part {i} exceeded {MAX_URL} chars ({len(u)})"
        print(f"- [▶ {label} {i}/{len(parts)}]({u})")
```

Reply with 1–2 concise sentences explaining the answer + the exact clickable Markdown link(s) printed above.

---

### Path C — Text-Only / Python Rate-Limited / Offline Fallback
If your chat app has neither HTML Artifacts/Canvas nor Python available (or Python hits a rate limit):
1. Output ONE clean fenced block:
   - **2D**: ` ```xml ` containing `<lesson title="...">...</lesson>`
   - **3D**: ` ```js ` containing `// TITLE: ...\n...api.steps([...])` (body statements only!)
2. Add this 1-tap link right below it:
   `[▶ Open Interactive Pencil Lesson](https://kushagarwal2910-lang.github.io/pencil/play/#paste)`
3. Tell the user: *"Copy the lesson above, tap the link, and tap **Paste & Play**."*
