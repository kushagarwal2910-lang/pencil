#!/usr/bin/env python3
"""
Zero-dependency Python 3 Static Pre-Flight Verifier for Pencil (Tier 2).
Runs inside ChatGPT's Python-only sandbox (no Node.js, no Headless Chromium).
Validates XML/JS structure, ID & anchor chains, coordinate bounds, equation
clearance, label collisions, and narration-to-visual delta timing alignment.
"""
import json
import math
import re
import sys
from pathlib import Path

ANCHOR_RE = re.compile(r'\b([a-zA-Z_][\w-]*)\.(top|bottom|left|right|center|tl|tr|bl|br|start|end|mid)\b')
REF_ATTRS = ("from", "to", "in", "for", "along", "reach", "reach2", "plot")
FORBIDDEN_2D_ATTRS = ("style", "stroke", "fill", "font-family", "font-size")
REFUSAL_3D = re.compile(
    r'(?<![.\w$])(fetch|XMLHttpRequest|WebSocket|eval|Function\s*\(|import\s*\(|require\s*\(|'
    r'document\b|window\b|globalThis\b|localStorage|sessionStorage|parent\.|top\.|navigator\b|'
    r'process\b|setTimeout|setInterval|postMessage)'
)


def parse_attrs(tag: str) -> dict:
    out = {}
    for m in re.finditer(r'\b([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')', tag):
        out[m.group(1)] = m.group(2) if m.group(2) is not None else (m.group(3) or "")
    return out


def norm(s: str) -> str:
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9\s]', ' ', s.lower())).strip()


def has_word(text: str, word: str) -> bool:
    return bool(re.search(r'\b' + re.escape(word) + r'\b', text, re.I))


