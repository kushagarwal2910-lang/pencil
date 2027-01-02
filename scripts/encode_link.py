#!/usr/bin/env python3
"""
Zero-dependency Python 3 stdlib #v1 URL Hash Encoder for Pencil.
Works inside ChatGPT Mobile APK / Web Python Code Interpreter (stdlib zlib + base64 only!).

Outputs clickable GitHub Pages instant-player links:
  Single-link (<= 8 KB compressed):
    https://kushagarwal2910-lang.github.io/pencil/play/#v1.<mode>.<lang>.<opts>.<deflate_raw_b64url>
  Unlimited Multi-Chapter Chained Mode (> 8 KB compressed):
    https://kushagarwal2910-lang.github.io/pencil/play/#v1.part.<lessonId>.<index>.<total>.<mode>.<lang>.<opts>.<deflate_raw_b64url>

Never truncates or simplifies long animations; automatically splits cleanly at
chapter / <scene> boundaries while carrying forward any referenced <part id="...">.
"""
import argparse
import base64
import hashlib
import json
import re
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from static_qa import extract_defined_parts, unwrap_model_3d, verify_lesson

DEFAULT_BASE_URL = "https://kushagarwal2910-lang.github.io/pencil/play/"
# Keep every single #v1 URL strictly under 4,500 chars (~3,250 compressed bytes) so mobile chat Markdown parsers never clip it.
DEFAULT_MAX_COMPRESSED_BYTES = 3250


def deflate_raw_b64url(text: str) -> tuple[str, int]:
    """Raw deflate (wbits=-15, matches DecompressionStream('deflate-raw')) + unpadded base64url with mandatory roundtrip check."""
    raw = text.encode("utf-8")
    co = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
    comp = co.compress(raw) + co.flush()
    b64 = base64.urlsafe_b64encode(comp).decode("ascii").rstrip("=")
    pad = "=" * (-len(b64) % 4)
    assert zlib.decompress(base64.urlsafe_b64decode(b64 + pad), -15) == raw, "Roundtrip deflate/base64url verification failed"
    return b64, len(comp)


def sanitize_lang(lang: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9-]", "", str(lang or "en")).lower()
    return clean or "en"


def encode_opts(captions: str = "on", voice: str = "on") -> str:
    cc = "0" if str(captions).lower() in ("off", "0", "false", "no") else "1"
    v = "0" if str(voice).lower() in ("off", "none", "0", "false", "no") else "1"
    return f"cc{cc}v{v}"


def extract_part_defs_map(xml: str) -> dict[str, str]:
    defs = {}
    for m in re.finditer(r'<(part|symbol)\b[^>]*\bid\s*=\s*["\']([^"\']+)["\'][^>]*>[\s\S]*?</\1>', xml, re.I):
        defs[m.group(2)] = m.group(0)
    return defs


def inject_borrowed_parts(scene_xml: str, part_defs: dict[str, str]) -> str:
    """Carry forward any <part> referenced by <put part="..."/> so split chapters play standalone."""
    if not part_defs or not re.search(r'<(?:put|use|net)\b', scene_xml, re.I):
        return scene_xml
    borrowed = []
    for _ in range(5):
        text = scene_xml + "\n".join(borrowed)
        added = False
        for pid, pxml in part_defs.items():
            already = re.search(rf'<(?:part|symbol)\b[^>]*\bid\s*=\s*["\']{re.escape(pid)}["\']', text, re.I)
            used = re.search(rf'(?:part|href)\s*=\s*["\']#?{re.escape(pid)}["\']|[:;"\s]{re.escape(pid)}[;"@]', text)
            if used and not already and pxml not in borrowed:
                borrowed.append(pxml)
                added = True
        if not added:
            break
    if not borrowed:
        return scene_xml
    block = "\n".join(borrowed) + "\n"
    return re.sub(r'(<svg\b[^>]*>)', lambda m: m.group(1) + "\n" + block, scene_xml, count=1, flags=re.I)


