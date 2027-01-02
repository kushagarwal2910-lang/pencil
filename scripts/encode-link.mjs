#!/usr/bin/env node
/**
 * Zero-dependency Node.js #v1 URL Hash Encoder for Pencil.
 * Byte-for-byte compatible with scripts/encode_link.py and docs/play/index.html.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { extractDefinedParts, unwrapModel3d, verifyLessonSource } from './static-qa.mjs';

export const DEFAULT_BASE_URL = 'https://kushagarwal2910-lang.github.io/pencil/play/';
// Strictly under 4,500 chars total URL so mobile chat Markdown parsers never clip links.
export const DEFAULT_MAX_COMPRESSED_BYTES = 3250;

export function deflateRawB64Url(text) {
  const raw = Buffer.from(String(text || ''), 'utf8');
  const buf = deflateRawSync(raw, { level: 9 });
  const b64 = buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const check = inflateRawSync(Buffer.from(padded, 'base64'));
  if (!check.equals(raw)) throw new Error('Roundtrip deflate/base64url verification failed');
  return { b64, bytes: buf.length };
}

export function sanitizeLang(lang = 'en') {
  return String(lang || 'en').replace(/[^a-zA-Z0-9-]/g, '').toLowerCase() || 'en';
}

export function encodeOpts({ captions = 'on', voice = 'on' } = {}) {
  const cc = ['off', '0', 'false', 'no'].includes(String(captions).toLowerCase()) ? '0' : '1';
  const v = ['off', 'none', '0', 'false', 'no'].includes(String(voice).toLowerCase()) ? '0' : '1';
  return `cc${cc}v${v}`;
}

function extractPartDefsMap(xml) {
  const map = new Map();
  for (const m of String(xml || '').matchAll(/<(part|symbol)\b[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/\1>/gi)) {
    map.set(m[2], m[0]);
  }
  return map;
}

function injectBorrowedParts(sceneXml, partDefs) {
  if (!partDefs.size || !/<(?:put|use|net)\b/i.test(sceneXml)) return sceneXml;
  const borrowed = [];
  for (let pass = 0; pass < 5; pass++) {
    const text = sceneXml + borrowed.join('\n');
    let added = false;
    for (const [pid, pxml] of partDefs.entries()) {
      const esc = pid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const already = new RegExp(`<(?:part|symbol)\\b[^>]*\\bid\\s*=\\s*["']${esc}["']`, 'i').test(text);
      const used = new RegExp(`(?:part|href)\\s*=\\s*["']#?${esc}["']|[:;"\\s]${esc}[;"@]`).test(text);
      if (used && !already && !borrowed.includes(pxml)) {
        borrowed.push(pxml);
        added = true;
      }
    }
    if (!added) break;
  }
  if (!borrowed.length) return sceneXml;
  return sceneXml.replace(/<svg\b[^>]*>/i, (tag) => `${tag}\n${borrowed.join('\n')}\n`);
}

function split2dIntoChunks(xml, title, partDefs, maxBytes) {
  const scenes = [...String(xml || '').matchAll(/<scene\b[^>]*>[\s\S]*?<\/scene>/gi)].map((m) => m[0]);
  if (scenes.length <= 1) return [{ kind: '2d', title, source: xml }];
  const allParts = new Map([...partDefs, ...extractPartDefsMap(xml)]);
  const chunks = [];
  let cur = [];
  let idx = 1;

  const wrap = (list, partNum) => {
    const label = scenes.length > list.length ? `${title} (Part ${partNum})` : title;
    const safeT = label.replace(/"/g, "'");
    const fixed = list.map((s) => injectBorrowedParts(s, allParts));
    return `<lesson title="${safeT}">\n${fixed.join('\n')}\n</lesson>`;
  };

  for (const sc of scenes) {
    const cand = [...cur, sc];
    const { bytes } = deflateRawB64Url(wrap(cand, idx));
    if (cur.length && bytes > maxBytes) {
      chunks.push({ kind: '2d', title: `${title} (Part ${idx})`, source: wrap(cur, idx) });
      idx++;
      cur = [sc];
    } else {
      cur = cand;
    }
  }
  if (cur.length) {
    chunks.push({ kind: '2d', title: chunks.length ? `${title} (Part ${idx})` : title, source: wrap(cur, idx) });
  }
  return chunks;
}

function split3dIntoChunks(src, title, maxBytes) {
  const lines = String(src || '').split(/\r?\n/);
  if (lines.length <= 1) return [{ kind: '3d', title, source: src }];
  const chunks = [];
  let cur = [];
  let idx = 1;
  for (const ln of lines) {
    const cand = [...cur, ln].join('\n');
    const { bytes } = deflateRawB64Url(cand);
    if (cur.length && bytes > maxBytes) {
      chunks.push({ kind: '3d', title: `${title} (Part ${idx})`, source: cur.join('\n') });
      idx++;
      cur = [ln];
    } else {
      cur.push(ln);
    }
  }
  if (cur.length) {
    chunks.push({ kind: '3d', title: chunks.length ? `${title} (Part ${idx})` : title, source: cur.join('\n') });
  }
  return chunks;
}

export function encodeItems(items, {
  language = 'en',
  captions = 'on',
  voice = 'on',
  baseUrl = DEFAULT_BASE_URL,
  maxBytes = DEFAULT_MAX_COMPRESSED_BYTES,
  forceChained = false,
} = {}) {
  const lang = sanitizeLang(language);
  const opts = encodeOpts({ captions, voice });
  const base = baseUrl.replace(/\/+$/, '') + '/';

  if (!forceChained) {
    if (items.length === 1) {
      const mode = items[0].kind;
      let src = items[0].source;
      if (mode === '3d' && items[0].title && !/^\/\/\s*TITLE:/m.test(src)) {
        src = `// TITLE: ${items[0].title}\n${src}`;
      }
      const { b64, bytes } = deflateRawB64Url(src);
      const url = `${base}#v1.${mode}.${lang}.${opts}.${b64}`;
      if (bytes <= maxBytes && url.length <= 4500) {
        return {
          chained: false,
          lessonId: null,
          mode,
          totalBytes: bytes,
          links: [{ index: 1, total: 1, title: items[0].title, mode, url, compressedBytes: bytes, urlLength: url.length }],
        };
      }
    } else {
      const bundleJson = JSON.stringify(items);
      const { b64, bytes } = deflateRawB64Url(bundleJson);
      const url = `${base}#v1.bundle.${lang}.${opts}.${b64}`;
      if (bytes <= maxBytes && url.length <= 4500) {
        return {
          chained: false,
          lessonId: null,
          mode: 'bundle',
          totalBytes: bytes,
          links: [{ index: 1, total: 1, title: items[0].title, mode: 'bundle', url, compressedBytes: bytes, urlLength: url.length }],
        };
      }
    }
  }

  // Unlimited Multi-Chapter Chained Mode (2D scene split + 3D statement/newline split).
  const partDefs = new Map();
  const expanded = [];
  for (const item of items) {
    if (item.kind === '2d') {
      for (const [k, v] of extractPartDefsMap(item.source)) partDefs.set(k, v);
      const src = injectBorrowedParts(item.source, partDefs);
      const { bytes } = deflateRawB64Url(src);
      if (bytes <= maxBytes) expanded.push({ ...item, source: src });
      else expanded.push(...split2dIntoChunks(src, item.title, partDefs, maxBytes));
    } else {
      let src = item.source;
      if (item.title && !/^\/\/\s*TITLE:/m.test(src)) src = `// TITLE: ${item.title}\n${src}`;
      const { bytes } = deflateRawB64Url(src);
      if (bytes <= maxBytes) expanded.push({ ...item, source: src });
      else expanded.push(...split3dIntoChunks(src, item.title, maxBytes));
    }
  }

  const seed = expanded.map((x) => `${x.title}:${x.source.length}`).join('|');
  const lessonId = createHash('sha256').update(seed).digest('hex').slice(0, 8);
  const total = expanded.length;
  let totalBytes = 0;
  const links = expanded.map((ch, i) => {
    const { b64, bytes } = deflateRawB64Url(ch.source);
    totalBytes += bytes;
    const url = `${base}#v1.part.${lessonId}.${i + 1}.${total}.${ch.kind}.${lang}.${opts}.${b64}`;
    return {
      index: i + 1,
      total,
      title: ch.title,
      mode: ch.kind,
      url,
      compressedBytes: bytes,
      urlLength: url.length,
    };
  });

  return { chained: true, lessonId, mode: 'part', totalBytes, links };
}

export function encodeFilesToLinks(filePaths, options = {}) {
  const items = [];
  const accumulatedParts = new Set();
  const qaReports = [];
  const lang = sanitizeLang(options.language || 'en');

  for (const fp of filePaths) {
    const raw = readFileSync(resolve(fp), 'utf8');
    const name = basename(fp);
    const qa = verifyLessonSource(raw, name, accumulatedParts);
    qaReports.push({ file: name, ...qa });
    let source = raw;
    let itemTitle = '';
    if (qa.kind === '2d') {
      for (const p of extractDefinedParts(raw)) accumulatedParts.add(p);
      itemTitle = /<lesson[^>]*title="([^"]*)"/i.exec(raw)?.[1] || '';
    } else {
      source = unwrapModel3d(raw).code;
    }
    itemTitle = itemTitle || name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    items.push({ kind: qa.kind, title: itemTitle, language: lang, source });
  }
  if (options.title && items.length === 1) items[0].title = options.title;

  const result = encodeItems(items, options);
  if (options.bundleOut) {
    const out = resolve(options.bundleOut);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({
      format: 'pencil-bundle-v1',
      lessonId: result.lessonId,
      language: lang,
      captions: options.captions || 'on',
      voice: options.voice || 'on',
      items,
    }, null, 2));
    result.bundlePath = out;
  }
  return { ...result, items, qaReports, qaPass: qaReports.every((r) => r.pass) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const files = [];
  const opt = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--title') opt.title = args[++i];
    else if (a === '--language') opt.language = args[++i];
    else if (a === '--captions') opt.captions = args[++i];
    else if (a === '--voice') opt.voice = args[++i];
    else if (a === '--base-url') opt.baseUrl = args[++i];
    else if (a === '--max-bytes') opt.maxBytes = Number(args[++i]);
    else if (a === '--bundle-out') opt.bundleOut = args[++i];
    else if (a === '--force-chained') opt.forceChained = true;
    else if (a === '--skip-qa') opt.skipQa = true;
    else if (a === '--json') opt.json = true;
    else if (!a.startsWith('-')) files.push(a);
  }
  if (!files.length) {
    console.error('Usage: node scripts/encode-link.mjs <lesson.xml|model.js> [...] [--language en] [--title "..."] [--captions on|off] [--voice on|off]');
    process.exit(1);
  }
  const res = encodeFilesToLinks(files, opt);
  if (opt.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    for (const r of res.qaReports) {
      console.log(`Static QA (${r.file}, ${r.kind}): ${r.pass ? 'PASS' : 'FAIL'} — ${r.errors.length} error(s), ${r.warnings.length} warning(s)`);
      for (const e of r.errors) console.log(`  ERROR ${e.scene ? `[scene ${e.scene}] ` : ''}[${e.code}] ${e.message}`);
      for (const w of r.warnings) console.log(`  WARN  ${w.scene ? `[scene ${w.scene}] ` : ''}[${w.code}] ${w.message}`);
    }
    if (!res.chained) {
      const lk = res.links[0];
      console.log(`\nLINK (${lk.compressedBytes} B compressed, ${lk.urlLength} chars):`);
      console.log(`[▶ Open Interactive Pencil Lesson](${lk.url})`);
    } else {
      console.log(`\nCHAINED LESSON (${res.links.length} chapters, lessonId=${res.lessonId}, ${res.totalBytes} B total compressed):`);
      for (const lk of res.links) console.log(`- [▶ Chapter ${lk.index}/${lk.total}: ${lk.title}](${lk.url})  (${lk.compressedBytes} B)`);
    }
    if (res.bundlePath) console.log(`BUNDLE: ${res.bundlePath}`);
  }
  if (!res.qaPass && !opt.skipQa) process.exit(1);
}
