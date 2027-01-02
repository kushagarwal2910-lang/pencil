#!/usr/bin/env node
/**
 * Builds Pencil's universal runtime artifacts with READ-ONLY imports from the
 * untouched 2D & 3D core engine files:
 *   1. dist/pencil-browser-runtime.min.js       (compact CDN runtime; loads Three.js r128 with cdnjs->jsdelivr->unpkg fallback)
 *   2. dist/pencil-browser-runtime-full.min.js  (100% offline self-contained bundle including Three.js r128 + Kit Hand font)
 *   3. dist/sketchpad-cli.mjs                   (pre-bundled Node 18+-compatible CLI)
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
mkdirSync(dist, { recursive: true });

// Ensure mediabunny vendor bundle exists first.
if (!existsSync(resolve(root, 'player/vendor/mediabunny.min.js'))) {
  await import('./build-mediabunny.mjs');
}

// --- Read-only extraction from untouched core engine files ---
const checkHtml = readFileSync(resolve(root, 'kits/2d/check.html'), 'utf8');
const kit3dJs = readFileSync(resolve(root, 'kits/3d/kit3d.js'), 'utf8');
const frameHtml = readFileSync(resolve(root, 'kits/3d/runtime/frame.html'), 'utf8');
const threeJs = readFileSync(resolve(root, 'kits/3d/runtime/three.r128.min.js'), 'utf8');
const handFontB64 = readFileSync(resolve(root, 'player/hand.woff2')).toString('base64');
const sketchpadCss = readFileSync(resolve(root, 'player/sketchpad.css'), 'utf8')
  .replace('./hand.woff2', () => `data:font/woff2;base64,${handFontB64}`);
const enhancementsCss = readFileSync(resolve(root, 'player/enhancements.css'), 'utf8');
const mediabunnyJs = readFileSync(resolve(root, 'player/vendor/mediabunny.min.js'), 'utf8');

// Extract exact placeLabels and prepare functions from kits/2d/check.html without modifying it.
function extractFn(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`Could not locate function ${name}() in kits/2d/check.html`);
  let depth = 0;
  let i = source.indexOf('{', start);
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function ${name}() in kits/2d/check.html`);
}

const placeLabelsSrc = extractFn(checkHtml, 'placeLabels');
const prepareSrc = extractFn(checkHtml, 'prepare');

// Shared helper to compile the browser runtime (slim vs full).
async function buildBrowserBundle({ full, outfile }) {
  const threeLoader = full
    ? JSON.stringify(threeJs)
    : `null`;

  const entrySource = `
import { compileDrawing, withParts } from './kits/2d/kit.ts';
import { cleanScene, refusal, runnable } from './kits/3d/brief3d.ts';
import { mountSketchpad } from './player/sketchpad.js';
import { createVoiceEngine } from './player/voice-engine.js';
import { ensureVoiceAudio, exportLessonAudio, getConfiguredTtsProxy, synthesizeSentenceAudio } from './player/export-audio.js';
import { exportLessonToMp4 } from './player/export-mp4.js';
import { enhanceSketchpad } from './player/enhancements.js';

const PENCIL_CSS = ${JSON.stringify(sketchpadCss + '\n' + enhancementsCss)};
const KIT3D_JS = ${JSON.stringify(kit3dJs)};
const FRAME_HTML = ${JSON.stringify(frameHtml)};
const EMBEDDED_THREE = ${threeLoader};
const THREE_CDNS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js',
  'https://unpkg.com/three@0.128.0/build/three.min.js',
  'https://cdn.jsdelivr.net/gh/kushagarwal2910-lang/pencil@main/kits/3d/runtime/three.r128.min.js',
];

function ensureStyles() {
  if (document.getElementById('pencil-runtime-styles')) return;
  const st = document.createElement('style');
  st.id = 'pencil-runtime-styles';
  st.textContent = PENCIL_CSS;
  document.head.append(st);
}

// Re-export untouched prepare/placeLabels from check.html inside an isolated offscreen SVG host.
function prepareSvgInBrowser(scene) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-12000px;top:0;width:1600px;height:900px;overflow:hidden;pointer-events:none;background:#fbf8ef;';
  const board = document.createElement('div');
  board.className = 'board drawing';
  board.style.cssText = 'position:relative;width:1600px;height:900px;';
  host.append(board);
  document.body.append(host);
  try {
    const NS = 'http://www.w3.org/2000/svg';
    const W = 1600, H = 900;
    const OVERLAY = false;
    const LESSON = { scenes: [scene] };
    const SHAPES = 'path,line,polyline,polygon,circle,ellipse,rect';
    const make = (name, attrs = {}) => { const el = document.createElementNS(NS, name); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
    const estimate = (s) => Math.max(2.1, String(s || '').split(/\\s+/).length / 2.05 + 0.55);
    ${placeLabelsSrc}
    ${prepareSrc}
    const st = prepare(scene);
    return { svg: st.svg.outerHTML, duration: st.duration, facts: st.facts };
  } finally {
    host.remove();
  }
}

function tidySvg(svg, says) {
  return compileDrawing(svg, says).svg
    .replace(/<(script|style|image|img|use|foreignObject|iframe|a|defs|filter|animate|animateTransform|animateMotion|set|feImage|handler)\\b[\\s\\S]*?(<\\/\\1>|\\/>)/gi, '')
    .replace(/[\\s/](on\\w+|href|xlink:href|style|transform)\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, '');
}

let threePromise = null;
function loadThreeJs() {
  if (EMBEDDED_THREE) return Promise.resolve(EMBEDDED_THREE);
  if (threePromise) return threePromise;
  threePromise = (async () => {
    for (const url of THREE_CDNS) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          const txt = await res.text();
          if (txt.length > 100000 && /WebGLRenderer/.test(txt)) return txt;
        }
      } catch { /* try next CDN */ }
    }
    threePromise = null;
    throw new Error('Could not load Three.js r128 from CDNs. Use pencil-browser-runtime-full.min.js for offline 3D.');
  })();
  return threePromise;
}

