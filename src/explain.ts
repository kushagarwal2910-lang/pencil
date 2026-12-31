/**
 * The sketchpad: a question goes in, with any files and links, and a spoken
 * lesson comes out piece by piece, each piece as soon as it has been checked.
 *
 *   const pad = await openSketchpad({ model: connect({ ... }) });
 *   await pad.explain({ question, files, links }, (event) => send(event));
 *   await pad.close();
 *
 * read (sources.ts) -> plan (plan.ts) -> draw or build, look, put right
 * (kits/) -> voice (voice.ts) -> the player (player/sketchpad.js).
 */
import { drawLesson } from '../kits/2d/draw.ts';
import { openInspector } from '../kits/2d/inspect.ts';
import { buildModel } from '../kits/3d/model.ts';
import type { Ask } from './llm.ts';
import { planLesson, type Plan } from './plan.ts';
import { CannotRead, choose, readSource, type Material, type Source } from './sources.ts';
import type { Speak } from './voice.ts';

export interface SketchpadOptions {
  /** Writes the lessons. The stronger it is, the truer they are. */
  model: Ask;
  /** Looks at every picture before a student does. Has to be able to see. The same model, unless you name a stronger one. */
  checker?: Ask | 'none';
  /** Reads the files and works out the answer. Has to be able to see, for photographs and scans. */
  reader?: Ask;
  /** Without one, the student's browser speaks. */
  voice?: Speak;
  /** Letters of material the reader is given at most. Lower it for a model with a small memory. */
  room?: number;
}
export interface Request {
  question: string;
  files?: Array<{ name: string; data: Buffer }>;
  links?: string[];
  view?: 'auto' | '2d' | '3d';
  /** What was taught before, for a doubt that follows from it: the `recap` of earlier lessons. */
  lessonSoFar?: string;
  /** How this student likes to be taught, if you know. */
  style?: string;
  signal?: AbortSignal;
}
export interface Spoken { type: string; data: string }
export type LessonEvent =
  | { type: 'progress'; step: 'reading' | 'thinking' | 'drawing' | 'building' }
  /** Something the student should know: a file that could not be read, pages left out. */
  | { type: 'note'; text: string }
  /** The answer in words, to show at once while the drawing is made. */
  | { type: 'answer'; title: string; language: string; text: string; kind: Plan['kind'] }
  | { type: 'scene'; scene: DrawnPart | ModelPart }
  | { type: 'done'; recap: string }
  | { type: 'failed'; text: string };
interface Said { say: string[]; /** One a sentence, where a voice made them. */ sounds?: Array<Spoken | null>; /** What may still be wrong in it; empty when nothing was found. */ doubts: string[]; /** A still picture of it, JPEG in base64. */ picture: string }
export interface DrawnPart extends Said { kind: 'drawing'; svg: string }
export interface ModelPart extends Said { kind: 'model'; page: string }

