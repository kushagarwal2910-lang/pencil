#!/usr/bin/env python3
"""
Zero-dependency Python 3 Static Pre-Flight Verifier for Pencil (Tier 2).
Runs inside ChatGPT's Python-only sandbox (no Node.js, no Headless Chromium).
Validates XML/JS structure, truncation, ID & anchor chains, coordinate bounds,
bad layering, equation clearance, label collisions, 3D API calls, and
narration-to-visual delta timing alignment.
"""
import json
import math
import re
import sys
from pathlib import Path

ANCHOR_RE = re.compile(r'\b([a-zA-Z_][\w-]*)\.(top|bottom|left|right|center|tl|tr|bl|br|start|end|mid)\b')
REF_ATTRS = ("from", "to", "in", "for", "along", "reach", "reach2", "plot")
FORBIDDEN_2D_ATTRS = ("style", "stroke", "fill", "font-family", "font-size")

# Matches strings and comments in JS so prose words inside say:"..." never trigger FORBIDDEN_API.
JS_PROSE_RE = re.compile(
    r'"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'|`(?:\\.|[^`\\$])*`|//[^\n]*|/\*[\s\S]*?\*/'
)
REFUSAL_3D = re.compile(
    r'(?<![.\w$])(fetch|XMLHttpRequest|WebSocket|eval|Function\s*\(|import\s*\(|require\s*\(|'
    r'document\b|window\b|globalThis\b|localStorage|sessionStorage|parent\.|top\.|navigator\b|'
    r'process\b|setTimeout|setInterval|postMessage)'
)
VALID_3D_API = {
    "box", "sphere", "cylinder", "cone", "torus", "lathe", "dome", "pipe", "capsule",
    "prism", "wedge", "crystal", "extrude", "tube", "group", "limb", "blob", "loft",
    "surface", "gear", "coil", "molecule", "person", "repeat", "copy", "mirror",
    "spot", "put", "join", "axes", "line", "arrow", "arc", "label", "callout", "flow",
    "show", "hide", "highlight", "fade", "spotlight", "onFrame", "animate", "spin",
    "orbit", "swing", "slide", "travel", "pulse", "glide", "explode", "steps",
    "THREE", "scene", "view", "zoomTo", "lookFrom",
}


def unwrap_model_3d(raw: str) -> tuple[str, bool]:
    """Forgiving 3D pre-sanitizer: strips fences, normalizes smart quotes, unwraps build(api) / (api) => / IIFE."""
    code = (
        str(raw or "")
        .replace("\u00a0", " ")
        .strip()
    )
    code = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", code)
    fenced = re.findall(r"```(?:js|javascript|ts|3d)?\s*\r?\n([\s\S]*?)```", code, re.I)
    api_block = next((b for b in fenced if re.search(r"\bapi\.(?:steps|box|cylinder|sphere|cone|lathe|pipe|tube|group|callout)\s*\(", b)), None)
    if api_block:
        code = api_block.strip()
    else:
        code = re.sub(r"^```\w*\s*\r?\n?", "", code)
        code = re.sub(r"\r?\n?```\s*$", "", code).strip()
    code = re.sub(r"[\u201c\u201d]", '"', code)
    code = re.sub(r"(?<![A-Za-z0-9])\u2018|\u2018(?![A-Za-z0-9])", "'", code)
    code = re.sub(r"(?<![A-Za-z0-9])\u2019|\u2019(?![A-Za-z0-9])", "'", code)
    m = re.match(
        r"^((?:\s*(?://[^\n]*\n?|/\*[\s\S]*?\*/\s*))*)\s*"
        r"(?:export\s+(?:default\s+)?)?(?:\(\s*)?"
        r"(?:function(?:\s+[a-zA-Z_$][\w$]*)?\s*\(\s*api\s*\)\s*\{|"
        r"(?:(?:const|let|var)\s+[a-zA-Z_$][\w$]*\s*=\s*)?\(?\s*api\s*\)?\s*=>\s*\{)",
        code,
    )
    if not m:
        return code, False
    open_idx = m.end() - 1
    depth = 0
    i = open_idx
    n = len(code)
    in_str = None
    in_line_c = False
    in_block_c = False
    end_idx = -1
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if in_line_c:
            if ch == "\n":
                in_line_c = False
        elif in_block_c:
            if ch == "*" and nxt == "/":
                in_block_c = False
                i += 1
        elif in_str:
            if ch == "\\":
                i += 1
            elif ch == in_str:
                in_str = None
        else:
            if ch == "/" and nxt == "/":
                in_line_c = True
                i += 1
            elif ch == "/" and nxt == "*":
                in_block_c = True
                i += 1
            elif ch in ('"', "'", "`"):
                in_str = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    end_idx = i
                    break
        i += 1
    if end_idx < 0:
        return code, False
    prefix = m.group(1) or ""
    body = code[open_idx + 1:end_idx]
    suffix = re.sub(r"^\)?\s*(?:\(\s*api\s*\))?\s*;?", "", code[end_idx + 1:].lstrip()).strip()
    return (prefix + "\n" + body + ("\n" + suffix if suffix else "")).strip(), True


