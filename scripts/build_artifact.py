#!/usr/bin/env python3
"""
Zero-dependency Python 3 Self-Contained HTML Artifact Builder for Claude (Mobile APK, Desktop & Web).

- Runs static_qa.py pre-flight checks (fix any ERROR before delivering!)
- Computes verified #v1 GitHub Pages Studio Voice & MP4 link (with mandatory roundtrip assert
  and automatic <= 4,500-char splitting for long 2D & 3D lessons)
- Stamps the untouched 2D or 3D inline runtime (runtime/pencil-claude-{2d|3d}.min.js) + raw lesson
  directly into a single self-contained HTML file with ZERO external <script src> requests —
  100% compliant with Claude Artifacts' strict Content-Security-Policy!
"""
import argparse
import base64
import hashlib
import html
import re
import sys
import zlib
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from static_qa import unwrap_model_3d, verify_lesson

BASE_PLAY_URL = "https://kushagarwal2910-lang.github.io/pencil/play/"
MAX_URL_LEN = 4500


def deflate_raw_b64url(text: str) -> str:
    raw = text.encode("utf-8")
    co = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
    comp = co.compress(raw) + co.flush()
    b64 = base64.urlsafe_b64encode(comp).decode("ascii").rstrip("=")
    pad = "=" * (-len(b64) % 4)
    assert zlib.decompress(base64.urlsafe_b64decode(b64 + pad), -15) == raw, "Roundtrip deflate/base64url verification failed"
    return b64


def sanitize_lang(lang: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9-]", "", str(lang or "en")).lower()
    return clean or "en"


def escape_inline_script(text: str) -> str:
    """Prevent any literal </script sequence inside inline <script> tags from terminating the tag early."""
    return re.sub(r"</(script)", r"<\/\1", text, flags=re.I)


def detect_mode(source: str, path: Path) -> str:
    if re.search(r"<(lesson|scene|svg)\b", source, re.I) or path.suffix.lower() in (".xml", ".svg"):
        return "2d"
    return "3d"


def extract_title(mode: str, source: str, fallback: str) -> str:
    if mode == "2d":
        m = re.search(r'<lesson[^>]*\btitle\s*=\s*["\']([^"\']+)["\']', source, re.I)
        if m:
            return m.group(1).strip()
    else:
        m = re.search(r"^//\s*TITLE:\s*(.+)$", source, re.M)
        if m:
            return m.group(1).strip()
    return fallback


def compute_share_links(mode: str, source: str, title: str, lang: str, captions: str = "on") -> list[str]:
    opts = ("cc0" if str(captions).lower() in ("off", "0", "false", "no") else "cc1") + "v1"
    enc_src = source
    if mode == "3d" and title and not re.search(r"^//\s*TITLE:", enc_src, re.M):
        enc_src = f"// TITLE: {title}\n{enc_src}"

    single = f"{BASE_PLAY_URL}#v1.{mode}.{lang}.{opts}.{deflate_raw_b64url(enc_src)}"
    if len(single) <= MAX_URL_LEN:
        return [single]

    lid = hashlib.sha256(enc_src.encode("utf-8")).hexdigest()[:8]
    parts: list[str] = []
    if mode == "2d":
        scenes = re.findall(r"<scene\b[^>]*>[\s\S]*?</scene>", enc_src, re.I)
        safe_t = title.replace('"', "'")
        cur: list[str] = []
        for sc in scenes:
            cand = f'<lesson title="{safe_t}">\n' + "\n".join(cur + [sc]) + "\n</lesson>"
            if cur and len(f"{BASE_PLAY_URL}#v1.part.{lid}.99.99.2d.{lang}.{opts}.{deflate_raw_b64url(cand)}") > MAX_URL_LEN:
                parts.append(f'<lesson title="{safe_t} (Part {len(parts) + 1})">\n' + "\n".join(cur) + "\n</lesson>")
                cur = [sc]
            else:
                cur.append(sc)
        if cur:
            parts.append(f'<lesson title="{safe_t} (Part {len(parts) + 1})">\n' + "\n".join(cur) + "\n</lesson>")
    else:
        lines = enc_src.splitlines()
        cur = []
        for ln in lines:
            cand = "\n".join(cur + [ln])
            if cur and len(f"{BASE_PLAY_URL}#v1.part.{lid}.99.99.3d.{lang}.{opts}.{deflate_raw_b64url(cand)}") > MAX_URL_LEN:
                parts.append("\n".join(cur))
                cur = [ln]
            else:
                cur.append(ln)
        if cur:
            parts.append("\n".join(cur))
        assert "\n".join(parts) == "\n".join(lines), "3D split reassembly mismatch"

    urls: list[str] = []
    total = len(parts)
    for i, chunk in enumerate(parts, 1):
        u = f"{BASE_PLAY_URL}#v1.part.{lid}.{i}.{total}.{mode}.{lang}.{opts}.{deflate_raw_b64url(chunk)}"
        assert len(u) <= MAX_URL_LEN, f"Split part {i}/{total} exceeded {MAX_URL_LEN} chars ({len(u)})"
        urls.append(u)
    return urls


