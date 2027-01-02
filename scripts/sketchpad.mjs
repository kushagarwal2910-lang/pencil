#!/usr/bin/env node
// What an agent (or you) runs: see SKILL.md. `node scripts/sketchpad.mjs` alone prints the ways to use it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const HELP = `node scripts/sketchpad.mjs read <file or link> ... [--question "..."] [--out folder]
    Turns PDF, slides, Word, Excel, photographs, YouTube links, and web pages into text and pictures.

node scripts/sketchpad.mjs make <lesson.xml or model.js> ... --out lesson.html [--title "..."] [--language en]
    [--tts auto|neural|browser|none] [--tts-voice ...] [--tts-bitrate 24k] [--captions on|off]
    [--export-mp4 out.mp4] [--aspect 16:9|9:16] [--fps 30]
    Draws what you wrote, runs Timing-Sync QA, embeds pre-baked neural voice (default auto), writes lesson.html, and prints a shareable GitHub Pages #v1 link.

node scripts/sketchpad.mjs link <lesson.xml or model.js> ... [--title "..."] [--language en] [--captions on|off] [--voice on|off] [--bundle-out out.pencil]
    Encodes 2D/3D lesson(s) into 1-tap GitHub Pages #v1 instant-player link(s) (auto-splits long multi-chapter lessons).

node scripts/sketchpad.mjs plan <file, link, folder or YouTube> ... --project <dir> [--notes brief.md] [--language en] [--chapter-minutes 8]
    Ingests arbitrarily long videos/docs into resumable chapters.json + visual_bible.json + project_manifest.json.

node scripts/sketchpad.mjs build-chapter <n|--next> --project <dir> --input <chapter.xml|model.js> [--tts auto|neural|browser|none]
    Builds and QA-checks one chapter (resumable & parallel-subagent safe).

node scripts/sketchpad.mjs status --project <dir>
    Shows chapter-loop progress and next pending chapter.

node scripts/sketchpad.mjs stitch --project <dir> --out lesson.html [--captions on|off] [--export-mp4 out.mp4] [--aspect 16:9|9:16]
    Stitches all built chapters into one multi-chapter lesson.html (with optional MP4 export).

