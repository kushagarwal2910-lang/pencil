/** A whole lesson as one web page in one file: it opens anywhere, with no server and no network. */
import { readFileSync } from 'node:fs';
import type { DrawnPart, ModelPart } from './explain.ts';

export interface Lesson { title: string; language: string; parts: Array<DrawnPart | ModelPart> }
const read = (name: string) => readFileSync(new URL(`../player/${name}`, import.meta.url));

/** One lesson, or several on one sheet, each on a row of its own. */
export function lessonPage(lesson: Lesson | Lesson[]): string {
  const all = Array.isArray(lesson) ? lesson : [lesson];
  const css = read('sketchpad.css').toString('utf8').replace('./hand.woff2', () => `data:font/woff2;base64,${read('hand.woff2').toString('base64')}`);
  const js = read('sketchpad.js').toString('utf8').replace(/^export /gm, '').replace(/<\/script/gi, '<\\/script');
  // A drawing needs no still of itself here: it is drawn again. A model keeps one, for before it starts.
  const data = JSON.stringify(all.map((one) => ({ ...one, parts: one.parts.map((p) => (p.kind === 'drawing' ? { ...p, picture: '' } : p)) }))).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const title = (all[0]?.title ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  return `<!doctype html>
<html lang="${(all[0]?.language ?? 'en').replace(/[^\w-]/g, '') || 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title || 'Lesson'}</title>
<style>${css}
html,body{margin:0;height:100%}#pad{height:100vh;height:100dvh}</style></head>
<body><main id="pad"></main><script type="module">
${js}
window.pad = mountSketchpad(document.getElementById('pad'));
for (const lesson of ${data}) window.pad.load(lesson);
</script></body></html>`;
}
