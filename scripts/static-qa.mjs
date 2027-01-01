#!/usr/bin/env node
/**
 * Zero-dependency Tier 2 Static Pre-Flight Verifier (no Chromium required).
 * Validates 2D lesson.xml and 3D model.js syntax, ID/anchor chains, coordinate
 * bounds, label collisions/overcrowding, equation clearance, and timing sync.
 */
import { readFileSync } from 'node:fs';
import { check2dTimingSync, check3dTimingSync } from './timing-qa.mjs';

const ANCHOR_RE = /\b([a-zA-Z_][\w-]*)\.(top|bottom|left|right|center|tl|tr|bl|br|start|end|mid)\b/g;
const REF_ATTRS = ['from', 'to', 'in', 'for', 'along', 'reach', 'reach2', 'plot'];
const FORBIDDEN_2D_ATTRS = ['style', 'stroke', 'fill', 'font-family', 'font-size'];
const REFUSAL_3D = /(?<![.\w$])(fetch|XMLHttpRequest|WebSocket|eval|Function\s*\(|import\s*\(|require\s*\(|document\b|window\b|globalThis\b|localStorage|sessionStorage|parent\.|top\.|navigator\b|process\b|setTimeout|setInterval|postMessage)/;

function parseAttrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/\b([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1]] = m[2] ?? m[3] ?? '';
  }
  return out;
}

export function verify2dXml(xml) {
  const errors = [];
  const warnings = [];
  const scenes = [...String(xml || '').matchAll(/<scene\b[^>]*>([\s\S]*?)<\/scene>/gi)].map((m) => m[1]);
  if (!scenes.length) {
    return { pass: false, errors: [{ scene: 0, code: 'NO_SCENE', message: 'No <scene>...</scene> found.' }], warnings };
  }

  const definedParts = new Set();
  for (const s of scenes) {
    for (const m of s.matchAll(/<part\b[^>]*\bid\s*=\s*["']([^"']+)["']/gi)) definedParts.add(m[1]);
  }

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

    // Collect IDs declared inside this scene (plus -head/-hand1/-hand2/-body/-foot1 for <person>).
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

    // Check <put part="..."> and ID / anchor references.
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
        if (bareId && /^[a-zA-Z_][\w-]*$/.test(bareId) && !ids.has(bareId)) {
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

    // Check coordinate bounds and equation footer clearance.
    const hasEq = /<eq\b/i.test(svgText);
    const labelPoints = [];
    for (const m of svgText.matchAll(/<([a-z]+)\b[^>]*>/gi)) {
      const tag = m[1].toLowerCase();
      const attrs = parseAttrs(m[0]);
      const pairs = [];
      for (const k of ['at', 'foot']) {
        const pm = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(attrs[k] || '');
        if (pm) pairs.push([Number(pm[1]), Number(pm[2])]);
      }
      if (attrs.x !== undefined && attrs.y !== undefined && /^-?\d/.test(attrs.x) && /^-?\d/.test(attrs.y)) {
        pairs.push([Number(attrs.x), Number(attrs.y)]);
      }
      if (attrs.cx !== undefined && attrs.cy !== undefined && /^-?\d/.test(attrs.cx) && /^-?\d/.test(attrs.cy)) {
        pairs.push([Number(attrs.cx), Number(attrs.cy)]);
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

    // Simple label collision heuristic.
    for (let i = 0; i < labelPoints.length; i++) {
      for (let j = i + 1; j < labelPoints.length; j++) {
        const a = labelPoints[i], b = labelPoints[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 42) {
          warnings.push({ scene: si + 1, code: 'LABEL_CROWD', message: `Labels "${a.label}" and "${b.label}" are anchored very close (<42px).` });
        }
      }
    }

    // Run narration-to-visual delta timing check.
    const timing = check2dTimingSync({ say, source: body });
    for (const e of timing.errors) errors.push({ scene: si + 1, ...e });
    for (const w of timing.warnings) warnings.push({ scene: si + 1, ...w });
  });

  return { pass: errors.length === 0, errors, warnings, scenes: scenes.length };
}

export function verify3dJs(code) {
  const errors = [];
  const warnings = [];
  const bare = String(code || '').replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (!/api\.steps\s*\(/.test(bare)) {
    errors.push({ code: 'NO_STEPS', message: 'model.js must call api.steps([...]).' });
  }
  const hit = REFUSAL_3D.exec(bare);
  if (hit) {
    errors.push({ code: 'FORBIDDEN_API', message: `Forbidden API used in 3D scene: ${hit[1]}.` });
  }
  const timing = check3dTimingSync({ code });
  errors.push(...timing.errors);
  warnings.push(...timing.warnings);
  return { pass: errors.length === 0, errors, warnings };
}

export function verifyLessonSource(text, filename = '') {
  const is3d = /\.js$/i.test(filename) || (!/<(scene|svg|say)\b/i.test(text) && /api\.steps\s*\(/.test(text));
  return { kind: is3d ? '3d' : '2d', ...(is3d ? verify3dJs(text) : verify2dXml(text)) };
}

import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node scripts/static-qa.mjs <lesson.xml|model.js>');
    process.exit(1);
  }
  const res = verifyLessonSource(readFileSync(file, 'utf8'), file);
  console.log(`Static QA (${res.kind}): ${res.pass ? 'PASS' : 'FAIL'} — ${res.errors.length} error(s), ${res.warnings.length} warning(s)`);
  for (const e of res.errors) console.log(`  ERROR ${e.scene ? `[scene ${e.scene}] ` : ''}[${e.code}] ${e.message}`);
  for (const w of res.warnings) console.log(`  WARN  ${w.scene ? `[scene ${w.scene}] ` : ''}[${w.code}] ${w.message}`);
  if (!res.pass) process.exit(1);
}
