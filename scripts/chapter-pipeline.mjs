#!/usr/bin/env node
/**
 * Unlimited Long-Form Resumable Chapter-Loop Pipeline.
 *
 * Commands (invoked via scripts/sketchpad.mjs):
 *   plan <source...> --project <dir> [--notes brief.md] [--language en] [--chapter-minutes 8] [--max-chars 9000]
 *   build-chapter <n|--next> --project <dir> --input <ch.xml|model.js> [--tts auto|neural|browser|none]
 *   status --project <dir>
 *   stitch --project <dir> --out lesson.html [--captions on|off]
 *
 * Persists:
 *   <dir>/project_manifest.json   (resumable status per chapter)
 *   <dir>/chapters.json           (non-overlapping segmented chapters + timestamps/pages)
 *   <dir>/visual_bible.json       (shared palette, entity registry, reusable <part> library)
 *   <dir>/chapters/ch_XX.compiled.json  (atomic per-chapter output, parallel-subagent safe)
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { formatTimestamp, ingestSources } from './ingest.mjs';
import { unwrapModel3d } from './static-qa.mjs';
import { check2dTimingSync, check3dTimingSync } from './timing-qa.mjs';

const PALETTE = ['f-blue', 'f-orange', 'f-green', 'f-red', 'f-purple', 'f-yellow', 'f-brown', 'f-pink', 'f-grey'];
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'where', 'what', 'which', 'how', 'why', 'are', 'was', 'were', 'have', 'has', 'had', 'not', 'but', 'can', 'will', 'all', 'one', 'two', 'three', 'more', 'most', 'very', 'about', 'then', 'than', 'also', 'each', 'only', 'some', 'such', 'over', 'after', 'before', 'between', 'through']);

function writeJsonAtomic(path, data) {
  const tmp = `${path}.${process.pid}.tmp`;
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, path);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function extractRecurringTerms(chapters, limit = 16) {
  const counts = new Map();
  for (const ch of chapters) {
    const seen = new Set();
    for (const m of String(ch.text || '').matchAll(/\b([A-Z][a-zA-Z]{2,}|[a-z]{5,})\b/g)) {
      const w = m[1].toLowerCase();
      if (STOP.has(w)) continue;
      if (!seen.has(w)) {
        seen.add(w);
        counts.set(w, (counts.get(w) || 0) + 1);
      }
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c >= 2 || chapters.length === 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term], idx) => ({ term, color: PALETTE[idx % PALETTE.length] }));
}

function segmentIntoChapters(items, { chapterMinutes = 8, maxChars = 9000 } = {}) {
  const chapters = [];
  const winMs = Math.max(60000, chapterMinutes * 60 * 1000);

  for (const item of items) {
    if (item.kind === 'error' || !item.parts?.length) continue;

    if (item.kind === 'youtube') {
      // Use native YouTube chapter markers if present, else group by time window.
      if (item.chapters?.length >= 2) {
        item.chapters.forEach((c, idx) => {
          const endMs = item.chapters[idx + 1]?.startMs ?? Infinity;
          const segs = item.segments.filter((s) => s.startMs >= c.startMs && s.startMs < endMs);
          if (!segs.length) return;
          const lastMs = segs.at(-1).startMs + (segs.at(-1).durationMs || 0);
          chapters.push({
            id: chapters.length + 1,
            title: c.title,
            source: item.name,
            kind: 'youtube',
            range: `${formatTimestamp(c.startMs)}–${formatTimestamp(lastMs)}`,
            text: segs.map((s) => `[${formatTimestamp(s.startMs)}] ${s.text}`).join('\n'),
            suggestedMode: /3d|model|anatomy|geometry|molecule|drone|engine|layer/i.test(c.title) ? '3d' : '2d',
            assets: [],
          });
        });
      } else {
        let bucket = [];
        let bucketStart = item.segments[0]?.startMs ?? 0;
        const flush = () => {
          if (!bucket.length) return;
          const last = bucket.at(-1);
          const range = `${formatTimestamp(bucketStart)}–${formatTimestamp(last.startMs + (last.durationMs || 0))}`;
          chapters.push({
            id: chapters.length + 1,
            title: `${item.name} (${range})`,
            source: item.name,
            kind: 'youtube',
            range,
            text: bucket.map((s) => `[${formatTimestamp(s.startMs)}] ${s.text}`).join('\n'),
            suggestedMode: '2d',
            assets: [],
          });
          bucket = [];
        };
        for (const s of item.segments) {
          if (bucket.length && (s.startMs - bucketStart >= winMs || bucket.reduce((a, b) => a + b.text.length, 0) > maxChars)) {
            flush();
            bucketStart = s.startMs;
          }
          bucket.push(s);
        }
        flush();
      }
      continue;
    }

    // Documents / PDFs / PPTX / Markdown / LLM-authored notes: group cleanly by headings or maxChars.
    let buf = [];
    let bufLen = 0;
    let firstWhere = item.parts[0].where;
    let lastWhere = firstWhere;
    const flushDoc = () => {
      if (!buf.length) return;
      const range = firstWhere === lastWhere ? firstWhere : `${firstWhere}–${lastWhere}`;
      const title = /^section\s+\d+$/i.test(firstWhere)
        ? `${item.name} (${range})`
        : firstWhere.replace(/^#+\s*/, '');
      chapters.push({
        id: chapters.length + 1,
        title,
        source: item.name,
        kind: item.kind,
        range,
        text: buf.join('\n\n'),
        suggestedMode: /3d|model|anatomy|drone|cutaway|layer|sphere|orbit/i.test(title) ? '3d' : '2d',
        assets: item.assets || [],
      });
      buf = [];
      bufLen = 0;
    };

    for (const p of item.parts) {
      const len = p.text.length;
      const isHeadingBreak = item.kind === 'text' && p.where && !/^section\s+\d+$/i.test(p.where) && buf.length > 0;
      if (buf.length && (isHeadingBreak || bufLen + len > maxChars)) {
        flushDoc();
        firstWhere = p.where;
      }
      if (!buf.length) firstWhere = p.where;
      lastWhere = p.where;
      buf.push(`[${p.where}]\n${p.text}`);
      bufLen += len;
    }
    flushDoc();
  }
  return chapters;
}

