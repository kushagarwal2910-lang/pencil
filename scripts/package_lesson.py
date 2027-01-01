#!/usr/bin/env python3
"""
Zero-Node Tier 2 Python Packager for Pencil (ideal for ChatGPT Python sandbox).
Reads lesson.xml or model.js, runs static_qa.py, and emits a single self-contained
lesson.html that compiles and renders natively inside any desktop/mobile browser.
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from static_qa import verify_lesson

CDN_RUNTIME = "https://cdn.jsdelivr.net/gh/kushagarwal2910-lang/pencil@main/dist/pencil-browser-runtime.min.js"


def package_html(payload: str, kind: str, title: str, language: str, runtime_js: str | None, captions: str = "on") -> str:
    safe_payload = json.dumps({"kind": kind, "title": title, "language": language, "source": payload}).replace("</", "<\\/")
    safe_title = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    opts = json.dumps({"captions": captions})
    if runtime_js:
        safe_rt = runtime_js.replace("</script", "<\\/script")
        rt_tag = f"<script>{safe_rt}</script>"
    else:
        rt_tag = f'<script src="{CDN_RUNTIME}"></script>'
    return f"""<!doctype html>
<html lang="{language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{safe_title}</title>
<style>html,body{{margin:0;height:100%;background:#fbf8ef}}#pad{{height:100vh;height:100dvh}}</style></head>
<body><main id="pad"></main>{rt_tag}<script>
(function(){{
  const payload = {safe_payload};
  const opts = {opts};
  if (window.PencilRuntime) {{
    window.PencilRuntime.mount(document.getElementById('pad'), payload, opts);
  }} else {{
    document.getElementById('pad').innerHTML = '<p style="font:16px system-ui;padding:24px;color:#23262f">Could not load Pencil browser runtime. Check internet connection or inline pencil-browser-runtime-full.min.js.</p>';
  }}
}})();
</script></body></html>"""


def main():
    p = argparse.ArgumentParser(description="Package lesson.xml or model.js into standalone Tier 2 HTML.")
    p.add_argument("input", help="Path to lesson.xml or model.js")
    p.add_argument("--out", default="lesson.html", help="Output HTML file path")
    p.add_argument("--title", default="", help="Override lesson title")
    p.add_argument("--language", default="en", help="Language tag (en, hi, es, ar, ...)")
    p.add_argument("--captions", choices=["on", "off"], default="on")
    p.add_argument("--cdn", action="store_true", help="Reference jsDelivr CDN runtime instead of inlining local bundle")
    args = p.parse_args()

    src_path = Path(args.input)
    text = src_path.read_text(encoding="utf-8")
    qa = verify_lesson(text, src_path.name)
    print(f"Static QA ({qa['kind']}): {'PASS' if qa['pass'] else 'FAIL'} - {len(qa['errors'])} error(s), {len(qa['warnings'])} warning(s)")
    for e in qa["errors"]:
        print(f"  ERROR [{e['code']}] {e['message']}")
    for w in qa["warnings"]:
        print(f"  WARN  [{w['code']}] {w['message']}")

    title = args.title
    if not title and qa["kind"] == "2d":
        import re
        m = re.search(r'<lesson[^>]*title="([^"]*)"', text)
        if m:
            title = m.group(1)
    title = title or src_path.stem

    runtime_js = None
    if not args.cdn:
        root = Path(__file__).resolve().parent.parent
        for cand in [root / "dist/pencil-browser-runtime-full.min.js", root / "dist/pencil-browser-runtime.min.js"]:
            if cand.exists():
                runtime_js = cand.read_text(encoding="utf-8")
                break

    html = package_html(text, qa["kind"], title, args.language, runtime_js, args.captions)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    mode = "offline-inlined" if runtime_js else "cdn-linked"
    print(f"PACKAGED ({mode}): {out_path} ({len(html) / 1024:.1f} KB)")
    if not qa["pass"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