def find_runtime_bundle(mode: str) -> Path:
    filename = f"pencil-claude-{mode}.min.js"
    candidates = [
        SCRIPT_DIR.parent / "runtime" / filename,
        SCRIPT_DIR.parent / "dist" / filename,
        Path.cwd() / "runtime" / filename,
        Path.cwd() / "dist" / filename,
    ]
    for cand in candidates:
        if cand.is_file():
            return cand
    raise FileNotFoundError(
        f"Could not locate inline runtime '{filename}'. Searched: {', '.join(str(c) for c in candidates)}"
    )


def build_artifact_html(
    *,
    mode: str,
    source: str,
    title: str,
    lang: str,
    captions: str,
    share_url: str,
    runtime_js: str,
) -> str:
    src_type = "text/pencil-xml" if mode == "2d" else "text/pencil-3d"
    cc_val = "off" if str(captions).lower() in ("off", "0", "false", "no") else "on"
    safe_title = html.escape(title or ("Lesson" if mode == "2d" else "3D Model"), quote=True)
    safe_lang = html.escape(lang, quote=True)
    safe_share = html.escape(share_url, quote=True)
    safe_payload = escape_inline_script(source)
    safe_runtime = escape_inline_script(runtime_js)

    return f"""<!doctype html>
<html lang="{safe_lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="icon" href="data:,">
<title>{safe_title} — Pencil</title>
<style>html,body{{margin:0;height:100%;background:#fbf8ef}}#pad{{height:100vh;height:100dvh}}</style>
</head>
<body>
<main id="pad"></main>
<script id="pencil-src" type="{src_type}" data-title="{safe_title}" data-lang="{safe_lang}" data-captions="{cc_val}" data-share-url="{safe_share}">
{safe_payload}
</script>
<script>{safe_runtime}</script>
<script>window.PencilClaudeRuntime.mountFromElement('#pad','#pencil-src');</script>
</body>
</html>
"""


def main() -> int:
    ap = argparse.ArgumentParser(description="Build a zero-external-request Pencil HTML Artifact for Claude.")
    ap.add_argument("input", help="Path to lesson.xml (2D) or model.js (3D)")
    ap.add_argument("--out", "-o", default="", help="Output .html file path (default: <input-stem>.html)")
    ap.add_argument("--title", default="", help="Optional lesson title override")
    ap.add_argument("--language", "--lang", default="en", help="Language code (en, hi, es, ar, fr, ...)")
    ap.add_argument("--captions", default="on", choices=["on", "off"], help="Initial captions state")
    ap.add_argument("--no-qa", action="store_true", help="Skip static QA gate (not recommended)")
    args = ap.parse_args()

    in_path = Path(args.input)
    if not in_path.is_file():
        print(f"ERROR: Input file not found: {in_path}", file=sys.stderr)
        return 1

    raw = in_path.read_text(encoding="utf-8").strip()
    mode = detect_mode(raw, in_path)
    if mode == "3d":
        raw, unwrapped = unwrap_model_3d(raw)
        if unwrapped:
            print("Note: Auto-unwrapped outer build(api) wrapper from 3D model.", file=sys.stderr)

    # Mandatory static QA gate so broken lessons are caught before presenting to the user.
    if not args.no_qa:
        qa = verify_lesson(raw)
        if not qa["pass"]:
            print(f"STATIC QA FAILED for {in_path.name} ({len(qa['errors'])} error(s)):", file=sys.stderr)
            for err in qa["errors"]:
                print(f"  ERROR [{err['code']}] scene {err.get('scene', 0)}: {err['message']}", file=sys.stderr)
            return 1
        for warn in qa.get("warnings", []):
            print(f"  WARN [{warn['code']}] scene {warn.get('scene', 0)}: {warn['message']}", file=sys.stderr)

    lang = sanitize_lang(args.language)
    fallback_title = in_path.stem.replace("-", " ").replace("_", " ").strip().title() or "Lesson"
    title = args.title.strip() or extract_title(mode, raw, fallback_title)
    if mode == "3d" and title and not re.search(r"^//\s*TITLE:", raw, re.M):
        raw = f"// TITLE: {title}\n{raw}"

    share_links = compute_share_links(mode, raw, title, lang, args.captions)
    primary_share = share_links[0] if len(share_links) == 1 else f"{BASE_PLAY_URL}#paste"

    runtime_path = find_runtime_bundle(mode)
    runtime_js = runtime_path.read_text(encoding="utf-8")

    out_path = Path(args.out) if args.out else in_path.with_suffix(".html")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    html_doc = build_artifact_html(
        mode=mode,
        source=raw,
        title=title,
        lang=lang,
        captions=args.captions,
        share_url=primary_share,
        runtime_js=runtime_js,
    )
    out_path.write_text(html_doc, encoding="utf-8")

    size_kb = out_path.stat().st_size / 1024
    print(f"Built Artifact: {out_path} ({size_kb:.1f} KB, mode={mode}, 0 external requests)")
    if len(share_links) == 1:
        print(f"[▶ Open with Studio Voice & MP4]({share_links[0]})")
    else:
        label = "Chapter" if mode == "2d" else "Part"
        print(f"Long {mode.upper()} lesson split into {len(share_links)} auto-stitching links (<= {MAX_URL_LEN} chars each):")
        for idx, u in enumerate(share_links, 1):
            print(f"- [▶ {label} {idx}/{len(share_links)}]({u})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
