/**
 * Runs a drawing or a model in a headless Chrome or Edge, measures it and
 * photographs it. It is the `inspect` that drawLesson and buildModel ask for;
 * a page never reaches the network, and each is closed when it is done.
 *
 *   const inspector = await openInspector();
 *   await buildModel({ question }, { write, look, inspect: inspector.inspect });
 *   await inspector.close();
 */
import { openBrowser } from './runtime/browser.mjs';

/** What comes back from running one page in a browser: its pictures, what it had to say, and what broke, if anything did. */
export interface Inspection { shots: Buffer[]; says: string[]; problem?: string; notes?: string[]; /** Every state on one sheet: what the checker looks at. */ sheet?: Buffer }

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
