/**
 * Runs a drawing or a model in a headless Chrome or Edge, measures it and
 * photographs it. It is the `inspect` that drawLesson and buildModel ask for;
 * a page never reaches the network, and each is closed when it is done.
 *
 *   const inspector = await openInspector();
 *   await drawLesson({ question, scenes: 3 }, { stream, write, look, inspect: inspector.inspect }, onScene);
 *   await inspector.close();
 */
import { openBrowser } from './runtime/browser.mjs';
import type { Inspection } from './draw.ts';

interface Page { run(js: string, ms?: number): Promise<any>; ready(js: string, ms?: number): Promise<void>; shot(scale?: number, size?: [number, number]): Promise<Buffer> }

export async function openInspector(): Promise<{ inspect: (html: string) => Promise<Inspection>; page: (html: string, size: { width?: number; height?: number }, use: (page: Page) => Promise<any>) => Promise<any>; close: () => Promise<void> }> {
  const browser = await openBrowser();
  return {
    inspect: (html) => browser.page(html, { width: 1200, height: 800 }, async ({ run, ready, shot }: Page): Promise<Inspection> => {
      await ready('window.__sceneReady === true');
      const report = JSON.parse(await run('JSON.stringify(window.__scene.report())', 45000)) as { steps: number; says: string[]; problem?: string; notes?: string[] };
      if (report.problem) return { shots: [], says: report.says ?? [], problem: report.problem, notes: report.notes };
      const shots: Buffer[] = [];
      for (let k = 0; k < report.steps; k++) { await run(`(window.__scene.pose(${k}), 0)`); shots.push(await shot()); }
      const size = await run('window.__scene.sheet ? window.__scene.sheet() : null') as [number, number] | null;
      return { shots, says: report.says, notes: report.notes, sheet: size ? await shot(1, size) : undefined };
    }),
    /** Any page of your own, in the same browser. */
    page: (html, size, use) => browser.page(html, size, use),
    close: () => browser.close(),
  };
}