const safeScript = (s) => String(s).replace(/<\\/script/gi, '<\\\\/script');

/**
 * Forgiving 3D pre-sanitizer: strips fences (even inside chat prose), normalizes smart quotes
 * without breaking contractions, and unwraps function build(api) / (api) => / IIFE wrappers.
 */
function unwrapModel3d(raw) {
  let code = String(raw || '')
    .replace(/<\\\\\\/script/gi, '</script')
    .replace(/[\\u200B-\\u200F\\u2060\\uFEFF]/g, '')
    .replace(/\\u00A0/g, ' ')
    .trim();
  const fenced = [...code.matchAll(/\\\`\\\`\\\`(?:js|javascript|ts|3d)?\\s*\\r?\\n([\\s\\S]*?)\\\`\\\`\\\`/gi)];
  const apiBlock = fenced.find((m) => /\\bapi\\.(?:steps|box|cylinder|sphere|cone|lathe|pipe|tube|group|callout)\\s*\\(/.test(m[1]));
  if (apiBlock) code = apiBlock[1].trim();
  else code = code.replace(/^\\\`\\\`\\\`\\w*\\s*\\r?\\n?/, '').replace(/\\r?\\n?\\\`\\\`\\\`\\s*$/, '').trim();
  code = code
    .replace(/[\\u201C\\u201D]/g, '"')
    .replace(/(?<![A-Za-z0-9])\\u2018|\\u2018(?![A-Za-z0-9])/g, "'")
    .replace(/(?<![A-Za-z0-9])\\u2019|\\u2019(?![A-Za-z0-9])/g, "'");
  const m = /^((?:\\s*(?:\\/\\/[^\\n]*\\n?|\\/\\*[\\s\\S]*?\\*\\/\\s*))*)\\s*(?:export\\s+(?:default\\s+)?)?(?:\\(\\s*)?(?:function(?:\\s+[a-zA-Z_$][\\w$]*)?\\s*\\(\\s*api\\s*\\)\\s*\\{|(?:(?:const|let|var)\\s+[a-zA-Z_$][\\w$]*\\s*=\\s*)?\\(?\\s*api\\s*\\)?\\s*=>\\s*\\{)/.exec(code);
  if (!m) return code;
  const openIdx = m[0].length - 1;
  let depth = 0, inStr = null, inLine = false, inBlock = false, endIdx = -1;
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i], nxt = code[i + 1] || '';
    if (inLine) { if (ch === '\\n') inLine = false; }
    else if (inBlock) { if (ch === '*' && nxt === '/') { inBlock = false; i++; } }
    else if (inStr) { if (ch === '\\\\') i++; else if (ch === inStr) inStr = null; }
    else {
      if (ch === '/' && nxt === '/') { inLine = true; i++; }
      else if (ch === '/' && nxt === '*') { inBlock = true; i++; }
      else if (ch === '"' || ch === "'" || ch === '\\\`') inStr = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { endIdx = i; break; } }
    }
  }
  if (endIdx < 0) return code;
  const prefix = m[1] || '';
  const body = code.slice(openIdx + 1, endIdx);
  let suffix = code.slice(endIdx + 1).trimStart();
  suffix = suffix.replace(/^\\)?\\s*(?:\\(\\s*api\\s*\\))?\\s*;?/, '').trim();
  return (prefix + '\\n' + body + (suffix ? '\\n' + suffix : '')).trim();
}

function extract3dSays(code) {
  const out = [];
  for (const m of String(code || '').matchAll(/\\bsay\\s*:\\s*(['"\`])((?:\\\\[\\s\\S]|(?!\\1)[\\s\\S])*)\\1/g)) {
    const s = m[2].replace(/\\\\(['"\`\\\\])/g, '$1').replace(/\\\\n/g, ' ').replace(/\\s+/g, ' ').trim();
    if (s) out.push(s);
  }
  return out;
}

async function buildModelPageInBrowser(written) {
  const code = runnable(cleanScene(unwrapModel3d(written)));
  const refused = refusal(code);
  if (refused) throw new Error(refused);
  const threeCode = await loadThreeJs();
  return FRAME_HTML
    .replace('/*THREE*/', () => safeScript(threeCode))
    .replace('/*KIT*/', () => safeScript(KIT3D_JS))
    .replace("'/*MODE*/'", () => "'play'")
    .replace('/*START*/0', () => '0')
    .replace('/*SCENE*/', () => safeScript(code));
}

function parseXmlLesson(xml, fallbackTitle = '', fallbackLang = 'en', sharedDrawn = null) {
  const title = /<lesson[^>]*title="([^"]*)"/i.exec(xml)?.[1] || fallbackTitle;
  const bodies = [...xml.matchAll(/<scene\\b[^>]*>([\\s\\S]*?)<\\/scene>/gi)].map((m) => m[1]);
  const drawn = sharedDrawn || [];
  const parts = [];
  for (const body of bodies) {
    const say = [...body.matchAll(/<say\\b[^>]*>([\\s\\S]*?)<\\/say>/gi)].map((m) => m[1].replace(/\\s+/g, ' ').trim()).filter(Boolean);
    const rawSvg = /<svg[\\s\\S]*(?:<\\/svg>|$)/i.exec(body)?.[0] || '';
    if (!say.length || !rawSvg) continue;
    const withP = withParts(rawSvg, drawn);
    drawn.push(withP);
    const compiled = tidySvg(withP, say.length);
    const prepared = prepareSvgInBrowser({ say, svg: compiled });
    parts.push({ kind: 'drawing', svg: prepared.svg, say, doubts: [], picture: '' });
  }
  return { title, language: fallbackLang, parts };
}

async function compilePayload(payload, sharedDrawn = []) {
  if (Array.isArray(payload)) {
    const out = [];
    for (const item of payload) out.push(...(await compilePayload(item, sharedDrawn)));
    return out;
  }
  if (payload?.parts) return [payload];
  const src = typeof payload === 'string' ? payload : String(payload?.source || '');
  const title = typeof payload === 'object' ? payload?.title || '' : '';
  const lang = typeof payload === 'object' ? payload?.language || 'en' : 'en';
  const kind = typeof payload === 'object' && payload?.kind
    ? payload.kind
    : (/<(scene|svg|say)\\b/i.test(src) ? '2d' : '3d');
  if (kind === '2d') {
    const lesson = parseXmlLesson(src, title, lang, sharedDrawn);
    if (!lesson.parts.length) throw new Error('No drawable <scene> found in 2D XML payload.');
    return [lesson];
  }
  const sanitized3d = unwrapModel3d(src);
  const page = await buildModelPageInBrowser(sanitized3d);
  const commentTitle = /^\\/\\/\\s*TITLE:\\s*(.+)$/m.exec(sanitized3d)?.[1]?.trim() || '';
  const says = extract3dSays(sanitized3d);
  return [{ title: title || commentTitle || '3D Model', language: lang, parts: [{ kind: 'model', page, say: says.length ? says : ['Interactive 3D model.'], doubts: [], picture: '' }] }];
}

async function buildSharePlayUrl(payload, options = {}) {
  const base = options.playBaseUrl || 'https://kushagarwal2910-lang.github.io/pencil/play/';
  const item = Array.isArray(payload) ? null : payload;
  let mode = 'bundle', lang = 'en', text = '';
  if (typeof payload === 'string') {
    text = payload;
    mode = /<(scene|svg|say)\\b/i.test(text) ? '2d' : '3d';
  } else if (item && item.source) {
    text = String(item.source);
    mode = item.kind || (/<(scene|svg|say)\\b/i.test(text) ? '2d' : '3d');
    lang = String(item.language || 'en').replace(/[^a-zA-Z0-9-]/g, '').toLowerCase() || 'en';
    if (mode === '3d' && item.title && !/^\\/\\/\\s*TITLE:/m.test(text)) text = '// TITLE: ' + item.title + '\\n' + text;
  } else {
    text = JSON.stringify(payload);
    lang = String((Array.isArray(payload) ? payload[0]?.language : payload?.language) || 'en').replace(/[^a-zA-Z0-9-]/g, '').toLowerCase() || 'en';
  }
  const opts = (options.captions === 'off' ? 'cc0' : 'cc1') + (options.sound === false ? 'v0' : 'v1');
  const rawBytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate-raw');
    const w = cs.writable.getWriter();
    w.write(rawBytes);
    w.close();
    const comp = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    let bin = '';
    for (let i = 0; i < comp.length; i += 0x8000) bin += String.fromCharCode.apply(null, comp.subarray(i, i + 0x8000));
    const b64 = btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    return base + '#v1.' + mode + '.' + lang + '.' + opts + '.' + b64;
  }
  return base + '#v2.' + mode + '.' + lang + '.' + opts + '.' + encodeURIComponent(text);
}

async function mount(host, payload, options = {}) {
  ensureStyles();
  if (document.fonts?.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]).catch(() => {});
  }
  let statusSink = () => {};
  const voice = createVoiceEngine({
    offlineTts: options.offlineTts || 'piper',
    ttsProxyUrl: options.ttsProxyUrl || '',
    onStatus: (msg) => statusSink(msg),
  });
  let ext = null;
  const pad = mountSketchpad(host, {
    voiceEngine: voice,
    sound: options.sound !== false,
    onSentence: () => ext?.refreshChapters?.(),
  });
  window.pad = pad;
  window.__pencilExportMp4 = exportLessonToMp4;
  window.__pencilExportAudio = exportLessonAudio;
  window.__pencilEnsureVoiceAudio = ensureVoiceAudio;
  window.__pencilSynthesizeSentence = synthesizeSentenceAudio;
  window.__pencilGetTtsProxy = getConfiguredTtsProxy;
  const lessons = await compilePayload(payload);
  for (const l of lessons) pad.load(l);
  if (options.sound !== false) voice.prefetchFirst?.(pad);
  ext = enhanceSketchpad(pad, host, {
    captions: options.captions,
    voiceEngine: voice,
    onBindVoiceStatus: (fn) => { statusSink = fn; },
    exportMp4: exportLessonToMp4,
    exportAudio: exportLessonAudio,
    buildExternalPlayUrl: () => buildSharePlayUrl(payload, options),
  });
  ext?.refreshChapters?.();
  return { pad, enhancements: ext, lessons, voice };
}

async function mountFromElement(hostOrSel, srcOrSel, options = {}) {
  const host = typeof hostOrSel === 'string' ? document.querySelector(hostOrSel) : hostOrSel;
  const srcEl = typeof srcOrSel === 'string' ? document.querySelector(srcOrSel) : srcOrSel;
  if (!host || !srcEl) throw new Error('Could not find lesson host or source element.');
  const type = (srcEl.getAttribute('type') || '').toLowerCase();
  const kind = type.includes('3d') || type.includes('javascript') ? '3d' : type.includes('xml') || type.includes('2d') ? '2d' : undefined;
  const title = srcEl.getAttribute('data-title') || '';
  const language = srcEl.getAttribute('data-lang') || document.documentElement.lang || 'en';
  const captions = srcEl.getAttribute('data-captions') || options.captions || 'on';
  const payload = { kind, title, language, source: srcEl.textContent || '' };
  return mount(host, payload, { ...options, captions });
}

window.PencilRuntime = { version: '2.5.0', mount, mountFromElement, compilePayload, parseXmlLesson, buildModelPageInBrowser, unwrapModel3d, exportMp4: exportLessonToMp4, exportAudio: exportLessonAudio, ensureVoiceAudio, synthesizeSentenceAudio, getConfiguredTtsProxy };
`;

  // Prepend mediabunny vendor global cleanly via banner so export-mp4.js finds it.
  const tmpEntry = resolve(dist, `.entry-${full ? 'full' : 'slim'}.mjs`);
  // Rewrite relative paths inside tmpEntry to point cleanly back to repo root.
  const fixedEntry = entrySource
    .replaceAll("'./kits/", "'../kits/")
    .replaceAll("'./player/", "'../player/");
  writeFileSync(tmpEntry, fixedEntry);

  try {
    await build({
      entryPoints: [tmpEntry],
      bundle: true,
      minify: true,
      format: 'iife',
      outfile,
      target: 'es2022',
      legalComments: 'none',
      banner: { js: mediabunnyJs },
    });
  } finally {
    const { unlinkSync } = await import('node:fs');
    try { unlinkSync(tmpEntry); } catch { /* ignore */ }
  }
  console.log(`Built ${outfile} (${(statSync(outfile).size / 1024).toFixed(1)} KB)`);
}

// --- Zero-External-Request Inline Runtimes for Claude Artifacts (Strict CSP) ---
const CLAUDE_EXTRA_CSS = `
.sketchpad.sp-cc-off .sp-say { display: none; }
.sketchpad.sp-cc-off .sp-mid { display: flex; align-items: center; }
.sketchpad.sp-cc-off .sp-dots { flex: 1; }
.sp-btn.sp-active { color: var(--sp-blue); background: #2f5fc414; }
.sp-btn.sp-cc svg { width: 22px; height: 22px; }
.sp-popout {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 12px;
  margin-left: 2px;
  border-radius: 999px;
  background: #eef3fd;
  color: var(--sp-blue);
  border: 1px solid #2f5fc433;
  font: 600 13px/1 system-ui, -apple-system, 'Segoe UI', sans-serif;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
.sp-popout:hover { background: #dfeafe; }
@media (max-width: 480px) {
  .sp-btn { width: 38px; height: 38px; }
  .sp-popout { height: 34px; padding: 0 9px; font-size: 12px; }
}
`;

async function buildClaudeBundle({ mode, outfile }) {
  const is2d = mode === '2d';
  const imports = is2d
    ? `import { compileDrawing, withParts } from '../kits/2d/kit.ts';\nimport { mountSketchpad } from '../player/sketchpad.js';`
    : `import { cleanScene, refusal, runnable } from '../kits/3d/brief3d.ts';\nimport { mountSketchpad } from '../player/sketchpad.js';`;

  const modeConstants = is2d
    ? `const PENCIL_CSS = ${JSON.stringify(sketchpadCss + '\n' + CLAUDE_EXTRA_CSS)};`
    : `const PENCIL_CSS = ${JSON.stringify(sketchpadCss + '\n' + CLAUDE_EXTRA_CSS)};
const KIT3D_JS = ${JSON.stringify(kit3dJs)};
const FRAME_HTML = ${JSON.stringify(frameHtml)};
const EMBEDDED_THREE = ${JSON.stringify(threeJs)};`;

  const modeCompiler = is2d
    ? `
function prepareSvgInBrowser(scene) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-12000px;top:0;width:1600px;height:900px;overflow:hidden;pointer-events:none;background:#fbf8ef;';
  const board = document.createElement('div');
  board.className = 'board drawing';
  board.style.cssText = 'position:relative;width:1600px;height:900px;';
  host.append(board);
  document.body.append(host);
  try {
    const NS = 'http://www.w3.org/2000/svg';
    const W = 1600, H = 900;
    const OVERLAY = false;
    const LESSON = { scenes: [scene] };
    const SHAPES = 'path,line,polyline,polygon,circle,ellipse,rect';
    const make = (name, attrs = {}) => { const el = document.createElementNS(NS, name); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };
    const estimate = (s) => Math.max(2.1, String(s || '').split(/\\s+/).length / 2.05 + 0.55);
    ${placeLabelsSrc}
    ${prepareSrc}
    const st = prepare(scene);
    return { svg: st.svg.outerHTML, duration: st.duration, facts: st.facts };
  } finally {
    host.remove();
  }
}

function tidySvg(svg, says) {
  return compileDrawing(svg, says).svg
    .replace(/<(script|style|image|img|use|foreignObject|iframe|a|defs|filter|animate|animateTransform|animateMotion|set|feImage|handler)\\b[\\s\\S]*?(<\\/\\1>|\\/>)/gi, '')
    .replace(/[\\s/](on\\w+|href|xlink:href|style|transform)\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, '');
}

function compileSingle(src, fallbackTitle, fallbackLang) {
  const clean = String(src || '').replace(/<\\\\\\/script/gi, '</script');
  const title = /<lesson[^>]*title="([^"]*)"/i.exec(clean)?.[1] || fallbackTitle || 'Lesson';
  const bodies = [...clean.matchAll(/<scene\\b[^>]*>([\\s\\S]*?)<\\/scene>/gi)].map((m) => m[1]);
  const drawn = [];
  const parts = [];
  for (const body of bodies) {
    const say = [...body.matchAll(/<say\\b[^>]*>([\\s\\S]*?)<\\/say>/gi)].map((m) => m[1].replace(/\\s+/g, ' ').trim()).filter(Boolean);
    const rawSvg = /<svg[\\s\\S]*(?:<\\/svg>|$)/i.exec(body)?.[0] || '';
    if (!say.length || !rawSvg) continue;
    const withP = withParts(rawSvg, drawn);
    drawn.push(withP);
    const compiled = tidySvg(withP, say.length);
    const prepared = prepareSvgInBrowser({ say, svg: compiled });
    parts.push({ kind: 'drawing', svg: prepared.svg, say, doubts: [], picture: '' });
  }
  if (!parts.length) throw new Error('No drawable <scene> found in 2D XML payload.');
  return { title, language: fallbackLang || 'en', parts };
}
`
    : `
const safeScript = (s) => String(s).replace(/<\\/script/gi, '<\\\\/script');

function unwrapModel3d(raw) {
  let code = String(raw || '')
    .replace(/<\\\\\\/script/gi, '</script')
    .replace(/[\\u200B-\\u200F\\u2060\\uFEFF]/g, '')
    .replace(/\\u00A0/g, ' ')
    .trim();
  const fenced = [...code.matchAll(/\\\`\\\`\\\`(?:js|javascript|ts|3d)?\\s*\\r?\\n([\\s\\S]*?)\\\`\\\`\\\`/gi)];
  const apiBlock = fenced.find((m) => /\\bapi\\.(?:steps|box|cylinder|sphere|cone|lathe|pipe|tube|group|callout)\\s*\\(/.test(m[1]));
  if (apiBlock) code = apiBlock[1].trim();
  else code = code.replace(/^\\\`\\\`\\\`\\w*\\s*\\r?\\n?/, '').replace(/\\r?\\n?\\\`\\\`\\\`\\s*$/, '').trim();
  code = code
    .replace(/[\\u201C\\u201D]/g, '"')
    .replace(/(?<![A-Za-z0-9])\\u2018|\\u2018(?![A-Za-z0-9])/g, "'")
    .replace(/(?<![A-Za-z0-9])\\u2019|\\u2019(?![A-Za-z0-9])/g, "'");
  const m = /^((?:\\s*(?:\\/\\/[^\\n]*\\n?|\\/\\*[\\s\\S]*?\\*\\/\\s*))*)\\s*(?:export\\s+(?:default\\s+)?)?(?:\\(\\s*)?(?:function(?:\\s+[a-zA-Z_$][\\w$]*)?\\s*\\(\\s*api\\s*\\)\\s*\\{|(?:(?:const|let|var)\\s+[a-zA-Z_$][\\w$]*\\s*=\\s*)?\\(?\\s*api\\s*\\)?\\s*=>\\s*\\{)/.exec(code);
  if (!m) return code;
  const openIdx = m[0].length - 1;
  let depth = 0, inStr = null, inLine = false, inBlock = false, endIdx = -1;
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i], nxt = code[i + 1] || '';
    if (inLine) { if (ch === '\\n') inLine = false; }
    else if (inBlock) { if (ch === '*' && nxt === '/') { inBlock = false; i++; } }
    else if (inStr) { if (ch === '\\\\') i++; else if (ch === inStr) inStr = null; }
    else {
      if (ch === '/' && nxt === '/') { inLine = true; i++; }
      else if (ch === '/' && nxt === '*') { inBlock = true; i++; }
      else if (ch === '"' || ch === "'" || ch === '\\\`') inStr = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { endIdx = i; break; } }
    }
  }
  if (endIdx < 0) return code;
  const prefix = m[1] || '';
  const body = code.slice(openIdx + 1, endIdx);
  let suffix = code.slice(endIdx + 1).trimStart();
  suffix = suffix.replace(/^\\)?\\s*(?:\\(\\s*api\\s*\\))?\\s*;?/, '').trim();
  return (prefix + '\\n' + body + (suffix ? '\\n' + suffix : '')).trim();
}

function extract3dSays(code) {
  const out = [];
  for (const m of String(code || '').matchAll(/\\bsay\\s*:\\s*(['"\`])((?:\\\\[\\s\\S]|(?!\\1)[\\s\\S])*)\\1/g)) {
    const s = m[2].replace(/\\\\(['"\`\\\\])/g, '$1').replace(/\\\\n/g, ' ').replace(/\\s+/g, ' ').trim();
    if (s) out.push(s);
  }
  return out;
}

function compileSingle(src, fallbackTitle, fallbackLang) {
  const unwrapped = unwrapModel3d(src);
  const code = runnable(cleanScene(unwrapped));
  const refused = refusal(code);
  if (refused) throw new Error(refused);
  const page = FRAME_HTML
    .replace('/*THREE*/', () => safeScript(EMBEDDED_THREE))
    .replace('/*KIT*/', () => safeScript(KIT3D_JS))
    .replace("'/*MODE*/'", () => "'play'")
    .replace('/*START*/0', () => '0')
    .replace('/*SCENE*/', () => safeScript(code));
  const commentTitle = /^\\/\\/\\s*TITLE:\\s*(.+)$/m.exec(unwrapped)?.[1]?.trim() || '';
  const says = extract3dSays(unwrapped);
  return {
    title: fallbackTitle || commentTitle || '3D Model',
    language: fallbackLang || 'en',
    parts: [{ kind: 'model', page, say: says.length ? says : ['Interactive 3D model.'], doubts: [], picture: '' }],
  };
}
`;

  const claudeEntry = `
${imports}

${modeConstants}

const CC_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M10.4 9.7a2.6 2.6 0 1 0 0 4.6M16.9 9.7a2.6 2.6 0 1 0 0 4.6"/></svg>';

function ensureStyles() {
  if (document.getElementById('pencil-claude-styles')) return;
  const st = document.createElement('style');
  st.id = 'pencil-claude-styles';
  st.textContent = PENCIL_CSS;
  document.head.append(st);
}

// Strict-CSP-safe voice controller: ZERO new Audio(), ZERO data:audio/wav, ZERO network fetch().
// Uses hardened window.speechSynthesis when available and silently falls back to a smooth WPM clock.
function createClaudeVoiceEngine() {
  let voices = [];
  let unlocked = false;
  const isChromium = typeof navigator !== 'undefined' && /Chrome|Chromium|Edg\\//i.test(navigator.userAgent || '') && !/Firefox/i.test(navigator.userAgent || '');

  const readVoices = () => {
    try {
      const list = window.speechSynthesis?.getVoices?.();
      if (Array.isArray(list) && list.length) voices = list;
    } catch { /* strict sandbox */ }
    return voices;
  };
  readVoices();
  try { window.speechSynthesis?.addEventListener?.('voiceschanged', readVoices); } catch { /* ignore */ }

  const norm = (t) => String(t || '').toLowerCase().replace(/_/g, '-').trim();
  const pickVoice = (list, lang) => {
    const tl = norm(lang), tb = tl.split('-')[0];
    let best = null, bestScore = -1;
    for (const v of list) {
      const vl = norm(v.lang);
      let s = -1;
      if (vl === tl) s = 8;
      else if (tb && vl.split('-')[0] === tb) s = 5;
      if (s < 0) continue;
      if (/natural|neural|premium|enhanced|online/i.test(v.name || '')) s += 3;
      if (/google/i.test(v.name || '')) s += 2;
      if (v.default) s += 1;
      if (s > bestScore) { bestScore = s; best = v; }
    }
    return best;
  };

  function createSilentClock(line, rate) {
    const began = performance.now();
    const longMs = Math.max(400, (line.slot * 920) / Math.max(0.25, rate || 1));
    return {
      kind: 'silent',
      said: () => Math.min(1, (performance.now() - began) / longMs),
      get over() { return performance.now() - began >= longMs; },
      stop() {},
    };
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    try {
      if (window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function') {
        readVoices();
        const u = new SpeechSynthesisUtterance('');
        u.volume = 0;
        window.speechSynthesis.speak(u);
      }
    } catch { /* ignore blocked speechSynthesis */ }
  }

  function speak(line, { heard = true, rate = 1, language = 'en' } = {}) {
    if (!heard) return createSilentClock(line, rate);
    const list = readVoices();
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function' || !list.length) {
      return createSilentClock(line, rate);
    }
    const voice = pickVoice(list, language);
    if (!voice) return createSilentClock(line, rate);

    let stopped = false, over = false, failed = null, began = 0, most = 0, keepAlive = null;
    let long = (line.slot * 780) / Math.max(0.25, rate || 1);
    const made = performance.now();
    const clearKa = () => { if (keepAlive) { clearInterval(keepAlive); keepAlive = null; } };
    const drop = () => { clearKa(); if (!failed) failed = createSilentClock(line, rate); };

    try {
      const u = new SpeechSynthesisUtterance(line.say);
      u.lang = voice.lang || language || 'en-US';
      u.voice = voice;
      u.rate = Math.max(0.5, Math.min(2, rate || 1));
      u.onstart = () => {
        began = performance.now();
        if (isChromium && !keepAlive) {
          keepAlive = setInterval(() => {
            if (stopped || over || failed) { clearKa(); return; }
            try { if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) { window.speechSynthesis.pause(); window.speechSynthesis.resume(); } }
            catch { clearKa(); }
          }, 10000);
        }
      };
      u.onend = () => { clearKa(); over = true; };
      u.onerror = (e) => { clearKa(); if (e?.error !== 'canceled' && e?.error !== 'interrupted') drop(); };
      u.onboundary = (e) => {
        const part = (e?.charIndex || 0) / Math.max(1, line.say.length);
        const gone = performance.now() - began;
        if (began && part > 0.12 && gone > 0) long = long * 0.4 + 0.6 * (gone / part);
      };
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      return createSilentClock(line, rate);
    }

    return {
      get kind() { return failed ? 'silent' : 'spoken'; },
      said: () => {
        if (failed) return failed.said();
        if (over) return 1;
        if (!began) { if (performance.now() - made > 2200) drop(); return 0; }
        most = Math.max(most, Math.min(0.985, (performance.now() - began) / Math.max(200, long)));
        return most;
      },
      get over() { return failed ? failed.over : (over || (began > 0 && performance.now() - began > line.slot * 3000 / Math.max(0.25, rate || 1) + 5000)); },
      stop() { stopped = true; clearKa(); try { window.speechSynthesis?.cancel?.(); } catch {} failed?.stop?.(); },
    };
  }

  return {
    unlock,
    speak,
    destroy() { try { window.speechSynthesis?.removeEventListener?.('voiceschanged', readVoices); } catch {} },
  };
}

function enhanceClaudePlayer(pad, host, { captions = 'on', shareUrl = '' } = {}) {
  const bar = pad.elements?.bar;
  let captionsOn = captions !== 'off';
  const applyCaptions = (on) => {
    captionsOn = Boolean(on);
    host.classList.toggle('sp-cc-off', !captionsOn);
    ccBtn?.classList.toggle('sp-active', captionsOn);
    ccBtn?.setAttribute('aria-pressed', String(captionsOn));
    ccBtn?.setAttribute('aria-label', captionsOn ? 'Hide captions' : 'Show captions');
    if (ccBtn) ccBtn.title = captionsOn ? 'Hide captions (CC)' : 'Show captions (CC)';
    pad.refit?.();
  };

  let ccBtn = null;
  if (bar) {
    ccBtn = document.createElement('button');
    ccBtn.type = 'button';
    ccBtn.className = 'sp-btn sp-cc';
    ccBtn.innerHTML = CC_ICON;
    ccBtn.onclick = () => applyCaptions(!captionsOn);
    bar.append(ccBtn);

    const popout = document.createElement('a');
    popout.className = 'sp-popout';
    popout.href = shareUrl || 'https://kushagarwal2910-lang.github.io/pencil/play/#paste';
    popout.target = '_blank';
    popout.rel = 'noopener noreferrer';
    popout.textContent = 'Voice & MP4 ↗';
    popout.title = 'Open in Pencil Player with Studio Neural Voice & MP4 Export';
    bar.append(popout);
  }
  applyCaptions(captionsOn);

  const paintPausedPreview = (fullFirst = false) => {
    try {
      const st = pad.state?.();
      if (!st || st.playing || st.at < 0) return;
      const line = pad.getLines?.()?.[st.at];
      const part = line?.part;
      if (part?.kind === 'drawing' && part.svg && part.length > 0) {
        const targetT = fullFirst && st.at === 0 ? part.length + 0.01 : Math.min(part.length + 0.01, line.from + line.slot);
        pad.paintAt?.(part.svg, targetT);
        const pen = part.svg.querySelector?.('[data-pen]');
        if (pen) pen.style.opacity = '0';
      }
    } catch { /* ignore */ }
  };
  paintPausedPreview(true);
  return { paintPausedPreview, setCaptions: applyCaptions, isCaptionsOn: () => captionsOn };
}

${modeCompiler}

async function mount(host, payload, options = {}) {
  ensureStyles();
  if (document.fonts?.ready) {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]).catch(() => {});
  }
  const voice = createClaudeVoiceEngine();
  let ext = null;
  const pad = mountSketchpad(host, {
    voiceEngine: voice,
    sound: options.sound !== false,
    onSentence: () => ext?.paintPausedPreview?.(false),
  });
  window.pad = pad;
  const src = typeof payload === 'string' ? payload : String(payload?.source || '');
  const title = typeof payload === 'object' ? (payload?.title || '') : '';
  const lang = typeof payload === 'object' ? (payload?.language || 'en') : 'en';
  const lesson = compileSingle(src, title, lang);
  pad.load(lesson);
  ext = enhanceClaudePlayer(pad, host, {
    captions: options.captions || 'on',
    shareUrl: options.shareUrl || '',
  });
  if (lesson.title) document.title = lesson.title + ' — Pencil';
  return { pad, enhancements: ext, lessons: [lesson] };
}

async function mountFromElement(hostOrSel, srcOrSel, options = {}) {
  const host = typeof hostOrSel === 'string' ? document.querySelector(hostOrSel) : hostOrSel;
  const srcEl = typeof srcOrSel === 'string' ? document.querySelector(srcOrSel) : srcOrSel;
  if (!host || !srcEl) throw new Error('Could not find lesson host or source element.');
  const title = srcEl.getAttribute('data-title') || '';
  const language = srcEl.getAttribute('data-lang') || document.documentElement.lang || 'en';
  const captions = srcEl.getAttribute('data-captions') || options.captions || 'on';
  const shareUrl = srcEl.getAttribute('data-share-url') || options.shareUrl || '';
  return mount(host, { title, language, source: srcEl.textContent || '' }, { ...options, captions, shareUrl });
}

window.PencilClaudeRuntime = { version: '2.5.0', mode: ${JSON.stringify(mode)}, mount, mountFromElement };
window.PencilRuntime = window.PencilClaudeRuntime;
`;

  const tmpEntry = resolve(dist, `.entry-claude-${mode}.mjs`);
  writeFileSync(tmpEntry, claudeEntry);
  try {
    await build({
      entryPoints: [tmpEntry],
      bundle: true,
      minify: true,
      format: 'iife',
      outfile,
      target: 'es2022',
      legalComments: 'none',
    });
  } finally {
    const { unlinkSync } = await import('node:fs');
    try { unlinkSync(tmpEntry); } catch { /* ignore */ }
  }
  console.log(`Built ${outfile} (${(statSync(outfile).size / 1024).toFixed(1)} KB)`);
}

await buildBrowserBundle({ full: false, outfile: resolve(dist, 'pencil-browser-runtime.min.js') });
await buildBrowserBundle({ full: true, outfile: resolve(dist, 'pencil-browser-runtime-full.min.js') });
await buildClaudeBundle({ mode: '2d', outfile: resolve(dist, 'pencil-claude-2d.min.js') });
await buildClaudeBundle({ mode: '3d', outfile: resolve(dist, 'pencil-claude-3d.min.js') });

// Self-host the full offline 2D+3D runtime inside docs/ so GitHub Pages needs zero external CDNs.
const { copyFileSync } = await import('node:fs');
const docsDir = resolve(root, 'docs');
mkdirSync(docsDir, { recursive: true });
copyFileSync(resolve(dist, 'pencil-browser-runtime-full.min.js'), resolve(docsDir, 'pencil-browser-runtime-full.min.js'));
console.log(`Copied full runtime to ${resolve(docsDir, 'pencil-browser-runtime-full.min.js')}`);

// --- Node 18+-compatible pre-bundled CLI (skips TypeScript stripping requirement) ---
await build({
  entryPoints: [resolve(root, 'scripts/sketchpad.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: resolve(dist, 'sketchpad-cli.mjs'),
  target: 'node18',
  external: ['pdfjs-dist', 'edge-tts-universal', 'youtubei.js', 'mediabunny', 'esbuild'],
  banner: {
    js: `import { createRequire as __pencilCreateReq } from 'node:module'; const require = __pencilCreateReq(import.meta.url);`,
  },
});
console.log(`Built ${resolve(dist, 'sketchpad-cli.mjs')} (${(statSync(resolve(dist, 'sketchpad-cli.mjs')).size / 1024).toFixed(1)} KB)`);