def parse_attrs(tag: str) -> dict:
    out = {}
    for m in re.finditer(r'\b([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')', tag):
        out[m.group(1)] = m.group(2) if m.group(2) is not None else (m.group(3) or "")
    return out


def norm(s: str) -> str:
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9\s]', ' ', s.lower())).strip()


def has_word(text: str, word: str) -> bool:
    return bool(re.search(r'\b' + re.escape(word) + r'\b', text, re.I))


def extract_defined_parts(xml: str) -> set:
    parts = set()
    for m in re.finditer(r'<(?:part|symbol)\b[^>]*\bid\s*=\s*["\']([^"\']+)["\']', xml, re.I):
        parts.add(m.group(1))
    return parts


def check_js_balance(code: str) -> str | None:
    """Verify {}, (), [] balance outside strings and comments."""
    stack = []
    pairs = {")": "(", "]": "[", "}": "{"}
    i, n = 0, len(code)
    in_str = None
    in_line_c = False
    in_block_c = False
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if in_line_c:
            if ch == "\n":
                in_line_c = False
        elif in_block_c:
            if ch == "*" and nxt == "/":
                in_block_c = False
                i += 1
        elif in_str:
            if ch == "\\":
                i += 1
            elif ch == in_str:
                in_str = None
        else:
            if ch == "/" and nxt == "/":
                in_line_c = True
                i += 1
            elif ch == "/" and nxt == "*":
                in_block_c = True
                i += 1
            elif ch in ('"', "'", "`"):
                in_str = ch
            elif ch in "([{":
                stack.append(ch)
            elif ch in ")]}":
                if not stack or stack[-1] != pairs[ch]:
                    return f"Unexpected closing '{ch}'."
                stack.pop()
        i += 1
    if in_str:
        return f"Unterminated string literal ({in_str})."
    if stack:
        return f"Unclosed '{stack[-1]}' (file may be truncated)."
    return None