node scripts/sketchpad.mjs ask "question" [file or link] ... --out lesson.html [--view 2d|3d]
    Does everything by itself with the model named in .env.`;

const isBundled = import.meta.url.endsWith('sketchpad-cli.mjs');
const [major, minor] = process.versions.node.split('.').map(Number);
if (!isBundled && (major < 22 || (major === 22 && minor < 18))) {
  console.error(`Direct .ts execution needs Node 22.18+ (found ${process.versions.node}). Run dist/sketchpad-cli.mjs on Node 18+.`);
  process.exit(2);
}

const { values: opt, positionals: [what, ...rest] } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    question: { type: 'string' },
    title: { type: 'string' },
    language: { type: 'string' },
    view: { type: 'string' },
    tts: { type: 'string' },
    'tts-voice': { type: 'string' },
    'tts-bitrate': { type: 'string' },
    captions: { type: 'string' },
    'offline-tts': { type: 'string' },
    'export-mp4': { type: 'string' },
    aspect: { type: 'string' },
    fps: { type: 'string' },
    project: { type: 'string' },
    notes: { type: 'string' },
    input: { type: 'string' },
    'chapter-minutes': { type: 'string' },
    'max-chars': { type: 'string' },
    'base-url': { type: 'string' },
    'max-bytes': { type: 'string' },
    'bundle-out': { type: 'string' },
    voice: { type: 'string' },
    'skip-qa': { type: 'boolean' },
    'force-chained': { type: 'boolean' },
    json: { type: 'boolean' },
    next: { type: 'boolean' },
    help: { type: 'boolean' },
  },
});

const isLink = (s) => /^https?:\/\//i.test(s);
const fail = (text) => { console.error(text); process.exit(1); };
const VALID = ['read', 'make', 'link', 'ask', 'plan', 'build-chapter', 'status', 'stitch'];
if (opt.help || !VALID.includes(what) || (['read', 'make', 'link', 'ask', 'plan'].includes(what) && !rest.length && !opt.notes)) {
  console.log(HELP);
  process.exit(opt.help ? 0 : 1);
}

if (what === 'link') {
  for (const f of rest) if (!existsSync(f)) fail(`There is no file ${resolve(f)}`);
  const { encodeFilesToLinks } = await import('./encode-link.mjs');
  const res = encodeFilesToLinks(rest, {
    title: opt.title ?? '',
    language: opt.language ?? 'en',
    captions: opt.captions ?? 'on',
    voice: opt.voice ?? (opt.tts === 'none' ? 'off' : 'on'),
    baseUrl: opt['base-url'],
    maxBytes: opt['max-bytes'] ? Number(opt['max-bytes']) : undefined,
    bundleOut: opt['bundle-out'] ?? '',
    forceChained: Boolean(opt['force-chained']),
    skipQa: Boolean(opt['skip-qa']),
  });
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
      console.log(`\nSHARE LINK (${lk.compressedBytes} B compressed, ${lk.urlLength} chars):`);
      console.log(`[▶ Open Interactive Pencil Lesson](${lk.url})`);
    } else {
      console.log(`\nCHAINED LESSON LINKS (${res.links.length} chapters, lessonId=${res.lessonId}):`);
      for (const lk of res.links) console.log(`- [▶ Chapter ${lk.index}/${lk.total}: ${lk.title}](${lk.url})  (${lk.compressedBytes} B)`);
    }
    if (res.bundlePath) console.log(`BUNDLE: ${res.bundlePath}`);
  }
  process.exit(res.qaPass || opt['skip-qa'] ? 0 : 1);
}

if (what === 'plan') {
  const { planProject } = await import('./chapter-pipeline.mjs');
  const projectDir = opt.project ?? 'pencil-project';
  const res = await planProject({
    sources: rest,
    notesPath: opt.notes ?? '',
    projectDir,
    language: opt.language ?? 'en',
    chapterMinutes: Number(opt['chapter-minutes'] ?? '8') || 8,
    maxChars: Number(opt['max-chars'] ?? '9000') || 9000,
    title: opt.title ?? '',
  });
  console.log(`PLANNED: ${res.manifest.totalChapters} chapter(s) in ${res.dir}`);
  console.log(`  manifest: ${join(res.dir, 'project_manifest.json')}`);
  console.log(`  chapters: ${join(res.dir, 'chapters.json')}`);
  console.log(`  bible:    ${join(res.dir, 'visual_bible.json')}`);
  for (const ch of res.manifest.chapters) console.log(`  ${ch.id}. [${ch.suggestedMode}] ${ch.title} (${ch.range})`);
  for (const e of res.errors) console.log(`  SKIPPED (${e.name}): ${e.error}`);
  process.exit(0);
}

if (what === 'status') {
  const { getProjectStatus } = await import('./chapter-pipeline.mjs');
  const st = getProjectStatus(opt.project ?? 'pencil-project');
  console.log(`${st.manifest.title}: ${st.completed}/${st.total} chapters built`);
  for (const ch of st.manifest.chapters) {
    console.log(`  ${ch.id}. [${ch.status}] ${ch.title} (${ch.range})`);
  }
  if (st.next) console.log(`NEXT: chapter ${st.next.id} — ${st.next.title}`);
  process.exit(0);
}

if (what === 'stitch') {
  const { stitchProject } = await import('./chapter-pipeline.mjs');
  const out = resolve(opt.out ?? 'lesson.html');
  const res = await stitchProject({ projectDir: opt.project ?? 'pencil-project', outHtml: out, captions: opt.captions });
  console.log(`STITCHED: ${res.chaptersStitched}/${res.totalChapters} chapters -> ${res.path}`);
  if (opt['export-mp4']) {
    const { exportHtmlToMp4 } = await import('./cli-export-mp4.mjs');
    const mp4 = await exportHtmlToMp4(res.path, opt['export-mp4'], {
      aspect: opt.aspect ?? '16:9',
      fps: Number(opt.fps ?? '30') || 30,
      captions: opt.captions !== 'off',
      voice: opt.tts !== 'none',
    });
    console.log(`MP4: ${mp4.path} (${mp4.width}x${mp4.height}, ${mp4.frames} frames, audio=${mp4.hasAudio})`);
  }
  process.exit(0);
}

if (what === 'build-chapter') {
  if (!opt.input || !existsSync(opt.input)) fail(`Provide --input <chapter.xml|model.js>`);
  const { openInspector } = await import('../kits/2d/inspect.ts');
  const { buildChapter } = await import('./chapter-pipeline.mjs');
  const browser = await openInspector();
  try {
    const ref = opt.next ? '--next' : (rest[0] ?? '--next');
    const res = await buildChapter({
      projectDir: opt.project ?? 'pencil-project',
      chapterRef: ref,
      inputPath: opt.input,
      language: opt.language,
      tts: opt.tts ?? 'auto',
      browser,
    });
    if (res.done) { console.log(res.message); process.exit(0); }
    console.log(`BUILT Chapter ${res.chapter.id}: ${res.chapter.title} (timing QA: ${res.qaPass ? 'PASS' : 'WARNINGS/FAIL'})`);
    for (const rep of res.timingReports) {
      for (const e of rep.errors) console.log(`  TIMING ERROR [scene ${rep.scene}] [${e.code}] ${e.message}`);
      for (const w of rep.warnings) console.log(`  TIMING WARN  [scene ${rep.scene}] [${w.code}] ${w.message}`);
    }
    console.log(`  saved: ${res.compiledPath}`);
  } finally {
    await browser.close();
  }
  process.exit(0);
}

for (const f of what === 'ask' ? rest.slice(1) : rest) if (!isLink(f) && !existsSync(f)) fail(`There is no file ${resolve(f)}`);

const { openInspector } = await import('../kits/2d/inspect.ts');

if (what === 'read') {
  const { CannotRead, choose, readSource } = await import('../src/sources.ts');
  const browser = await openInspector();
  const got = [];
  try {
    for (const f of rest) {
      try { got.push(await readSource(isLink(f) ? { url: f } : { name: basename(f), data: readFileSync(f) }, { page: browser.page })); }
      catch (err) { if (!(err instanceof CannotRead)) throw err; console.log(`COULD NOT READ: ${err.message}`); process.exitCode = 1; }
    }
    const { text, pictures, left } = await choose(got, opt.question ?? '', { room: 60000 });
    if (text) console.log(text);
    for (const l of left) console.log(`\nLEFT OUT: ${l}. For unlimited full-document lessons, use "sketchpad.mjs plan" instead.`);
    if (pictures.length) {
      const folder = resolve(opt.out ?? 'sketchpad-material');
      mkdirSync(folder, { recursive: true });
      console.log('\nPICTURES to look at:');
      pictures.forEach((p, i) => { const file = join(folder, `${i + 1}.jpg`); writeFileSync(file, p.data); console.log(`${file}   ${p.where}`); });
    }
  } finally { await browser.close(); }
}

if (what === 'make') {
  const { checkDocument, sceneOf } = await import('../kits/2d/draw.ts');
  const { cleanScene } = await import('../kits/3d/brief3d.ts');
  const { modelPage } = await import('../kits/3d/page3d.ts');
  const { lessonPage } = await import('../src/page.ts');
  const { check2dTimingSync, check3dTimingSync } = await import('./timing-qa.mjs');
  const { unwrapModel3d } = await import('./static-qa.mjs');

  const out = resolve(opt.out ?? 'lesson.html');
  const sheets = out.replace(/\.html?$/i, '') + '-check';
  const ttsMode = (opt.tts ?? (process.env.SKETCHPAD_VOICE ? 'env' : 'auto')).toLowerCase();
  const browser = await openInspector();
  const lessons = [];
  const sharedDrawn = [];
  mkdirSync(sheets, { recursive: true });
  let broken = 0, n = 0;
  const say = (name, run, wrong) => {
    if (wrong) { broken++; console.log(`\n${name}: BROKEN. ${wrong}`); }
    else { const file = join(sheets, `${++n}.jpg`); writeFileSync(file, run.sheet ?? run.shots.at(-1)); console.log(`\n${name}: drawn. LOOK AT ${file}`); }
  };

  try {
    for (const f of rest) {
      const written = readFileSync(f, 'utf8');
      const parts = [];
      const lesson = { title: opt.title ?? '', language: opt.language ?? 'en', parts };
      lessons.push(lesson);

      if (extname(f).toLowerCase() !== '.js' && (/\.xml$/i.test(f) || /<(svg|scene|say)\b/i.test(written))) {
        lesson.title = opt.title ?? /<lesson[^>]*title="([^"]*)"/.exec(written)?.[1] ?? '';
        const bodies = [...written.matchAll(/<scene>([\s\S]*?)<\/scene>/g)].map((m) => m[1]);
        if (!bodies.length) { say(basename(f), null, 'It holds no <scene> ... </scene>. See references/draw-2d.md for the form.'); continue; }
        const scenes = bodies.map((b) => { const s = sceneOf(b, sharedDrawn); sharedDrawn.push(s.source); return s; });
        const results = await Promise.all(scenes.map((s) => (s.svg && s.say.length
          ? browser.inspect(checkDocument(s)).catch((e) => ({ shots: [], says: [], problem: e.message }))
          : { shots: [], says: [], problem: s.say.length ? 'it has no <svg>' : 'it has no <say>' })));
        for (const [i, r] of results.entries()) {
          const name = `${basename(f)}, scene ${i + 1}`;
          say(name, r, r.shots[0] && r.says[1] ? '' : r.problem || 'nothing was drawn');
          if (!r.shots[0] || !r.says[1]) continue;
          const facts = JSON.parse(r.says[0] || '{}');
          for (const [k, s] of scenes[i].say.entries()) console.log(`   ${k + 1}. ${s}`);
          if (facts.lostLabels) console.log(`   ${facts.lostLabels} label(s) found no room and are not shown.`);
          const timing = check2dTimingSync({ say: scenes[i].say, source: scenes[i].source, preparedSvg: r.says[1] });
          for (const e of timing.errors) console.log(`   TIMING ERROR [${e.code}]: ${e.message}`);
          for (const w of timing.warnings) console.log(`   TIMING WARN  [${w.code}]: ${w.message}`);
          parts.push({ kind: 'drawing', svg: r.says[1], say: scenes[i].say, doubts: [], picture: '' });
        }
      } else {
        const code = cleanScene(unwrapModel3d(written).code);
        let r;
        try { r = await browser.inspect(modelPage(code, 'check')); } catch (e) { r = { shots: [], says: [], problem: e.message }; }
        say(basename(f), r, r.problem || (r.shots.length ? '' : 'nothing was built'));
        if (r.problem || !r.shots.length) continue;
        for (const [k, s] of r.says.entries()) console.log(`   ${k + 1}. ${s}`);
        for (const note of (r.notes ?? []).slice(0, 8)) console.log(`   ${note}`);
        const timing = check3dTimingSync({ code, says: r.says });
        for (const e of timing.errors) console.log(`   TIMING ERROR [${e.code}]: ${e.message}`);
        for (const w of timing.warnings) console.log(`   TIMING WARN  [${w.code}]: ${w.message}`);
        parts.push({ kind: 'model', page: modelPage(code), say: r.says, doubts: [], picture: r.shots[0].toString('base64') });
      }
    }
  } finally { await browser.close(); }

  const ready = lessons.filter((l) => l.parts.length);
  if (!ready.length) fail('\nNothing could be drawn, so no page was made.');

  // --- 3-Layer Voice Build-Time Embedding (Layer 1) ---
  if (ttsMode === 'env' && process.env.SKETCHPAD_VOICE) {
    const { optionsFrom } = await import('../src/settings.ts');
    const { voice } = optionsFrom({ SKETCHPAD_MODEL: 'none', ...process.env });
    if (voice) {
      await Promise.all(ready.flatMap((l) => l.parts.map(async (p) => {
        p.sounds = await Promise.all(p.say.map((s) => voice(s, l.language).then(
          (v) => ({ type: v.type, data: v.data.toString('base64') }),
          (e) => { console.log(`   ${e.message}`); return null; },
        )));
      })));
    }
  } else if (ttsMode === 'auto' || ttsMode === 'neural') {
    const { synthesizePartSounds } = await import('../src/neural-tts.ts');
    for (const l of ready) {
      for (const [pi, p] of l.parts.entries()) {
        const sounds = await synthesizePartSounds(p.say, l.language, {
          voice: opt['tts-voice'],
          bitrate: opt['tts-bitrate'],
          onWarn: (msg) => console.log(`   ${msg}`),
        });
        const baked = sounds.filter(Boolean).length;
        if (baked > 0) {
          p.sounds = sounds;
          console.log(`   TTS: pre-baked ${baked}/${p.say.length} neural voice clip(s) for part ${pi + 1} (${l.language}).`);
        } else if (ttsMode === 'neural') {
          console.log(`   TTS WARN: neural synthesis unavailable for part ${pi + 1}; falling back to browser/silent voice clock.`);
        }
      }
    }
  } else if (ttsMode === 'none') {
    console.log('   TTS: disabled (--tts none). Using deterministic silent clock.');
  }

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, lessonPage(ready, {
    captions: opt.captions === 'off' ? 'off' : opt.captions === 'on' ? 'on' : undefined,
    offlineTts: opt['offline-tts'] === 'piper' ? 'piper' : 'none',
  }));
  console.log(`\nPAGE: ${out}${broken ? `   (${broken} part(s) are missing from it)` : ''}`);
  try {
    const { encodeFilesToLinks } = await import('./encode-link.mjs');
    const share = encodeFilesToLinks(rest, {
      title: opt.title ?? '',
      language: opt.language ?? 'en',
      captions: opt.captions ?? 'on',
      voice: ttsMode === 'none' ? 'off' : 'on',
      skipQa: true,
    });
    if (!share.chained) {
      console.log(`SHARE: [▶ Open Interactive Pencil Lesson](${share.links[0].url})`);
    } else {
      console.log(`SHARE (${share.links.length} chapters, lessonId=${share.lessonId}):`);
      for (const lk of share.links) console.log(`  - [▶ Chapter ${lk.index}/${lk.total}: ${lk.title}](${lk.url})`);
    }
  } catch { /* non-fatal */ }

  if (opt['export-mp4']) {
    const { exportHtmlToMp4 } = await import('./cli-export-mp4.mjs');
    const mp4 = await exportHtmlToMp4(out, opt['export-mp4'], {
      aspect: opt.aspect ?? '16:9',
      fps: Number(opt.fps ?? '30') || 30,
      captions: opt.captions !== 'off',
      voice: ttsMode !== 'none',
    });
    console.log(`MP4: ${mp4.path} (${mp4.width}x${mp4.height}, ${mp4.frames} frames, audio=${mp4.hasAudio})`);
  }
  if (broken) process.exitCode = 1;
}

if (what === 'ask') {
  const env = resolve(import.meta.dirname, '../.env');
  if (existsSync(env)) process.loadEnvFile(env);
  const { openSketchpad } = await import('../src/explain.ts');
  const { optionsFrom } = await import('../src/settings.ts');
  const { lessonPage } = await import('../src/page.ts');
  let options;
  try { options = optionsFrom(process.env); } catch (e) { fail(e.message); }
  const [question, ...more] = rest;
  const pad = await openSketchpad(options);
  const lesson = { title: '', language: 'en', parts: [] };
  const began = Date.now();
  let failed = '';
  try {
    await pad.explain(
      { question, view: opt.view, links: more.filter(isLink), files: more.filter((f) => !isLink(f)).map((f) => ({ name: basename(f), data: readFileSync(f) })) },
      (e) => {
        const at = `${((Date.now() - began) / 1000).toFixed(0)} s`;
        if (e.type === 'answer') { lesson.title = e.title; lesson.language = e.language; console.log(`${at}  ${e.text}`); }
        else if (e.type === 'scene') { lesson.parts.push(e.scene); console.log(`${at}  ${e.scene.kind} ${lesson.parts.length} is ready${e.scene.doubts.length ? `, but may be wrong: ${e.scene.doubts.join(' ')}` : ''}`); }
        else if (e.type === 'failed') failed = e.text;
        else console.log(`${at}  ${e.text ?? e.step ?? e.type}`);
      },
    );
  } finally { await pad.close(); }
  if (failed) fail(failed);
  if (lesson.parts.length) {
    const out = resolve(opt.out ?? 'lesson.html');
    writeFileSync(out, lessonPage(lesson, { captions: opt.captions === 'off' ? 'off' : opt.captions === 'on' ? 'on' : undefined }));
    console.log(`PAGE: ${out}`);
  }
}