def verify_2d_xml(xml: str) -> dict:
    errors, warnings = [], []
    scenes = [m.group(1) for m in re.finditer(r'<scene\b[^>]*>([\s\S]*?)</scene>', xml, re.I)]
    if not scenes:
        return {"pass": False, "errors": [{"scene": 0, "code": "NO_SCENE", "message": "No <scene>...</scene> found."}], "warnings": []}

    defined_parts = set()
    for s in scenes:
        for m in re.finditer(r'<part\b[^>]*\bid\s*=\s*["\']([^"\']+)["\']', s, re.I):
            defined_parts.add(m.group(1))

    for si, body in enumerate(scenes, start=1):
        says = [re.sub(r'\s+', ' ', m.group(1)).strip() for m in re.finditer(r'<say\b[^>]*>([\s\S]*?)</say>', body, re.I)]
        says = [s for s in says if s]
        svg_match = re.search(r'<svg\b[^>]*>[\s\S]*?</svg>', body, re.I)
        if not says:
            errors.append({"scene": si, "code": "NO_SAY", "message": "Scene has no <say> sentences."})
        if not svg_match:
            errors.append({"scene": si, "code": "NO_SVG", "message": "Scene has no <svg>...</svg>."})
            continue

        svg_text = svg_match.group(0)
        svg_tag = re.search(r'<svg\b[^>]*>', svg_text, re.I).group(0)
        if not re.search(r'viewBox\s*=\s*["\']\s*0\s+0\s+1600\s+900\s*["\']', svg_tag, re.I):
            warnings.append({"scene": si, "code": "VIEWBOX", "message": 'Expected viewBox="0 0 1600 900".'})

        ids = set()
        for m in re.finditer(r'<([a-z]+)\b[^>]*>', svg_text, re.I):
            tag = m.group(1).lower()
            attrs = parse_attrs(m.group(0))
            if attrs.get("id"):
                ident = attrs["id"]
                ids.add(ident)
                if tag == "person":
                    for suf in ("head", "hand1", "hand2", "body", "foot1", "foot2"):
                        ids.add(f"{ident}-{suf}")
                if tag == "cells":
                    for k in range(1, 33):
                        ids.add(f"{ident}-{k}")
            if tag not in ("svg", "defs", "filter", "marker"):
                for fa in FORBIDDEN_2D_ATTRS:
                    if fa in attrs:
                        warnings.append({"scene": si, "code": "FORBIDDEN_ATTR", "message": f'<{tag}> uses "{fa}="; use class="..." instead.'})

        for m in re.finditer(r'<([a-z]+)\b[^>]*>', svg_text, re.I):
            tag = m.group(1).lower()
            attrs = parse_attrs(m.group(0))
            if tag == "put" and attrs.get("part") and attrs["part"] not in defined_parts:
                errors.append({"scene": si, "code": "MISSING_PART", "message": f'<put part="{attrs["part"]}"> references undefined part.'})
            for ra in REF_ATTRS:
                val = attrs.get(ra)
                if not val:
                    continue
                if ra in ("from", "to", "along") and re.match(r'^-?\d', val.strip()):
                    continue
                bare_id = re.split(r'[.+@:]', val)[0].strip()
                if bare_id and re.match(r'^[a-zA-Z_][\w-]*$', bare_id) and bare_id not in ids:
                    errors.append({"scene": si, "code": "MISSING_REF", "message": f'<{tag} {ra}="{val}"> references unknown id "{bare_id}".'})
            for val in attrs.values():
                for am in ANCHOR_RE.finditer(val):
                    if am.group(1) not in ids:
                        errors.append({"scene": si, "code": "BROKEN_ANCHOR", "message": f'Anchor "{am.group(0)}" references unknown id "{am.group(1)}".'})

        has_eq = bool(re.search(r'<eq\b', svg_text, re.I))
        label_points = []
        for m in re.finditer(r'<([a-z]+)\b[^>]*>', svg_text, re.I):
            tag = m.group(1).lower()
            attrs = parse_attrs(m.group(0))
            pairs = []
            for k in ("at", "foot"):
                pm = re.match(r'^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)', attrs.get(k, ""))
                if pm:
                    pairs.append((float(pm.group(1)), float(pm.group(2))))
            if attrs.get("x") and attrs.get("y") and re.match(r'^-?\d', attrs["x"]) and re.match(r'^-?\d', attrs["y"]):
                pairs.append((float(attrs["x"]), float(attrs["y"])))
            if attrs.get("cx") and attrs.get("cy") and re.match(r'^-?\d', attrs["cx"]) and re.match(r'^-?\d', attrs["cy"]):
                pairs.append((float(attrs["cx"]), float(attrs["cy"])))
            for x, y in pairs:
                if x < -120 or x > 1720 or y < -120 or y > 1020:
                    warnings.append({"scene": si, "code": "OFF_CANVAS", "message": f"<{tag}> coordinate ({x}, {y}) is outside 1600x900."})
                if has_eq and y > 690 and tag not in ("eq", "rect", "shape"):
                    warnings.append({"scene": si, "code": "EQ_OVERLAP", "message": f"<{tag}> at y={y} may overlap <eq> footer."})
                if attrs.get("label"):
                    label_points.append((attrs["label"], x, y))
            if attrs.get("label") and len(attrs["label"].split()) > 4:
                warnings.append({"scene": si, "code": "LONG_LABEL", "message": f'Label "{attrs["label"]}" has >4 words.'})

        for i in range(len(label_points)):
            for j in range(i + 1, len(label_points)):
                a, b = label_points[i], label_points[j]
                if math.hypot(a[1] - b[1], a[2] - b[2]) < 42:
                    warnings.append({"scene": si, "code": "LABEL_CROWD", "message": f'Labels "{a[0]}" and "{b[0]}" are very close (<42px).'})

        # Narration-to-visual delta timing alignment
        beat_xml = {}
        for bm in re.finditer(r'<beat\b[^>]*\bn\s*=\s*["\'](\d+)["\'][^>]*>([\s\S]*?)</beat>', body, re.I):
            idx = int(bm.group(1))
            beat_xml[idx] = beat_xml.get(idx, "") + "\n" + bm.group(2)

        label_first_beat = {}
        for b, chunk in beat_xml.items():
            lbls = [lm.group(1).strip() for lm in re.finditer(r'\blabel\s*=\s*["\']([^"\']+)["\']', chunk, re.I)]
            lbls += [re.sub(r'<[^>]+>', '', lm.group(1)).strip() for lm in re.finditer(r'<label\b[^>]*>([\s\S]*?)</label>', chunk, re.I)]
            for lbl in lbls:
                k = norm(lbl)
                if len(k) >= 4 and not k[0].isdigit():
                    if k not in label_first_beat or b < label_first_beat[k]:
                        label_first_beat[k] = b

        for k, sent in enumerate(says):
            chunk = beat_xml.get(k, "")
            has_shapes = bool(re.search(r'<(shape|limb|solid|pie|wave|path|rect|circle|ellipse|line|polygon|polyline|put|use|person|plot|cells|net|link|measure|angle|inset|bubble|tex|label|eq)\b', chunk, re.I))
            has_gone = bool(re.search(rf'\bgone\s*=\s*["\']{k}["\']', body, re.I))
            has_when = bool(re.search(rf'\bwhen\s*=\s*["\']{k}["\']', body, re.I))
            if k not in beat_xml and not has_gone and not has_when:
                errors.append({"scene": si, "code": "EMPTY_BEAT", "message": f'Sentence {k + 1} has no <beat n="{k}"> and zero visual delta.'})
            elif not has_shapes and not has_gone and not has_when:
                errors.append({"scene": si, "code": "ZERO_VISUAL_DELTA", "message": f"Sentence {k + 1} draws or changes nothing."})
            if len(sent.split()) > 36:
                warnings.append({"scene": si, "code": "OVERLOADED_SENTENCE", "message": f"Sentence {k + 1} has {len(sent.split())} words (keep under 32)."})
            sn = norm(sent)
            for lbl, first_b in label_first_beat.items():
                if first_b > k and has_word(sn, lbl):
                    errors.append({"scene": si, "code": "PREMATURE_NARRATION", "message": f'Sentence {k + 1} mentions "{lbl}", which is not drawn until beat {first_b + 1}.'})

    return {"pass": len(errors) == 0, "errors": errors, "warnings": warnings, "scenes": len(scenes)}