def verify_2d_xml(xml: str, extra_parts: set | None = None) -> dict:
    errors, warnings = [], []

    # Catch mid-stream truncation (unclosed <scene>, <svg>, <beat>, <part>).
    for tag in ("scene", "svg", "beat", "part"):
        opens = len(re.findall(rf'<{tag}\b[^>]*?(?<!/)>', xml, re.I))
        closes = len(re.findall(rf'</{tag}\s*>', xml, re.I))
        if opens != closes:
            errors.append({
                "scene": 0,
                "code": "TRUNCATED_XML",
                "message": f"Mismatched <{tag}> tags ({opens} open vs {closes} close) — XML may be truncated.",
            })

    scenes = [m.group(1) for m in re.finditer(r'<scene\b[^>]*>([\s\S]*?)</scene>', xml, re.I)]
    if not scenes:
        errors.append({"scene": 0, "code": "NO_SCENE", "message": "No complete <scene>...</scene> found."})
        return {"pass": False, "errors": errors, "warnings": warnings, "scenes": 0}

    defined_parts = set(extra_parts or ()) | extract_defined_parts(xml)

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
                if ra in ("for", "in", "plot") and bare_id and bare_id not in ids:
                    errors.append({"scene": si, "code": "MISSING_REF", "message": f'<{tag} {ra}="{val}"> must reference an existing element id (not a number or missing id).'})
                elif bare_id and re.match(r'^[a-zA-Z_][\w-]*$', bare_id) and bare_id not in ids:
                    errors.append({"scene": si, "code": "MISSING_REF", "message": f'<{tag} {ra}="{val}"> references unknown id "{bare_id}".'})
            for val in attrs.values():
                for am in ANCHOR_RE.finditer(val):
                    if am.group(1) not in ids:
                        errors.append({"scene": si, "code": "BROKEN_ANCHOR", "message": f'Anchor "{am.group(0)}" references unknown id "{am.group(1)}".'})

        has_eq = bool(re.search(r'<eq\b', svg_text, re.I))
        label_points = []
        num_re = re.compile(r'^-?\d+(?:\.\d+)?$')
        for m in re.finditer(r'<([a-z]+)\b[^>]*>', svg_text, re.I):
            tag = m.group(1).lower()
            attrs = parse_attrs(m.group(0))
            pairs = []
            # Skip <dot> plot-space coordinates and <plot> x="0..10" y="0..50" axis ranges.
            if tag != "dot":
                for k in ("at", "foot"):
                    pm = re.match(r'^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$', attrs.get(k, "").strip())
                    if pm:
                        pairs.append((float(pm.group(1)), float(pm.group(2))))
            if tag != "plot" and num_re.match(attrs.get("x", "").strip()) and num_re.match(attrs.get("y", "").strip()):
                pairs.append((float(attrs["x"].strip()), float(attrs["y"].strip())))
            if num_re.match(attrs.get("cx", "").strip()) and num_re.match(attrs.get("cy", "").strip()):
                pairs.append((float(attrs["cx"].strip()), float(attrs["cy"].strip())))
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

        # Narration-to-visual delta timing alignment & layering checks
        beat_xml = {}
        for bm in re.finditer(r'<beat\b[^>]*\bn\s*=\s*["\'](\d+)["\'][^>]*>([\s\S]*?)</beat>', body, re.I):
            idx = int(bm.group(1))
            beat_xml[idx] = beat_xml.get(idx, "") + "\n" + bm.group(2)

        # Detect duplicate stacked shapes across beats without gone="...", gone <= beat, and giant opaque cover boxes in beat > 0.
        seen_geom = {}
        for b in sorted(beat_xml.keys()):
            chunk = beat_xml[b]
            for gm in re.finditer(r'<([a-z]+)\b[^>]*\bgone\s*=\s*["\'](\d+)["\'][^>]*>', chunk, re.I):
                gone_n = int(gm.group(2))
                if gone_n <= b:
                    errors.append({
                        "scene": si,
                        "code": "GONE_ON_BIRTH",
                        "message": f'<{gm.group(1)}> inside <beat n="{b}"> has gone="{gone_n}" (must be > {b}, otherwise it vanishes immediately).',
                    })
            for tm in re.finditer(r'<(rect|circle|ellipse|shape)\b[^>]*>', chunk, re.I):
                tag = tm.group(1).lower()
                attrs = parse_attrs(tm.group(0))
                cls = attrs.get("class", "")
                if tag == "rect" and b > 0:
                    try:
                        rw = float(attrs.get("width", "0"))
                        rh = float(attrs.get("height", "0"))
                        if rw * rh > 650000 and not (rw >= 1550 and rh >= 850) and re.search(r'\bf-white\b', cls):
                            warnings.append({
                                "scene": si,
                                "code": "LARGE_COVER_BOX",
                                "message": f'Beat {b + 1} draws a large opaque white <rect> ({int(rw)}x{int(rh)}) that covers earlier art; use a new <scene> or gone="..." instead.',
                            })
                    except ValueError:
                        pass
                sig = None
                if tag == "rect" and attrs.get("x") and attrs.get("y") and attrs.get("width") and attrs.get("height"):
                    sig = ("rect", attrs["x"], attrs["y"], attrs["width"], attrs["height"])
                elif tag == "circle" and attrs.get("cx") and attrs.get("cy") and attrs.get("r"):
                    sig = ("circle", attrs["cx"], attrs["cy"], attrs["r"])
                elif tag == "shape" and attrs.get("pts"):
                    sig = ("shape", re.sub(r'\s+', ' ', attrs["pts"].strip()))
                if sig:
                    prev = seen_geom.get(sig)
                    if prev is not None and prev[0] < b and not prev[1]:
                        warnings.append({
                            "scene": si,
                            "code": "DUPLICATE_STACKED_SHAPE",
                            "message": f'Beat {b + 1} redraws an identical <{tag}> over beat {prev[0] + 1} without gone="{b}" on the earlier element.',
                        })
                    seen_geom[sig] = (b, bool(attrs.get("gone")))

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
    unwrapped, was_wrapped = unwrap_model_3d(code)
    if was_wrapped:
        warnings.append({
            "code": "BUILD_WRAPPER",
            "message": "model.js was wrapped in function build(api) { ... }; write only body statements (auto-unwrapped cleanly).",
        })
    bal_err = check_js_balance(unwrapped)
    if bal_err:
        errors.append({"code": "SYNTAX_UNBALANCED", "message": f"JavaScript syntax error: {bal_err}"})

    # Strip prose strings and comments identically to brief3d.ts so spoken sentences never false-trigger FORBIDDEN_API.
    def _strip_prose(m):
        s = m.group(0)
        if s.startswith("//") or s.startswith("/*"):
            return " " * len(s)
        if re.search(r'\s', s) and not re.search(r'[;=[{`]|[\w$)\]]\s*\(', s):
            return '""'
        return '""'

    bare = JS_PROSE_RE.sub(_strip_prose, unwrapped)
    if not re.search(r'api\.steps\s*\(', bare):
        errors.append({"code": "NO_STEPS", "message": "model.js must call api.steps([...])."})
    hit = REFUSAL_3D.search(bare)
    if hit:
        errors.append({"code": "FORBIDDEN_API", "message": f"Forbidden API in 3D model: {hit.group(1)}."})

    # Validate every api.<name> call against the real kit3d.js + frame.html surface.
    unknown_apis = set()
    for m in re.finditer(r'\bapi\.([A-Za-z_$][\w$]*)', bare):
        name = m.group(1)
        if name not in VALID_3D_API:
            unknown_apis.add(name)
    for bad in sorted(unknown_apis):
        errors.append({"code": "UNKNOWN_3D_API", "message": f"Unknown 3D kit method api.{bad} (not in kit3d.js)."})

    says = [m.group(2).strip() for m in re.finditer(r'\bsay\s*:\s*([\'\"`])([\s\S]*?)\1', unwrapped)]
    if len(says) < 2:
        errors.append({"code": "TOO_FEW_STEPS", "message": f"Found only {len(says)} step say string(s); include 3-5 steps."})
    elif len(says) < 3 or len(says) > 6:
        warnings.append({"code": "STEP_COUNT", "message": f"Model has {len(says)} steps (3-5 recommended)."})
    for idx, s in enumerate(says, start=1):
        if len(s) > 260:
            warnings.append({"code": "LONG_STEP_SAY", "message": f"Step {idx} say is {len(s)} chars (keep under 240)."})

    return {"pass": len(errors) == 0, "errors": errors, "warnings": warnings}