export async function planProject({ sources = [], notesPath = '', projectDir, language = 'en', chapterMinutes = 8, maxChars = 9000, title = '', page } = {}) {
  const dir = resolve(projectDir);
  const assetsDir = join(dir, 'assets');
  mkdirSync(join(dir, 'chapters'), { recursive: true });

  const allInputs = [...sources];
  if (notesPath && existsSync(notesPath)) allInputs.unshift(notesPath);
  if (!allInputs.length) throw new Error('plan requires at least one source or --notes file.');

  const ingested = await ingestSources(allInputs, { assetsDir, page });
  const errors = ingested.filter((i) => i.kind === 'error');
  const chapters = segmentIntoChapters(ingested, { chapterMinutes, maxChars });
  if (!chapters.length) {
    throw new Error(`No readable chapters extracted.${errors.length ? ' Errors: ' + errors.map((e) => e.error).join('; ') : ''}`);
  }

  const entities = extractRecurringTerms(chapters);
  const visualBible = {
    version: 1,
    language,
    style: 'Keep shapes, labels, and color assignments identical across every chapter.',
    entities,
    parts: {},
  };

  const manifest = {
    version: 1,
    title: title || ingested.find((i) => i.kind !== 'error')?.name || 'Multi-Chapter Lesson',
    language,
    createdAt: new Date().toISOString(),
    sources: ingested.map((i) => ({ name: i.name, kind: i.kind, url: i.url, path: i.path, error: i.error })),
    totalChapters: chapters.length,
    chapters: chapters.map((c) => ({ id: c.id, title: c.title, range: c.range, status: 'pending', suggestedMode: c.suggestedMode, qaPass: null })),
  };

  writeJsonAtomic(join(dir, 'project_manifest.json'), manifest);
  writeJsonAtomic(join(dir, 'chapters.json'), chapters);
  writeJsonAtomic(join(dir, 'visual_bible.json'), visualBible);
  return { dir, manifest, chapters, visualBible, errors };
}

