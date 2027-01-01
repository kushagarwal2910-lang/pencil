#!/usr/bin/env node
/**
 * Narration-to-Visual Delta Timing Check (inspired by r/AI_Agents feedback).
 *
 * Verifies that each spoken sentence's visual diff (strokes, labels, equations,
 * animations, and removals) actually matches what is spoken in that sentence —
 * catching empty beats, overloaded sentences, premature label mentions, and
 * unmatched color/motion/number claims instead of only static per-frame defects.
 */
const slotOf = (s) => Math.max(2.1, String(s || '').trim().split(/\s+/).filter(Boolean).length / 2.05 + 0.55);

const COLOR_WORDS = ['red', 'blue', 'green', 'orange', 'yellow', 'purple', 'pink', 'brown', 'grey', 'gray', 'white', 'dark', 'black'];
const COLOR_ALIAS = { gray: 'grey', black: 'dark' };
const MOTION_WORDS = {
  spin: ['spin', 'spins', 'spinning', 'rotate', 'rotates', 'rotating', 'turn', 'turns', 'turning'],
  swing: ['swing', 'swings', 'swinging', 'oscillate', 'pendulum'],
  flow: ['flow', 'flows', 'flowing', 'travel', 'travels', 'current', 'stream'],
  move: ['move', 'moves', 'moving', 'slide', 'slides', 'shift', 'shifts'],
  go: ['move', 'moves', 'goes', 'leave', 'leaves', 'slide', 'arrive', 'arrives', 'open', 'opens'],
  pulse: ['pulse', 'pulses', 'beat', 'beats', 'glow', 'glows'],
  shake: ['shake', 'shakes', 'vibrate', 'vibrates', 'grind', 'grinds'],
  blink: ['blink', 'blinks', 'flash', 'flashes'],
  follow: ['follow', 'follows', 'along', 'orbit', 'orbits'],
};

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const hasWord = (text, word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);

function extractBeatMapFromXml(sourceXml) {
  const byBeat = new Map();
  const re = /<beat\b[^>]*\bn\s*=\s*["'](\d+)["'][^>]*>([\s\S]*?)<\/beat>/gi;
  for (const m of String(sourceXml || '').matchAll(re)) {
    const n = Number(m[1]);
    byBeat.set(n, (byBeat.get(n) || '') + '\n' + m[2]);
  }
  return byBeat;
}

function extractLabelsWithBeat(xmlChunk) {
  const labels = [];
  for (const m of xmlChunk.matchAll(/\blabel\s*=\s*["']([^"']+)["']/gi)) labels.push(m[1].trim());
  for (const m of xmlChunk.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)) labels.push(m[1].replace(/<[^>]+>/g, '').trim());
  for (const m of xmlChunk.matchAll(/\bon\s*=\s*["']([^"']+)["']/gi)) labels.push(m[1].trim());
  return [...new Set(labels.filter((l) => l.length >= 2))];
}

function extractColors(xmlChunk) {
  const cols = new Set();
  for (const m of xmlChunk.matchAll(/\b[fa]-(blue|red|orange|green|yellow|grey|purple|brown|pink|white|dark)\b/gi)) {
    cols.add(m[1].toLowerCase());
  }
  return cols;
}

