#!/usr/bin/env node
// What an agent (or you) runs: see SKILL.md. `node scripts/sketchpad.mjs` alone prints the ways to use it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const HELP = `node scripts/sketchpad.mjs read <file or link> ... [--question "..."] [--out folder]
    Turns PDF, slides, Word, Excel, photographs and web pages into text, printed here, and pictures, saved in the folder.

node scripts/sketchpad.mjs make <lesson.xml or model.js> ... --out lesson.html [--title "..."] [--language en]
    Draws what you wrote, saves a sheet of pictures of every scene for you to look at, and makes the finished page.

node scripts/sketchpad.mjs ask "question" [file or link] ... --out lesson.html [--view 2d|3d]
    Does everything by itself with the model named in .env.`;
const old = process.versions.node.split('.').map(Number); if (old[0] < 22 || (old[0] === 22 && old[1] < 18)) { console.error(`This needs Node 22.18 or newer; this is ${process.versions.node}.`); process.exit(2); }
const { values: opt, positionals: [what, ...rest] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, question: { type: 'string' }, title: { type: 'string' }, language: { type: 'string' }, view: { type: 'string' }, help: { type: 'boolean' } } });
const isLink = (s) => /^https?:\/\//i.test(s), fail = (text) => { console.error(text); process.exit(1); };
if (opt.help || !['read', 'make', 'ask'].includes(what) || !rest.length) { console.log(HELP); process.exit(opt.help ? 0 : 1); }
for (const f of what === 'ask' ? rest.slice(1) : rest) if (!isLink(f) && !existsSync(f)) fail(`There is no file ${resolve(f)}`);

const { openInspector } = await import('../kits/2d/inspect.ts');

if (what === 'read') {
  const { CannotRead, choose, readSource } = await import('../src/sources.ts'), browser = await openInspector(), got = [];
  try {
    for (const f of rest) try { got.push(await readSource(isLink(f) ? { url: f } : { name: basename(f), data: readFileSync(f) }, { page: browser.page })); } catch (err) { if (!(err instanceof CannotRead)) throw err; console.log(`COULD NOT READ: ${err.message}`); process.exitCode = 1; }
    const { text, pictures, left } = await choose(got, opt.question ?? '', { room: 60000 });
    if (text) console.log(text);
    for (const l of left) console.log(`\nLEFT OUT: ${l}. Run this again with --question to choose other pages.`);
    if (pictures.length) { const folder = resolve(opt.out ?? 'sketchpad-material'); mkdirSync(folder, { recursive: true }); console.log('\nPICTURES to look at:'); pictures.forEach((p, i) => { const file = join(folder, `${i + 1}.jpg`); writeFileSync(file, p.data); console.log(`${file}   ${p.where}`); }); }
  } finally { await browser.close(); }
}

if (what === 'make') {
  const { checkDocument, sceneOf } = await import('../kits/2d/draw.ts'), { cleanScene } = await import('../kits/3d/brief3d.ts'), { modelPage } = await import('../kits/3d/page3d.ts'), { lessonPage } = await import('../src/page.ts');
  const out = resolve(opt.out ?? 'lesson.html'), sheets = out.replace(/\.html?$/i, '') + '-check', browser = await openInspector(), lessons = []; mkdirSync(sheets, { recursive: true });
  let broken = 0, n = 0; const say = (name, run, wrong) => { if (wrong) { broken++; console.log(`\n${name}: BROKEN. ${wrong}`); } else { const file = join(sheets, `${++n}.jpg`); writeFileSync(file, run.sheet ?? run.shots.at(-1)); console.log(`\n${name}: drawn. LOOK AT ${file}`); } };
  try {
    for (const f of rest) {
      const written = readFileSync(f, 'utf8'), parts = [], lesson = { title: opt.title ?? '', language: opt.language ?? 'en', parts }; lessons.push(lesson);
      if (extname(f).toLowerCase() !== '.js' && (/\.xml$/i.test(f) || /<(svg|scene|say)\b/i.test(written))) {
        lesson.title = opt.title ?? /<lesson[^>]*title="([^"]*)"/.exec(written)?.[1] ?? '';
        const bodies = [...written.matchAll(/<scene>([\s\S]*?)<\/scene>/g)].map((m) => m[1]), drawn = [];
        if (!bodies.length) { say(basename(f), null, 'It holds no <scene> ... </scene>. See references/draw-2d.md for the form.'); continue; }
        const scenes = bodies.map((b) => { const s = sceneOf(b, drawn); drawn.push(s.source); return s; });
        for (const [i, r] of (await Promise.all(scenes.map((s) => (s.svg && s.say.length ? browser.inspect(checkDocument(s)).catch((e) => ({ shots: [], says: [], problem: e.message })) : { shots: [], says: [], problem: s.say.length ? 'it has no <svg>' : 'it has no <say>' })))).entries()) {
          const name = `${basename(f)}, scene ${i + 1}`; say(name, r, r.shots[0] && r.says[1] ? '' : r.problem || 'nothing was drawn'); if (!r.shots[0] || !r.says[1]) continue;
          const beats = new Set([...scenes[i].source.matchAll(/<beat\b[^>]*\bn="(\d+)"/g)].map((m) => +m[1])), silent = scenes[i].say.map((_, k) => k).filter((k) => !beats.has(k)), facts = JSON.parse(r.says[0] || '{}');
          for (const [k, s] of scenes[i].say.entries()) console.log(`   ${k + 1}. ${s}`);
          if (facts.lostLabels) console.log(`   ${facts.lostLabels} label(s) found no room and are not shown.`);
          if (silent.length) console.log(`   Nothing is drawn during sentence ${silent.map((k) => k + 1).join(', ')}: give it a <beat n="${silent[0]}">.`);
          parts.push({ kind: 'drawing', svg: r.says[1], say: scenes[i].say, doubts: [], picture: '' });
        }
      } else {
        const code = cleanScene(written); let r; try { r = await browser.inspect(modelPage(code, 'check')); } catch (e) { r = { shots: [], says: [], problem: e.message }; }
        say(basename(f), r, r.problem || (r.shots.length ? '' : 'nothing was built')); if (r.problem || !r.shots.length) continue;
        for (const [k, s] of r.says.entries()) console.log(`   ${k + 1}. ${s}`);
        for (const note of (r.notes ?? []).slice(0, 8)) console.log(`   ${note}`);
        parts.push({ kind: 'model', page: modelPage(code), say: r.says, doubts: [], picture: r.shots[0].toString('base64') });
      }
    }
  } finally { await browser.close(); }
  const ready = lessons.filter((l) => l.parts.length); if (!ready.length) fail('\nNothing could be drawn, so no page was made.');
  if (process.env.SKETCHPAD_VOICE) { const { optionsFrom } = await import('../src/settings.ts'), { voice } = optionsFrom({ SKETCHPAD_MODEL: 'none', ...process.env }); if (voice) await Promise.all(ready.flatMap((l) => l.parts.map(async (p) => { p.sounds = await Promise.all(p.say.map((s) => voice(s, l.language).then((v) => ({ type: v.type, data: v.data.toString('base64') }), (e) => { console.log(`   ${e.message}`); return null; }))); }))); }
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, lessonPage(ready)); console.log(`\nPAGE: ${out}${broken ? `   (${broken} part(s) are missing from it)` : ''}`); if (broken) process.exitCode = 1;
}

if (what === 'ask') {
  const env = resolve(import.meta.dirname, '../.env'); if (existsSync(env)) process.loadEnvFile(env);
  const { openSketchpad } = await import('../src/explain.ts'), { optionsFrom } = await import('../src/settings.ts'), { lessonPage } = await import('../src/page.ts'); let options; try { options = optionsFrom(process.env); } catch (e) { fail(e.message); }
  const [question, ...more] = rest, pad = await openSketchpad(options), lesson = { title: '', language: 'en', parts: [] }, began = Date.now(); let failed = '';
  try { await pad.explain({ question, view: opt.view, links: more.filter(isLink), files: more.filter((f) => !isLink(f)).map((f) => ({ name: basename(f), data: readFileSync(f) })) }, (e) => { const at = `${((Date.now() - began) / 1000).toFixed(0)} s`; if (e.type === 'answer') { lesson.title = e.title; lesson.language = e.language; console.log(`${at}  ${e.text}`); } else if (e.type === 'scene') { lesson.parts.push(e.scene); console.log(`${at}  ${e.scene.kind} ${lesson.parts.length} is ready${e.scene.doubts.length ? `, but may be wrong: ${e.scene.doubts.join(' ')}` : ''}`); } else if (e.type === 'failed') failed = e.text; else console.log(`${at}  ${e.text ?? e.step ?? e.type}`); }); } finally { await pad.close(); }
  if (failed) fail(failed); if (lesson.parts.length) { const out = resolve(opt.out ?? 'lesson.html'); writeFileSync(out, lessonPage(lesson)); console.log(`PAGE: ${out}`); }
}
