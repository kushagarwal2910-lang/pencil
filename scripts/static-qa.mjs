#!/usr/bin/env node
/**
 * Zero-dependency Tier 2 Static Pre-Flight Verifier (no Chromium required).
 * Validates 2D lesson.xml and 3D model.js syntax, truncation, ID/anchor chains,
 * coordinate bounds, bad layering, label collisions, 3D API surface, equation
 * clearance, and narration-to-visual delta timing sync.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { check2dTimingSync, check3dTimingSync } from './timing-qa.mjs';

const ANCHOR_RE = /\b([a-zA-Z_][\w-]*)\.(top|bottom|left|right|center|tl|tr|bl|br|start|end|mid)\b/g;
const REF_ATTRS = ['from', 'to', 'in', 'for', 'along', 'reach', 'reach2', 'plot'];
const FORBIDDEN_2D_ATTRS = ['style', 'stroke', 'fill', 'font-family', 'font-size'];
const JS_PROSE_RE = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\$])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const REFUSAL_3D = /(?<![.\w$])(fetch|XMLHttpRequest|WebSocket|eval|Function\s*\(|import\s*\(|require\s*\(|document\b|window\b|globalThis\b|localStorage|sessionStorage|parent\.|top\.|navigator\b|process\b|setTimeout|setInterval|postMessage)/;
const VALID_3D_API = new Set([
  'box', 'sphere', 'cylinder', 'cone', 'torus', 'lathe', 'dome', 'pipe', 'capsule',
  'prism', 'wedge', 'crystal', 'extrude', 'tube', 'group', 'limb', 'blob', 'loft',
  'surface', 'gear', 'coil', 'molecule', 'person', 'repeat', 'copy', 'mirror',
  'spot', 'put', 'join', 'axes', 'line', 'arrow', 'arc', 'label', 'callout', 'flow',
  'show', 'hide', 'highlight', 'fade', 'spotlight', 'onFrame', 'animate', 'spin',
  'orbit', 'swing', 'slide', 'travel', 'pulse', 'glide', 'explode', 'steps',
  'THREE', 'scene', 'view', 'zoomTo', 'lookFrom',
]);

export function unwrapModel3d(raw) {
  let code = String(raw || '')
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  const fenced = [...code.matchAll(/```(?:js|javascript|ts|3d)?\s*\r?\n([\s\S]*?)```/gi)];
  const apiBlock = fenced.find((m) => /\bapi\.(?:steps|box|cylinder|sphere|cone|lathe|pipe|tube|group|callout)\s*\(/.test(m[1]));
  if (apiBlock) code = apiBlock[1].trim();
  else code = code.replace(/^```\w*\s*\r?\n?/, '').replace(/\r?\n?```\s*$/, '').trim();
  code = code
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/(?<![A-Za-z0-9])\u2018|\u2018(?![A-Za-z0-9])/g, "'")
    .replace(/(?<![A-Za-z0-9])\u2019|\u2019(?![A-Za-z0-9])/g, "'");
  const m = /^((?:\s*(?:\/\/[^\n]*\n?|\/\*[\s\S]*?\*\/\s*))*)\s*(?:export\s+(?:default\s+)?)?(?:\(\s*)?(?:function(?:\s+[a-zA-Z_$][\w$]*)?\s*\(\s*api\s*\)\s*\{|(?:(?:const|let|var)\s+[a-zA-Z_$][\w$]*\s*=\s*)?\(?\s*api\s*\)?\s*=>\s*\{)/.exec(code);
  if (!m) return { code, wasWrapped: false };
  const openIdx = m[0].length - 1;
  let depth = 0, inStr = null, inLine = false, inBlock = false, endIdx = -1;
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i], nxt = code[i + 1] || '';
    if (inLine) { if (ch === '\n') inLine = false; }
    else if (inBlock) { if (ch === '*' && nxt === '/') { inBlock = false; i++; } }
    else if (inStr) { if (ch === '\\') i++; else if (ch === inStr) inStr = null; }
    else {
      if (ch === '/' && nxt === '/') { inLine = true; i++; }
      else if (ch === '/' && nxt === '*') { inBlock = true; i++; }
      else if (ch === '"' || ch === "'" || ch === '`') inStr = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { endIdx = i; break; } }
    }
  }
  if (endIdx < 0) return { code, wasWrapped: false };
  const prefix = m[1] || '';
  const body = code.slice(openIdx + 1, endIdx);
  const suffix = code.slice(endIdx + 1).trimStart().replace(/^\)?\s*(?:\(\s*api\s*\))?\s*;?/, '').trim();
  return { code: `${prefix}\n${body}${suffix ? `\n${suffix}` : ''}`.trim(), wasWrapped: true };
}

function checkJsBalance(code) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  let inStr = null, inLine = false, inBlock = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i], nxt = code[i + 1] || '';
    if (inLine) { if (ch === '\n') inLine = false; }
    else if (inBlock) { if (ch === '*' && nxt === '/') { inBlock = false; i++; } }
    else if (inStr) { if (ch === '\\') i++; else if (ch === inStr) inStr = null; }
    else {
      if (ch === '/' && nxt === '/') { inLine = true; i++; }
      else if (ch === '/' && nxt === '*') { inBlock = true; i++; }
      else if (ch === '"' || ch === "'" || ch === '`') inStr = ch;
      else if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
      else if (ch === ')' || ch === ']' || ch === '}') {
        if (!stack.length || stack[stack.length - 1] !== pairs[ch]) return `Unexpected closing '${ch}'.`;
        stack.pop();
      }
    }
  }
  if (inStr) return `Unterminated string literal (${inStr}).`;
  if (stack.length) return `Unclosed '${stack[stack.length - 1]}' (file may be truncated).`;
  return null;
}

function parseAttrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/\b([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1]] = m[2] ?? m[3] ?? '';
  }
  return out;
}

export function extractDefinedParts(xml) {
  const parts = new Set();
  for (const m of String(xml || '').matchAll(/<(?:part|symbol)\b[^>]*\bid\s*=\s*["']([^"']+)["']/gi)) parts.add(m[1]);
  return parts;
}

export function verify2dXml(xml, extraParts = null) {
  const errors = [];
  const warnings = [];
  const text = String(xml || '');

  for (const tag of ['scene', 'svg', 'beat', 'part']) {
    const opens = [...text.matchAll(new RegExp(`<${tag}\\b[^>]*?(?<!/)>`, 'gi'))].length;
    const closes = [...text.matchAll(new RegExp(`</${tag}\\s*>`, 'gi'))].length;
    if (opens !== closes) {
      errors.push({ scene: 0, code: 'TRUNCATED_XML', message: `Mismatched <${tag}> tags (${opens} open vs ${closes} close) — XML may be truncated.` });
    }
  }

  const scenes = [...text.matchAll(/<scene\b[^>]*>([\s\S]*?)<\/scene>/gi)].map((m) => m[1]);
  if (!scenes.length) {
    errors.push({ scene: 0, code: 'NO_SCENE', message: 'No complete <scene>...</scene> found.' });
    return { pass: false, errors, warnings, scenes: 0 };
  }

  const definedParts = new Set([...(extraParts || []), ...extractDefinedParts(text)]);

  scenes.forEach((body, si) => {
    const say = [...body.matchAll(/<say\b[^>]*>([\s\S]*?)<\/say>/gi)].map((m) => m[1].replace(/\s+/g, ' ').trim()).filter(Boolean);
    const svgMatch = /<svg\b[^>]*>([\s\S]*?)<\/svg>/i.exec(body);
    if (!say.length) errors.push({ scene: si + 1, code: 'NO_SAY', message: 'Scene has no <say> sentences.' });
    if (!svgMatch) {
      errors.push({ scene: si + 1, code: 'NO_SVG', message: 'Scene has no <svg>...</svg>.' });
      return;
    }

    const svgText = svgMatch[0];
    const svgTag = /<svg\b[^>]*>/i.exec(svgText)?.[0] || '';
    if (!/viewBox\s*=\s*["']\s*0\s+0\s+1600\s+900\s*["']/i.test(svgTag)) {
      warnings.push({ scene: si + 1, code: 'VIEWBOX', message: 'Expected viewBox="0 0 1600 900".' });
    }

    const ids = new Set();
    for (const m of svgText.matchAll(/<([a-z]+)\b[^>]*>/gi)) {
      const tag = m[1].toLowerCase();
      const attrs = parseAttrs(m[0]);
      if (attrs.id) {
        ids.add(attrs.id);
        if (tag === 'person') {
          for (const suf of ['head', 'hand1', 'hand2', 'body', 'foot1', 'foot2']) ids.add(`${attrs.id}-${suf}`);
        }
        if (tag === 'cells') {
          for (let k = 1; k <= 32; k++) ids.add(`${attrs.id}-${k}`);
        }
      }
      if (tag !== 'svg' && tag !== 'defs' && tag !== 'filter' && tag !== 'marker') {
        for (const fa of FORBIDDEN_2D_ATTRS) {
          if (Object.prototype.hasOwnProperty.call(attrs, fa)) {
            warnings.push({ scene: si + 1, code: 'FORBIDDEN_ATTR', message: `<${tag}> uses "${fa}="; use class="..." instead.` });
          }
        }
      }
    }

    for (const m of svgText.matchAll(/<([a-z]+)\b[^>]*>/gi)) {
      const tag = m[1].toLowerCase();
      const attrs = parseAttrs(m[0]);
      if (tag === 'put' && attrs.part && !definedParts.has(attrs.part)) {
        errors.push({ scene: si + 1, code: 'MISSING_PART', message: `<put part="${attrs.part}"> references undefined part.` });
      }
      for (const ra of REF_ATTRS) {
        const val = attrs[ra];
        if (!val) continue;
        if (ra === 'from' || ra === 'to' || ra === 'along') {
          if (/^-?\d/.test(val.trim())) continue;
        }
        const bareId = val.split(/[.+@:]/)[0].trim();
        if (['for', 'in', 'plot'].includes(ra) && bareId && !ids.has(bareId)) {
          errors.push({ scene: si + 1, code: 'MISSING_REF', message: `<${tag} ${ra}="${val}"> must reference an existing element id (not a number or missing id).` });
        } else if (bareId && /^[a-zA-Z_][\w-]*$/.test(bareId) && !ids.has(bareId)) {
          errors.push({ scene: si + 1, code: 'MISSING_REF', message: `<${tag} ${ra}="${val}"> references unknown id "${bareId}".` });
        }
      }
      for (const [, val] of Object.entries(attrs)) {
        for (const am of val.matchAll(ANCHOR_RE)) {
          if (!ids.has(am[1])) {
            errors.push({ scene: si + 1, code: 'BROKEN_ANCHOR', message: `Anchor "${am[0]}" references unknown id "${am[1]}".` });
          }
        }
      }
    }

    const hasEq = /<eq\b/i.test(svgText);
    const labelPoints = [];
    const numRe = /^-?\d+(?:\.\d+)?$/;
    for (const m of svgText.matchAll(/<([a-z]+)\b[^>]*>/gi)) {
      const tag = m[1].toLowerCase();
      const attrs = parseAttrs(m[0]);
      const pairs = [];
      if (tag !== 'dot') {
        for (const k of ['at', 'foot']) {
          const pm = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec((attrs[k] || '').trim());
          if (pm) pairs.push([Number(pm[1]), Number(pm[2])]);
        }
      }
      if (tag !== 'plot' && numRe.test((attrs.x || '').trim()) && numRe.test((attrs.y || '').trim())) {
        pairs.push([Number(attrs.x.trim()), Number(attrs.y.trim())]);
      }
      if (numRe.test((attrs.cx || '').trim()) && numRe.test((attrs.cy || '').trim())) {
        pairs.push([Number(attrs.cx.trim()), Number(attrs.cy.trim())]);
      }
      for (const [x, y] of pairs) {
        if (x < -120 || x > 1720 || y < -120 || y > 1020) {
          warnings.push({ scene: si + 1, code: 'OFF_CANVAS', message: `<${tag}> coordinate (${x}, ${y}) is far outside 1600×900 canvas.` });
        }
        if (hasEq && y > 690 && !['eq', 'rect', 'shape'].includes(tag)) {
          warnings.push({ scene: si + 1, code: 'EQ_OVERLAP', message: `<${tag}> at y=${y} may collide with bottom <eq> footer (keep above y=610).` });
        }
        if (attrs.label) labelPoints.push({ label: attrs.label, x, y });
      }
      if (attrs.label && attrs.label.trim().split(/\s+/).length > 4) {
        warnings.push({ scene: si + 1, code: 'LONG_LABEL', message: `Label "${attrs.label}" has >4 words; keep labels to 1–3 words.` });
      }
    }

    for (let i = 0; i < labelPoints.length; i++) {
      for (let j = i + 1; j < labelPoints.length; j++) {
        const a = labelPoints[i], b = labelPoints[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 42) {
          warnings.push({ scene: si + 1, code: 'LABEL_CROWD', message: `Labels "${a.label}" and "${b.label}" are anchored very close (<42px).` });
        }
      }
    }

    // Bad-layering checks: giant opaque white cover box in beat > 0, and duplicate identical shapes stacked without gone.
    const beatXml = new Map();
    for (const bm of body.matchAll(/<beat\b[^>]*\bn\s*=\s*["'](\d+)["'][^>]*>([\s\S]*?)<\/beat>/gi)) {
      const idx = Number(bm[1]);
      beatXml.set(idx, `${beatXml.get(idx) || ''}\n${bm[2]}`);
    }
    const seenGeom = new Map();
    for (const b of [...beatXml.keys()].sort((a, c) => a - c)) {
      const chunk = beatXml.get(b) || '';
      for (const gm of chunk.matchAll(/<([a-z]+)\b[^>]*\bgone\s*=\s*["'](\d+)["'][^>]*>/gi)) {
        const goneN = Number(gm[2]);
        if (goneN <= b) {
          errors.push({ scene: si + 1, code: 'GONE_ON_BIRTH', message: `<${gm[1]}> inside <beat n="${b}"> has gone="${goneN}" (must be > ${b}, otherwise it vanishes immediately).` });
        }
      }
      for (const tm of chunk.matchAll(/<(rect|circle|ellipse|shape)\b[^>]*>/gi)) {
        const tag = tm[1].toLowerCase();
        const attrs = parseAttrs(tm[0]);
        if (tag === 'rect' && b > 0) {
          const rw = Number(attrs.width || 0), rh = Number(attrs.height || 0);
          if (rw * rh > 650000 && !(rw >= 1550 && rh >= 850) && /\bf-white\b/.test(attrs.class || '')) {
            warnings.push({ scene: si + 1, code: 'LARGE_COVER_BOX', message: `Beat ${b + 1} draws a large opaque white <rect> (${rw}×${rh}) covering earlier art; use a new <scene> or gone="..." instead.` });
          }
        }
        let sig = null;
        if (tag === 'rect' && attrs.x && attrs.y && attrs.width && attrs.height) sig = `rect:${attrs.x}:${attrs.y}:${attrs.width}:${attrs.height}`;
        else if (tag === 'circle' && attrs.cx && attrs.cy && attrs.r) sig = `circle:${attrs.cx}:${attrs.cy}:${attrs.r}`;
        else if (tag === 'shape' && attrs.pts) sig = `shape:${attrs.pts.replace(/\s+/g, ' ').trim()}`;
        if (sig) {
          const prev = seenGeom.get(sig);
          if (prev && prev.b < b && !prev.hasGone) {
            warnings.push({ scene: si + 1, code: 'DUPLICATE_STACKED_SHAPE', message: `Beat ${b + 1} redraws an identical <${tag}> over beat ${prev.b + 1} without gone="${b}" on the earlier element.` });
          }
          seenGeom.set(sig, { b, hasGone: Boolean(attrs.gone) });
        }
      }
    }

    const timing = check2dTimingSync({ say, source: body });
    for (const e of timing.errors) errors.push({ scene: si + 1, ...e });
    for (const w of timing.warnings) warnings.push({ scene: si + 1, ...w });
  });

  return { pass: errors.length === 0, errors, warnings, scenes: scenes.length };
}

export function verify3dJs(code) {
  const errors = [];
  const warnings = [];
  const { code: unwrapped, wasWrapped } = unwrapModel3d(code);
  if (wasWrapped) {
    warnings.push({ code: 'BUILD_WRAPPER', message: 'model.js was wrapped in function build(api) { ... }; write only body statements (auto-unwrapped cleanly).' });
  }
  const balErr = checkJsBalance(unwrapped);
  if (balErr) errors.push({ code: 'SYNTAX_UNBALANCED', message: `JavaScript syntax error: ${balErr}` });

  const bare = unwrapped.replace(JS_PROSE_RE, (s) => (s.startsWith('/') ? ' '.repeat(s.length) : '""'));
  if (!/api\.steps\s*\(/.test(bare)) {
    errors.push({ code: 'NO_STEPS', message: 'model.js must call api.steps([...]).' });
  }
  const hit = REFUSAL_3D.exec(bare);
  if (hit) {
    errors.push({ code: 'FORBIDDEN_API', message: `Forbidden API used in 3D scene: ${hit[1]}.` });
  }
  const unknownApis = new Set();
  for (const m of bare.matchAll(/\bapi\.([A-Za-z_$][\w$]*)/g)) {
    if (!VALID_3D_API.has(m[1])) unknownApis.add(m[1]);
  }
  for (const bad of [...unknownApis].sort()) {
    errors.push({ code: 'UNKNOWN_3D_API', message: `Unknown 3D kit method api.${bad} (not in kit3d.js).` });
  }
  const timing = check3dTimingSync({ code: unwrapped });
  errors.push(...timing.errors);
  warnings.push(...timing.warnings);
  return { pass: errors.length === 0, errors, warnings };
}

export function verifyLessonSource(text, filename = '', extraParts = null) {
  const is3d = /\.js$/i.test(filename) || (!/<(scene|svg|say)\b/i.test(text) && /api\.steps\s*\(/.test(text));
  return { kind: is3d ? '3d' : '2d', ...(is3d ? verify3dJs(text) : verify2dXml(text, extraParts)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: node scripts/static-qa.mjs <lesson.xml|model.js> [...]');
    process.exit(1);
  }
  const parts = new Set();
  let allPass = true;
  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const res = verifyLessonSource(raw, file, parts);
    if (res.kind === '2d') for (const p of extractDefinedParts(raw)) parts.add(p);
    console.log(`Static QA (${file}, ${res.kind}): ${res.pass ? 'PASS' : 'FAIL'} — ${res.errors.length} error(s), ${res.warnings.length} warning(s)`);
    for (const e of res.errors) console.log(`  ERROR ${e.scene ? `[scene ${e.scene}] ` : ''}[${e.code}] ${e.message}`);
    for (const w of res.warnings) console.log(`  WARN  ${w.scene ? `[scene ${w.scene}] ` : ''}[${w.code}] ${w.message}`);
    if (!res.pass) allPass = false;
  }
  if (!allPass) process.exit(1);
}