export async function buildChapter({ projectDir, chapterRef, inputPath, language, tts = 'auto', browser } = {}) {
  const dir = resolve(projectDir);
  const manifestPath = join(dir, 'project_manifest.json');
  const biblePath = join(dir, 'visual_bible.json');
  if (!existsSync(manifestPath)) throw new Error(`No project_manifest.json in ${dir}. Run "plan" first.`);
  const manifest = readJson(manifestPath);
  const bible = existsSync(biblePath) ? readJson(biblePath) : { version: 1, language: manifest.language, entities: [], parts: {} };

  let chEntry;
  if (chapterRef === '--next' || chapterRef === 'next') {
    chEntry = manifest.chapters.find((c) => c.status !== 'qa_passed' && c.status !== 'built');
    if (!chEntry) return { done: true, message: 'All chapters are already built.' };
  } else {
    const id = Number(chapterRef);
    chEntry = manifest.chapters.find((c) => c.id === id);
    if (!chEntry) throw new Error(`Chapter ${chapterRef} not found in manifest (1..${manifest.totalChapters}).`);
  }

  const raw = readFileSync(resolve(inputPath), 'utf8');
  const lang = language || manifest.language || 'en';
  const is3d = extname(inputPath).toLowerCase() === '.js' || (!/<(scene|svg|say)\b/i.test(raw) && /api\.steps\s*\(/.test(raw));
  const { checkDocument, sceneOf } = await import('../kits/2d/draw.ts');
  const { cleanScene } = await import('../kits/3d/brief3d.ts');
  const { modelPage } = await import('../kits/3d/page3d.ts');

  const parts = [];
  const timingReports = [];
  const earlierPartsXml = Object.values(bible.parts || {});
  let chapterTitle = chEntry.title;

  if (!is3d) {
    chapterTitle = /<lesson[^>]*title="([^"]*)"/.exec(raw)?.[1] || chEntry.title;
    // Record any newly defined <part id="..."> into visual_bible.json for future chapters.
    for (const m of raw.matchAll(/<(part|symbol)\b[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/\1>/gi)) {
      bible.parts[m[2]] = m[0];
    }
    const bodies = [...raw.matchAll(/<scene\b[^>]*>([\s\S]*?)<\/scene>/gi)].map((m) => m[1]);
    if (!bodies.length) throw new Error(`Chapter file ${basename(inputPath)} contains no <scene>...</scene>.`);
    const drawn = [...earlierPartsXml];
    const scenes = bodies.map((b) => { const s = sceneOf(b, drawn); drawn.push(s.source); return s; });
    for (const [i, sc] of scenes.entries()) {
      const r = await browser.inspect(checkDocument(sc));
      if (!r.shots[0] || !r.says[1]) throw new Error(`Chapter ${chEntry.id} scene ${i + 1} failed to render: ${r.problem || 'empty'}`);
      const timing = check2dTimingSync({ say: sc.say, source: sc.source, preparedSvg: r.says[1] });
      timingReports.push({ scene: i + 1, ...timing });
      parts.push({ kind: 'drawing', svg: r.says[1], say: sc.say, doubts: [], picture: '' });
    }
  } else {
    const code = cleanScene(unwrapModel3d(raw).code);
    const r = await browser.inspect(modelPage(code, 'check'));
    if (r.problem || !r.shots.length) throw new Error(`Chapter ${chEntry.id} 3D model failed: ${r.problem || 'empty'}`);
    timingReports.push({ scene: 1, ...check3dTimingSync({ code, says: r.says }) });
    parts.push({ kind: 'model', page: modelPage(code), say: r.says, doubts: [], picture: r.shots[0].toString('base64') });
  }

  // Optional Layer 1 pre-baked neural TTS.
  if (tts === 'neural' || tts === 'auto') {
    const { synthesizePartSounds } = await import('../src/neural-tts.ts');
    for (const p of parts) {
      const sounds = await synthesizePartSounds(p.say, lang, { onWarn: (m) => console.log(`   ${m}`) });
      if (sounds.some(Boolean)) p.sounds = sounds;
    }
  }

  const qaPass = timingReports.every((t) => t.pass);
  const padId = String(chEntry.id).padStart(2, '0');
  const compiled = { id: chEntry.id, title: chapterTitle, language: lang, parts, timingReports, qaPass, builtAt: new Date().toISOString() };
  writeJsonAtomic(join(dir, 'chapters', `ch_${padId}.compiled.json`), compiled);
  writeJsonAtomic(join(dir, 'chapters', `ch_${padId}.status.json`), { id: chEntry.id, status: qaPass ? 'qa_passed' : 'built', qaPass, builtAt: compiled.builtAt });

  // Merge status back into manifest + save updated visual bible.
  chEntry.title = chapterTitle;
  chEntry.status = qaPass ? 'qa_passed' : 'built';
  chEntry.qaPass = qaPass;
  writeJsonAtomic(manifestPath, manifest);
  writeJsonAtomic(biblePath, bible);

  return { done: false, chapter: chEntry, qaPass, timingReports, compiledPath: join(dir, 'chapters', `ch_${padId}.compiled.json`) };
}

export function getProjectStatus(projectDir) {
  const dir = resolve(projectDir);
  const manifest = readJson(join(dir, 'project_manifest.json'));
  // Sync any parallel-subagent chapter status files if written independently.
  for (const ch of manifest.chapters) {
    const stPath = join(dir, 'chapters', `ch_${String(ch.id).padStart(2, '0')}.status.json`);
    if (existsSync(stPath)) {
      const st = readJson(stPath);
      ch.status = st.status;
      ch.qaPass = st.qaPass;
    }
  }
  const completed = manifest.chapters.filter((c) => c.status === 'qa_passed' || c.status === 'built').length;
  const next = manifest.chapters.find((c) => c.status !== 'qa_passed' && c.status !== 'built') || null;
  return { manifest, completed, total: manifest.totalChapters, next };
}

export async function stitchProject({ projectDir, outHtml, captions } = {}) {
  const dir = resolve(projectDir);
  const status = getProjectStatus(dir);
  const lessons = [];
  for (const ch of status.manifest.chapters) {
    const p = join(dir, 'chapters', `ch_${String(ch.id).padStart(2, '0')}.compiled.json`);
    if (!existsSync(p)) continue;
    const data = readJson(p);
    lessons.push({ title: data.title, language: data.language || status.manifest.language, parts: data.parts });
  }
  if (!lessons.length) throw new Error(`No built chapters found in ${dir}.`);
  const { lessonPage } = await import('../src/page.ts');
  const html = lessonPage(lessons, { captions });
  const target = resolve(outHtml);
  mkdirSync(resolve(target, '..'), { recursive: true });
  writeFileSync(target, html);
  return { path: target, chaptersStitched: lessons.length, totalChapters: status.total };
}