def verify_lesson(text: str, filename: str = "", extra_parts: set | None = None) -> dict:
    is_3d = filename.lower().endswith(".js") or (not re.search(r'<(scene|svg|say)\b', text, re.I) and "api.steps" in text)
    res = verify_3d_js(text) if is_3d else verify_2d_xml(text, extra_parts=extra_parts)
    res["kind"] = "3d" if is_3d else "2d"
    return res


def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/static_qa.py <lesson.xml|model.js> [...] [--json]")
        sys.exit(1)
    files = [a for a in sys.argv[1:] if a != "--json"]
    as_json = "--json" in sys.argv
    accumulated_parts = set()
    all_pass = True
    results = []
    for f in files:
        path = Path(f)
        text = path.read_text(encoding="utf-8")
        res = verify_lesson(text, path.name, extra_parts=accumulated_parts)
        if res["kind"] == "2d":
            accumulated_parts |= extract_defined_parts(text)
        results.append({"file": path.name, **res})
        if not res["pass"]:
            all_pass = False
        if not as_json:
            print(f"Static QA ({path.name}, {res['kind']}): {'PASS' if res['pass'] else 'FAIL'} - {len(res['errors'])} error(s), {len(res['warnings'])} warning(s)")
            for e in res["errors"]:
                sc = f"[scene {e['scene']}] " if "scene" in e else ""
                print(f"  ERROR {sc}[{e['code']}] {e['message']}")
            for w in res["warnings"]:
                sc = f"[scene {w['scene']}] " if "scene" in w else ""
                print(f"  WARN  {sc}[{w['code']}] {w['message']}")
    if as_json:
        print(json.dumps(results[0] if len(results) == 1 else results, indent=2))
    sys.exit(0 if all_pass else 1)


if __name__ == "__main__":
    main()
