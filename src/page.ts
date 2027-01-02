/** A whole lesson as one web page in one file: it opens anywhere, with no server and no network. */
import { existsSync, readFileSync } from 'node:fs';
import type { DrawnPart, ModelPart } from './explain.ts';

export interface Lesson { title: string; language: string; parts: Array<DrawnPart | ModelPart> }
export interface PageOptions { captions?: 'on' | 'off'; offlineTts?: 'none' | 'piper' }

const read = (name: string) => readFileSync(new URL(`../player/${name}`, import.meta.url));
const stripExport = (js: string) => js.replace(/^export\s+/gm, '').replace(/<\/script/gi, '<\\/script');

/** One lesson, or several on one sheet (chapters), each on a row of its own. */
export function lessonPage(lesson: Lesson | Lesson[], pageOptions: PageOptions = {}): string {
  const all = Array.isArray(lesson) ? lesson : [lesson];
  const baseCss = read('sketchpad.css').toString('utf8').replace('./hand.woff2', () => `data:font/woff2;base64,${read('hand.woff2').toString('base64')}`);
  const extraCss = existsSync(new URL('../player/enhancements.css', import.meta.url)) ? read('enhancements.css').toString('utf8') : '';
  const js = stripExport(read('sketchpad.js').toString('utf8'));
  const voiceJs = stripExport(read('voice-engine.js').toString('utf8'));
  const mbJs = existsSync(new URL('../player/vendor/mediabunny.min.js', import.meta.url))
    ? read('vendor/mediabunny.min.js').toString('utf8').replace(/<\/script/gi, '<\\/script')
    : '';
  const exportAudioJs = existsSync(new URL('../player/export-audio.js', import.meta.url)) ? stripExport(read('export-audio.js').toString('utf8')) : '';
  const exportJs = stripExport(read('export-mp4.js').toString('utf8'));
  const enhanceJs = stripExport(read('enhancements.js').toString('utf8'));
  // A drawing needs no still of itself here: it is drawn again. A model keeps one, for before it starts.
  const data = JSON.stringify(all.map((one) => ({ ...one, parts: one.parts.map((p) => (p.kind === 'drawing' ? { ...p, picture: '' } : p)) }))).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const title = (all[0]?.title ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  const optsJson = JSON.stringify({ captions: pageOptions.captions, offlineTts: pageOptions.offlineTts ?? 'none' }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="${(all[0]?.language ?? 'en').replace(/[^\w-]/g, '') || 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>${title || 'Lesson'}</title>
<style>${baseCss}
${extraCss}
html,body{margin:0;height:100%}#pad{height:100vh;height:100dvh}</style></head>
<body><main id="pad"></main>${mbJs ? `<script>${mbJs}</script>` : ''}<script type="module">
${js}
${voiceJs}
${exportAudioJs}
${exportJs}
${enhanceJs}
const __opts = ${optsJson};
const __host = document.getElementById('pad');
let __voiceStatus = () => {};
const __voice = createVoiceEngine({ offlineTts: __opts.offlineTts, onStatus: (m) => __voiceStatus(m) });
let __ext = null;
window.pad = mountSketchpad(__host, { voiceEngine: __voice, onSentence: () => __ext?.refreshChapters?.() });
window.__pencilExportMp4 = exportLessonToMp4;
window.__pencilExportAudio = typeof exportLessonAudio === 'function' ? exportLessonAudio : null;
for (const lesson of ${data}) window.pad.load(lesson);
__ext = enhanceSketchpad(window.pad, __host, { captions: __opts.captions, voiceEngine: __voice, onBindVoiceStatus: (fn) => { __voiceStatus = fn; }, exportMp4: exportLessonToMp4, exportAudio: window.__pencilExportAudio });
__ext?.refreshChapters?.();
</script></body></html>`;
}
