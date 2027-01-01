#!/usr/bin/env python3
"""
Zero-Node Tier 2 Python Packager for Pencil (ideal for ChatGPT Python sandbox).
Reads one or more lesson.xml / model.js files (e.g. lesson.xml + doubt.xml or
ch1.xml ch2.xml ch3.xml), runs static_qa.py (with cross-file <part> sharing and
automatic 3D function build(api) unwrapping), and emits a single self-contained
lesson.html that compiles and renders natively inside any desktop/mobile browser
or ChatGPT inline HTML preview pane.
"""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from static_qa import extract_defined_parts, unwrap_model_3d, verify_lesson

CDN_RUNTIME = "https://cdn.jsdelivr.net/gh/kushagarwal2910-lang/pencil@main/dist/pencil-browser-runtime-full.min.js"


def package_html(payload_obj, title: str, language: str, runtime_js: str | None, captions: str = "on") -> str:
    safe_payload = json.dumps(payload_obj).replace("</", "<\\/")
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
    p = argparse.ArgumentParser(description="Package one or more lesson.xml / model.js files into standalone Tier 2 HTML.")
    p.add_argument("inputs", nargs="+", help="Path(s) to lesson.xml and/or model.js")
    p.add_argument("--out", default="lesson.html", help="Output HTML file path")
    p.add_argument("--title", default="", help="Override lesson title")
    p.add_argument("--language", default="en", help="Language tag (en, hi, es, ar, ...)")
    p.add_argument("--captions", choices=["on", "off"], default="on")
    p.add_argument("--cdn", action="store_true", help="Reference jsDelivr CDN runtime instead of inlining local bundle")
    p.add_argument("--skip-qa", action="store_true", help="Package even if static QA reports errors")
    args = p.parse_args()

    items = []
    any_failed = False
    first_title = ""
    accumulated_parts = set()

    for raw_path in args.inputs:
        src_path = Path(raw_path)
        text = src_path.read_text(encoding="utf-8")
        qa = verify_lesson(text, src_path.name, extra_parts=accumulated_parts)
        print(f"Static QA ({src_path.name}, {qa['kind']}): {'PASS' if qa['pass'] else 'FAIL'} - {len(qa['errors'])} error(s), {len(qa['warnings'])} warning(s)")
        for e in qa["errors"]:
            sc = f"[scene {e['scene']}] " if "scene" in e else ""
            print(f"  ERROR {sc}[{e['code']}] {e['message']}")
        for w in qa["warnings"]:
            sc = f"[scene {w['scene']}] " if "scene" in w else ""
            print(f"  WARN  {sc}[{w['code']}] {w['message']}")
        if not qa["pass"]:
            any_failed = True

        source = text
        item_title = ""
        if qa["kind"] == "2d":
            accumulated_parts |= extract_defined_parts(text)
            m = re.search(r'<lesson[^>]*title="([^"]*)"', text)
            if m:
                item_title = m.group(1)
        else:
            source, _ = unwrap_model_3d(text)

        item_title = item_title or src_path.stem.replace("-", " ").replace("_", " ").strip().title()
        if not first_title:
            first_title = item_title

        items.append({"kind": qa["kind"], "title": item_title, "language": args.language, "source": source})

    # Apply explicit --title to single-item payload so the player header matches the requested title.
    if args.title and len(items) == 1:
        items[0]["title"] = args.title

    title = args.title or first_title or "Lesson"
    payload_obj = items[0] if len(items) == 1 else items

    runtime_js = None
    if not args.cdn:
        root = Path(__file__).resolve().parent.parent
        for cand in [root / "dist/pencil-browser-runtime-full.min.js", root / "dist/pencil-browser-runtime.min.js"]:
            if cand.exists():
                runtime_js = cand.read_text(encoding="utf-8")
                break

    html = package_html(payload_obj, title, args.language, runtime_js, args.captions)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    mode = "offline-inlined" if runtime_js else "cdn-linked"
    print(f"PACKAGED ({mode}, {len(items)} file(s)): {out_path} ({len(html) / 1024:.1f} KB)")
    if str(out_path).startswith("/mnt/data/"):
        print(f"DELIVER: [{out_path.name}](sandbox:{out_path})")
    if any_failed and not args.skip_qa:
        sys.exit(1)


if __name__ == "__main__":
    main()