function extractAnims(xmlChunk) {
  const anims = new Set();
  for (const m of xmlChunk.matchAll(/\banim\s*=\s*["']([a-z]+)["']/gi)) anims.add(m[1].toLowerCase());
  return anims;
}

/** Check a 2D scene using both its raw XML source and the browser-prepared SVG timing attributes. */
export function check2dTimingSync({ say = [], source = '', preparedSvg = '' }) {
  const errors = [];
  const warnings = [];
  const perBeat = [];
  const beatXml = extractBeatMapFromXml(source);

  // Compute expected sentence start windows matching check.html / sketchpad.js.
  const starts = [];
  let acc = 0;
  for (const s of say) {
    starts.push(acc);
    acc += slotOf(s);
  }
  const totalOwn = parseFloat(/data-duration="([^"]+)"/.exec(preparedSvg)?.[1] || '0');
  const scale = totalOwn > 0 && acc > 0 ? totalOwn / acc : 1;
  const win = say.map((_, k) => ({
    start: starts[k] * scale,
    end: (k + 1 < starts.length ? starts[k + 1] : acc) * scale,
  }));

  // Parse prepared SVG elements' data-t0 / data-gone-t / data-go-t if provided.
  const drawnCounts = new Array(say.length).fill(0);
  const labelCounts = new Array(say.length).fill(0);
  const motionCounts = new Array(say.length).fill(0);
  const goneCounts = new Array(say.length).fill(0);

  if (preparedSvg) {
    for (const m of preparedSvg.matchAll(/<([a-z]+)\b[^>]*\bdata-t0="([^"]+)"[^>]*>/gi)) {
      const tag = m[1].toLowerCase();
      const t0 = parseFloat(m[2]);
      if (!Number.isFinite(t0)) continue;
      let b = win.findIndex((w) => t0 >= w.start - 0.05 && t0 < w.end + 0.05);
      if (b < 0) b = t0 >= (win.at(-1)?.start ?? 0) ? say.length - 1 : 0;
      if (b >= 0 && b < say.length) {
        drawnCounts[b]++;
        if (tag === 'text') labelCounts[b]++;
      }
    }
    for (const m of preparedSvg.matchAll(/\bdata-gone-t="([^"]+)"/gi)) {
      const tg = parseFloat(m[1]);
      const b = win.findIndex((w) => tg >= w.start - 0.05 && tg < w.end + 0.05);
      if (b >= 0) goneCounts[b]++;
    }
    for (const m of preparedSvg.matchAll(/\bdata-go-t="([^"]+)"/gi)) {
      const tg = parseFloat(m[1]);
      const b = win.findIndex((w) => tg >= w.start - 0.05 && tg < w.end + 0.05);
      if (b >= 0) motionCounts[b]++;
    }
  }

  // Track the first beat where each label appears.
  const labelFirstBeat = new Map();
  for (const [b, xml] of beatXml.entries()) {
    for (const lbl of extractLabelsWithBeat(xml)) {
      const key = norm(lbl);
      if (key.length >= 3 && (!labelFirstBeat.has(key) || b < labelFirstBeat.get(key))) {
        labelFirstBeat.set(key, b);
      }
    }
  }

  for (let k = 0; k < say.length; k++) {
    const sentence = String(say[k] || '').trim();
    const words = sentence.split(/\s+/).filter(Boolean).length;
    const xml = beatXml.get(k) || '';
    const cumulativeXml = [...beatXml.entries()].filter(([b]) => b <= k).map(([, x]) => x).join('\n');
    const hasXmlBeat = beatXml.has(k);
    const hasXmlShapes = /<(shape|limb|solid|pie|wave|path|rect|circle|ellipse|line|polygon|polyline|put|use|person|plot|cells|net|link|measure|angle|inset|bubble|tex|label|eq)\b/i.test(xml);
    const hasGone = new RegExp(`\\bgone\\s*=\\s*["']${k}["']`, 'i').test(source);
    const hasWhen = new RegExp(`\\bwhen\\s*=\\s*["']${k}["']`, 'i').test(source);

    const visualDelta = preparedSvg
      ? drawnCounts[k] + motionCounts[k] + goneCounts[k]
      : (hasXmlShapes ? 1 : 0) + (hasGone ? 1 : 0) + (hasWhen ? 1 : 0);

    const beatIssues = [];

    if (!hasXmlBeat && visualDelta === 0) {
      const issue = { code: 'EMPTY_BEAT', beat: k, message: `Sentence ${k + 1} has no <beat n="${k}"> and zero visual delta.` };
      errors.push(issue);
      beatIssues.push(issue);
    } else if (visualDelta === 0) {
      const issue = { code: 'ZERO_VISUAL_DELTA', beat: k, message: `Sentence ${k + 1} draws or changes nothing on screen.` };
      errors.push(issue);
      beatIssues.push(issue);
    }

    if (words > 36) {
      const issue = { code: 'OVERLOADED_SENTENCE', beat: k, message: `Sentence ${k + 1} is overloaded (${words} words; keep under 32 words for tight pacing).` };
      warnings.push(issue);
      beatIssues.push(issue);
    }
    if (drawnCounts[k] > 42) {
      const issue = { code: 'OVERLOADED_BEAT', beat: k, message: `Beat ${k + 1} draws ${drawnCounts[k]} elements during one sentence; split into two sentences/beats.` };
      warnings.push(issue);
      beatIssues.push(issue);
    }

    // Premature narration check: sentence k mentions a label that is only drawn in a later beat (b > k).
    const sNorm = norm(sentence);
    for (const [lbl, firstBeat] of labelFirstBeat.entries()) {
      if (firstBeat > k && lbl.length >= 4 && !/^\d/.test(lbl) && hasWord(sNorm, lbl)) {
        const issue = {
          code: 'PREMATURE_NARRATION',
          beat: k,
          message: `Sentence ${k + 1} mentions "${lbl}", which is not drawn until beat ${firstBeat + 1} (<beat n="${firstBeat}">).`,
        };
        errors.push(issue);
        beatIssues.push(issue);
      }
    }

    // Color consistency check inside cumulative scene up to beat k.
    if (cumulativeXml) {
      const seenColors = extractColors(cumulativeXml);
      for (const cw of COLOR_WORDS) {
        const canonical = COLOR_ALIAS[cw] || cw;
        if (hasWord(sentence, cw) && !seenColors.has(canonical) && canonical !== 'white' && canonical !== 'dark') {
          const issue = {
            code: 'UNMATCHED_COLOR_CLAIM',
            beat: k,
            message: `Sentence ${k + 1} says "${cw}", but no "${canonical}" class appears in beats 0..${k}.`,
          };
          warnings.push(issue);
          beatIssues.push(issue);
        }
      }
    }

    // Motion claim check (advisory).
    if (cumulativeXml) {
      const anims = extractAnims(cumulativeXml);
      for (const [animKind, triggers] of Object.entries(MOTION_WORDS)) {
        if (triggers.some((t) => hasWord(sentence, t)) && anims.size === 0 && !/arrow/i.test(cumulativeXml)) {
          const issue = {
            code: 'UNMATCHED_MOTION_CLAIM',
            beat: k,
            message: `Sentence ${k + 1} describes "${animKind}" motion, but no anim="..." is present by beat ${k}.`,
          };
          warnings.push(issue);
          beatIssues.push(issue);
          break;
        }
      }
    }

    perBeat.push({
      beat: k,
      sentence,
      words,
      drawn: drawnCounts[k],
      labels: labelCounts[k],
      transitions: motionCounts[k] + goneCounts[k],
      visualDelta,
      issues: beatIssues.map((i) => i.code),
    });
  }

  return { pass: errors.length === 0, errors, warnings, perBeat };
}

