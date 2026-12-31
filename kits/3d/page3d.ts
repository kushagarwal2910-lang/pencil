/**
 * One self-contained page for a 3D model: three.js, the kit and what the model
 * wrote, with no network. Show it in a sandboxed iframe (sandbox="allow-scripts").
 *
 *   play    what a student turns and steps through
 *   check   what a headless browser runs and photographs: window.__scene.report() and .pose(i)
 */
import { readFileSync } from 'node:fs';
import { cleanScene, refusal, runnable } from './brief3d.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8'), safe = (s: string) => s.replace(/<\/script/gi, '<\\/script');
let frame: string | undefined;

/** Throws, saying why, when the model reaches for something it may not. */
export function modelPage(written: string, mode: 'play' | 'check' = 'play', startStep = 0): string {
  const code = runnable(cleanScene(written)), refused = refusal(code);
  if (refused) throw new Error(refused);
  frame ??= read('./runtime/frame.html').replace('/*THREE*/', () => safe(read('./runtime/three.r128.min.js'))).replace('/*KIT*/', () => safe(read('./kit3d.js')));
  return frame.replace("'/*MODE*/'", () => `'${mode}'`).replace('/*START*/0', () => String(Math.max(0, Math.floor(startStep)))).replace('/*SCENE*/', () => safe(code));
}