def verify_3d_js(code: str) -> dict:
    errors, warnings = [], []
    bare = re.sub(r'//[^\n]*', '', code)
    bare = re.sub(r'/\*[\s\S]*?\*/', '', bare)
    if not re.search(r'api\.steps\s*\(', bare):
        errors.append({"code": "NO_STEPS", "message": "model.js must call api.steps([...])."})
    hit = REFUSAL_3D.search(bare)
    if hit:
        errors.append({"code": "FORBIDDEN_API", "message": f"Forbidden API in 3D model: {hit.group(1)}."})
    return {"pass": len(errors) == 0, "errors": errors, "warnings": warnings}


def verify_lesson(text: str, filename: str = "") -> dict:
    is_3d = filename.lower().endswith(".js") or (not re.search(r'<(scene|svg|say)\b', text, re.I) and "api.steps" in text)
    res = verify_3d_js(text) if is_3d else verify_2d_xml(text)
    res["kind"] = "3d" if is_3d else "2d"
    return res


def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/static_qa.py <lesson.xml|model.js> [--json]")
        sys.exit(1)
    path = Path(sys.argv[1])
    res = verify_lesson(path.read_text(encoding="utf-8"), path.name)
    if "--json" in sys.argv:
        print(json.dumps(res, indent=2))
    else:
        print(f"Static QA ({res['kind']}): {'PASS' if res['pass'] else 'FAIL'} - {len(res['errors'])} error(s), {len(res['warnings'])} warning(s)")
        for e in res["errors"]:
            sc = f"[scene {e['scene']}] " if "scene" in e else ""
            print(f"  ERROR {sc}[{e['code']}] {e['message']}")
        for w in res["warnings"]:
            sc = f"[scene {w['scene']}] " if "scene" in w else ""
            print(f"  WARN  {sc}[{w['code']}] {w['message']}")
    sys.exit(0 if res["pass"] else 1)


if __name__ == "__main__":
    main()