/** Check a 3D model's step-to-step visual delta and narration alignment. */
export function check3dTimingSync({ code = '', says = [] }) {
  const errors = [];
  const warnings = [];
  const perBeat = [];
  const stepBlocks = [];
  const stepRe = /\{\s*say\s*:\s*(['"`])([\s\S]*?)\1([\s\S]*?)\}\s*(?=,|\])/g;
  for (const m of String(code || '').matchAll(stepRe)) {
    stepBlocks.push({ say: m[2], body: m[3] });
  }

  const list = says.length ? says : stepBlocks.map((b) => b.say);
  const actionRe = /\bapi\.(zoomTo|view|spotlight|highlight|fade|show|hide|arrow|flow|arc|line|glide|explode|spin|orbit|swing|slide|travel|pulse|animate)\s*\(/g;
  let prevSig = '';

  for (let k = 0; k < list.length; k++) {
    const say = String(list[k] || '').trim();
    const block = stepBlocks[k]?.body || '';
    const actions = [...new Set([...block.matchAll(actionRe)].map((m) => m[1]))];
    const hasShows = /\bshows\s*:\s*\[[^\]]+\]/.test(block);
    const sig = `${hasShows}:${actions.sort().join(',')}`;
    const issues = [];

    if (!say) {
      errors.push({ code: 'EMPTY_SAY', beat: k, message: `3D step ${k + 1} has empty narration.` });
      issues.push('EMPTY_SAY');
    }
    if (say.length > 260) {
      warnings.push({ code: 'OVERLOADED_SENTENCE', beat: k, message: `3D step ${k + 1} says ${say.length} chars (keep under 240 chars).` });
      issues.push('OVERLOADED_SENTENCE');
    }
    if (k > 0 && stepBlocks[k] && !hasShows && actions.length === 0) {
      errors.push({ code: 'EMPTY_BEAT', beat: k, message: `3D step ${k + 1} has no shows:[...] or visual action in enter().` });
      issues.push('EMPTY_BEAT');
    }
    if (k > 0 && sig && sig === prevSig && actions.length === 0) {
      warnings.push({ code: 'STATIC_STEP', beat: k, message: `3D step ${k + 1} repeats step ${k} with no new visual action.` });
      issues.push('STATIC_STEP');
    }
    prevSig = sig;
    perBeat.push({ beat: k, sentence: say, words: say.split(/\s+/).filter(Boolean).length, actions, hasShows, issues });
  }

  return { pass: errors.length === 0, errors, warnings, perBeat };
}

import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { readFileSync } = await import('node:fs');
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node scripts/timing-qa.mjs <lesson.xml|model.js>');
    process.exit(1);
  }
  const text = readFileSync(file, 'utf8');
  if (file.endsWith('.js')) {
    const res = check3dTimingSync({ code: text });
    console.log(JSON.stringify(res, null, 2));
    if (!res.pass) process.exit(1);
  } else {
    const scenes = [...text.matchAll(/<scene>([\s\S]*?)<\/scene>/g)].map((m) => m[1]);
    let failed = false;
    scenes.forEach((body, idx) => {
      const say = [...body.matchAll(/<say>([\s\S]*?)<\/say>/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
      const res = check2dTimingSync({ say, source: body });
      console.log(`Scene ${idx + 1}: ${res.pass ? 'PASS' : 'FAIL'} (${res.errors.length} error(s), ${res.warnings.length} warning(s))`);
      for (const e of res.errors) console.log(`  ERROR [${e.code}] ${e.message}`);
      for (const w of res.warnings) console.log(`  WARN  [${w.code}] ${w.message}`);
      if (!res.pass) failed = true;
    });
    if (failed) process.exit(1);
  }
}