def split_2d_lesson_into_chunks(xml: str, title: str, part_defs: dict[str, str], max_bytes: int) -> list[dict]:
    """Split a long 2D lesson.xml cleanly at <scene> boundaries without dropping a single scene."""
    scenes = [m.group(0) for m in re.finditer(r'<scene\b[^>]*>[\s\S]*?</scene>', xml, re.I)]
    if len(scenes) <= 1:
        return [{"kind": "2d", "title": title, "source": xml}]

    # Collect parts defined inside this xml too so later scenes borrow them cleanly.
    all_parts = {**part_defs, **extract_part_defs_map(xml)}
    chunks = []
    cur_scenes = []
    cur_index = 1

    def wrap(scene_list, part_num):
        label = f"{title} (Part {part_num})" if len(scenes) > len(scene_list) else title
        safe_t = label.replace('"', "'")
        fixed = [inject_borrowed_parts(s, all_parts) for s in scene_list]
        return f'<lesson title="{safe_t}">\n' + "\n".join(fixed) + "\n</lesson>"

    for sc in scenes:
        candidate = cur_scenes + [sc]
        cand_xml = wrap(candidate, cur_index)
        _, comp_len = deflate_raw_b64url(cand_xml)
        if cur_scenes and comp_len > max_bytes:
            chunks.append({"kind": "2d", "title": f"{title} (Part {cur_index})", "source": wrap(cur_scenes, cur_index)})
            cur_index += 1
            cur_scenes = [sc]
        else:
            cur_scenes = candidate

    if cur_scenes:
        t = f"{title} (Part {cur_index})" if chunks else title
        chunks.append({"kind": "2d", "title": t, "source": wrap(cur_scenes, cur_index)})
    return chunks


def split_3d_model_into_chunks(src: str, title: str, max_bytes: int) -> list[dict]:
    """Split a long 3D model.js cleanly along newline/statement boundaries without dropping a single line."""
    lines = src.splitlines()
    if len(lines) <= 1:
        return [{"kind": "3d", "title": title, "source": src}]
    chunks = []
    cur = []
    idx = 1
    for ln in lines:
        cand = "\n".join(cur + [ln])
        _, comp_len = deflate_raw_b64url(cand)
        if cur and comp_len > max_bytes:
            chunks.append({"kind": "3d", "title": f"{title} (Part {idx})", "source": "\n".join(cur)})
            idx += 1
            cur = [ln]
        else:
            cur.append(ln)
    if cur:
        t = f"{title} (Part {idx})" if chunks else title
        chunks.append({"kind": "3d", "title": t, "source": "\n".join(cur)})
    return chunks


def encode_items(
    items: list[dict],
    *,
    language: str = "en",
    captions: str = "on",
    voice: str = "on",
    base_url: str = DEFAULT_BASE_URL,
    max_bytes: int = DEFAULT_MAX_COMPRESSED_BYTES,
    force_chained: bool = False,
) -> dict:
    lang = sanitize_lang(language)
    opts = encode_opts(captions, voice)
    base = base_url.rstrip("/") + "/"

    # Build a combined payload first to see if everything fits inside a single link.
    if not force_chained:
        if len(items) == 1:
            mode = items[0]["kind"]
            src = items[0]["source"]
            if mode == "3d" and items[0].get("title") and not re.search(r'^//\s*TITLE:', src, re.M):
                src = f"// TITLE: {items[0]['title']}\n" + src
            b64, comp_len = deflate_raw_b64url(src)
            url = f"{base}#v1.{mode}.{lang}.{opts}.{b64}"
            if comp_len <= max_bytes and len(url) <= 4500:
                return {
                    "chained": False,
                    "lessonId": None,
                    "mode": mode,
                    "totalBytes": comp_len,
                    "links": [{"index": 1, "total": 1, "title": items[0]["title"], "url": url, "compressedBytes": comp_len, "urlLength": len(url)}],
                }
        else:
            bundle_json = json.dumps(items, ensure_ascii=False, separators=(",", ":"))
            b64, comp_len = deflate_raw_b64url(bundle_json)
            url = f"{base}#v1.bundle.{lang}.{opts}.{b64}"
            if comp_len <= max_bytes and len(url) <= 4500:
                return {
                    "chained": False,
                    "lessonId": None,
                    "mode": "bundle",
                    "totalBytes": comp_len,
                    "links": [{"index": 1, "total": 1, "title": items[0]["title"], "url": url, "compressedBytes": comp_len, "urlLength": len(url)}],
                }

    # Unlimited Multi-Chapter Chained Mode: split cleanly at chapter/scene or 3D statement boundaries!
    part_defs: dict[str, str] = {}
    expanded: list[dict] = []
    for item in items:
        if item["kind"] == "2d":
            part_defs.update(extract_part_defs_map(item["source"]))
            src = inject_borrowed_parts(item["source"], part_defs)
            _, comp_len = deflate_raw_b64url(src)
            if comp_len <= max_bytes:
                expanded.append({**item, "source": src})
            else:
                expanded.extend(split_2d_lesson_into_chunks(src, item["title"], part_defs, max_bytes))
        else:
            src = item["source"]
            if item.get("title") and not re.search(r'^//\s*TITLE:', src, re.M):
                src = f"// TITLE: {item['title']}\n" + src
            _, comp_len = deflate_raw_b64url(src)
            if comp_len <= max_bytes:
                expanded.append({**item, "source": src})
            else:
                expanded.extend(split_3d_model_into_chunks(src, item["title"], max_bytes))

    seed = "|".join(f"{x['title']}:{len(x['source'])}" for x in expanded)
    lesson_id = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8]
    total = len(expanded)
    links = []
    total_bytes = 0
    for idx, ch in enumerate(expanded, start=1):
        mode = ch["kind"]
        b64, comp_len = deflate_raw_b64url(ch["source"])
        total_bytes += comp_len
        url = f"{base}#v1.part.{lesson_id}.{idx}.{total}.{mode}.{lang}.{opts}.{b64}"
        links.append({
            "index": idx,
            "total": total,
            "title": ch["title"],
            "mode": mode,
            "url": url,
            "compressedBytes": comp_len,
            "urlLength": len(url),
        })

    return {
        "chained": True,
        "lessonId": lesson_id,
        "mode": "part",
        "totalBytes": total_bytes,
        "links": links,
    }