/** Links written into the question itself are read as well. */
const linksIn = (text: string) => [...text.matchAll(/\bhttps?:\/\/[^\s<>"']+/g)].map((m) => m[0].replace(/[).,;!?\]]+$/, ''));

export async function openSketchpad(options: SketchpadOptions) {
  const browser = await openInspector(), { model, voice } = options, reader = options.reader ?? model;
  const looker: Ask = options.checker === 'none' ? async () => { throw new Error('no checker'); } : options.checker ?? model;

  async function speak(say: string[], language: string, signal?: AbortSignal): Promise<Array<Spoken | null> | undefined> {
    if (!voice) return undefined;
    // A sentence whose sound fails is spoken by the browser: the lesson goes on.
    return Promise.all(say.map(async (s) => { try { const got = await voice(s, language, signal); return { type: got.type, data: got.data.toString('base64') }; } catch { signal?.throwIfAborted(); return null; } }));
  }

  async function explain(request: Request, tell: (event: LessonEvent) => void): Promise<void> {
    const { signal } = request;
    try {
      const wanted: Source[] = [...(request.files ?? []), ...[...new Set([...(request.links ?? []), ...linksIn(request.question)])].slice(0, 5).map((url) => ({ url }))];
      let material = '', pictures: Awaited<ReturnType<typeof choose>>['pictures'] = [];
      if (wanted.length) {
        tell({ type: 'progress', step: 'reading' });
        const refused: string[] = [], got = (await Promise.all(wanted.map((s) => readSource(s, { page: browser.page, signal }).catch((err): undefined => { signal?.throwIfAborted(); if (!(err instanceof CannotRead)) throw err; refused.push(err.message); })))).filter((m): m is Material => Boolean(m));
        for (const text of refused) tell({ type: 'note', text });
        if (!got.length && !request.question.replace(/https?:\S+/g, '').trim()) return tell({ type: 'failed', text: 'Nothing that was sent could be read, so there is nothing to explain yet.' });
        const chosen = await choose(got, request.question, { room: options.room });
        ({ text: material, pictures } = chosen);
        for (const text of chosen.left) tell({ type: 'note', text });
        // What could not be read is said to the reader too, or it would answer about a file it never saw.
        if (refused.length) material += `\n\n(Could not be read: ${refused.join(' ')})`;
      }
      tell({ type: 'progress', step: 'thinking' });
      const plan = await planLesson({ question: request.question, material, pictures, lessonSoFar: request.lessonSoFar, view: request.view, signal }, reader);
      tell({ type: 'answer', title: plan.title, language: plan.language, text: plan.answer, kind: plan.kind });
      if (plan.kind === 'talk') return tell({ type: 'done', recap: '' });

      const style = [`Every spoken sentence and every label in the language "${plan.language}".`, plan.style || request.style || ''].filter(Boolean).join(' ');
      const passages = [...plan.passages, ...(plan.picture ? [`The student's own picture, to be drawn again: ${plan.picture}`] : [])];
      const write = (system: string, user: string) => model({ system, user, signal });
      const look = (system: string, text: string, picture: Buffer) => looker({ system, user: text, pictures: [{ type: 'image/jpeg', data: picture }], signal });
      const taught: string[] = [];
      const show = async (part: Omit<DrawnPart, 'sounds'> | Omit<ModelPart, 'sounds'>) => { taught.push(...part.say); tell({ type: 'scene', scene: { ...part, sounds: await speak(part.say, plan.language, signal) } as DrawnPart | ModelPart }); };

      if (plan.kind === 'model') {
        tell({ type: 'progress', step: 'building' });
        const built = await buildModel({ question: plan.question, answer: plan.answer, passages: passages.slice(-6), style, signal }, { write, look, inspect: browser.inspect });
        if (built) await show({ kind: 'model', page: built.page, say: built.say, doubts: built.doubts, picture: built.shots[0]!.toString('base64') });
        else tell({ type: 'note', text: 'The 3D model could not be built, so here is a drawing instead.' });
      }
      if (!taught.length) {
        tell({ type: 'progress', step: 'drawing' });
        // Nothing usable the first time is rare and mostly chance, so it is asked for once more.
        for (let turn = 0; turn < 2 && !taught.length; turn++) {
          let queue = Promise.resolve();
          await drawLesson({ question: plan.question, scenes: plan.scenes, answer: plan.answer, passages: plan.passages, about: plan.picture ? `The student's own picture, which the drawing should follow: ${plan.picture}` : undefined, lessonSoFar: request.lessonSoFar, style, signal },
            { stream: (system, user, onText) => model({ system, user, onText, signal }), write, look, inspect: browser.inspect },
            (scene) => { queue = queue.then(() => show({ kind: 'drawing', svg: scene.prepared, say: scene.say, doubts: scene.doubts, picture: scene.png.toString('base64') })); queue.catch(() => undefined); });
          await queue;
        }
      }
      if (!taught.length) return tell({ type: 'failed', text: 'The drawing did not work out this time. The answer in words is above.' });
      tell({ type: 'done', recap: `Asked: ${plan.question}\nTaught: ${taught.join(' ')}`.slice(0, 1200) });
    } catch (err) {
      signal?.throwIfAborted();
      tell({ type: 'failed', text: err instanceof Error ? err.message : String(err) });
    }
  }
  return { explain, close: () => browser.close() };
}