def main():
    p = argparse.ArgumentParser(description="Encode Pencil lesson.xml / model.js into instant GitHub Pages #v1 play link(s).")
    p.add_argument("inputs", nargs="+", help="Path(s) to lesson.xml and/or model.js")
    p.add_argument("--title", default="", help="Override lesson title (applied to single-file input)")
    p.add_argument("--language", default="en", help="Language tag (en, hi, es, ar, ...)")
    p.add_argument("--captions", choices=["on", "off"], default="on")
    p.add_argument("--voice", choices=["on", "off"], default="on")
    p.add_argument("--base-url", default=DEFAULT_BASE_URL, help="Hosted player base URL")
    p.add_argument("--max-bytes", type=int, default=DEFAULT_MAX_COMPRESSED_BYTES, help="Max compressed bytes per link before auto-chaining")
    p.add_argument("--force-chained", action="store_true", help="Always emit chained chapter links")
    p.add_argument("--bundle-out", default="", help="Optional path to write a single portable .pencil JSON bundle")
    p.add_argument("--skip-qa", action="store_true", help="Skip failing on static QA errors")
    p.add_argument("--json", action="store_true", help="Output structured JSON")
    args = p.parse_args()

    items = []
    any_failed = False
    accumulated_parts = set()

    for raw_path in args.inputs:
        src_path = Path(raw_path)
        text = src_path.read_text(encoding="utf-8")
        qa = verify_lesson(text, src_path.name, extra_parts=accumulated_parts)
        if not args.json:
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
        items.append({"kind": qa["kind"], "title": item_title, "language": sanitize_lang(args.language), "source": source})

    if args.title and len(items) == 1:
        items[0]["title"] = args.title

    result = encode_items(
        items,
        language=args.language,
        captions=args.captions,
        voice=args.voice,
        base_url=args.base_url,
        max_bytes=args.max_bytes,
        force_chained=args.force_chained,
    )

    if args.bundle_out:
        bp = Path(args.bundle_out)
        bp.parent.mkdir(parents=True, exist_ok=True)
        bundle_doc = {
            "format": "pencil-bundle-v1",
            "lessonId": result["lessonId"],
            "language": sanitize_lang(args.language),
            "captions": args.captions,
            "voice": args.voice,
            "items": items,
        }
        bp.write_text(json.dumps(bundle_doc, ensure_ascii=False, indent=2), encoding="utf-8")
        result["bundlePath"] = str(bp)

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        if not result["chained"]:
            lk = result["links"][0]
            print(f"\nLINK ({lk['compressedBytes']} B compressed, {lk['urlLength']} chars):")
            print(f"[▶ Open Interactive Pencil Lesson]({lk['url']})")
        else:
            print(f"\nCHAINED LESSON ({len(result['links'])} chapters, lessonId={result['lessonId']}, {result['totalBytes']} B total compressed):")
            for lk in result["links"]:
                print(f"- [▶ Chapter {lk['index']}/{lk['total']}: {lk['title']}]({lk['url']})  ({lk['compressedBytes']} B)")
        if args.bundle_out:
            print(f"BUNDLE: {args.bundle_out}")

    if any_failed and not args.skip_qa:
        sys.exit(1)


if __name__ == "__main__":
    main()
