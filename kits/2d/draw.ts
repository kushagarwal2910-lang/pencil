/**
 * A lesson that is drawn, not written.
 *
 * One model call writes the whole answer: the facts it stands on, a plan, and
 * then scenes - the sentences the voice speaks and, for each, a drawing in the
 * kit's own small language (kit.ts), which is turned into exact classed shapes
 * in a few milliseconds (compile.ts). The moment a scene finishes streaming it
 * is run in a sandboxed browser (check.html), photographed at the end of every
 * sentence, and looked at by a second model (truth.ts) while the first is
 * still writing the next scene. A scene that teaches something false is put
 * right by a few edits and looked at again. So nothing unchecked is shown.
 *
 * What reaches a student is the photograph, plus the page's own prepared SVG
 * (styled, words placed, every element timed) for the board to draw stroke
 * by stroke. Both come out of the sandbox, after an allow-list has dropped
 * every element and attribute that is not drawing.
 */
import { readFileSync } from 'node:fs';
import { PAPER, compileDrawing, withParts } from './kit.ts';
import { FIX_DRAWING, LOOK_DRAWING, applyEdits, broken, doubtsOf, drawingFacts, fixRequest, judged, mustFix, weightOf, type Fault } from './truth.ts';

/** How often a scene that failed its check may be put right before the best of its versions is taken. */
const REPAIRS = 2;

/** What comes back from running one page in a browser: its pictures, what it had to say, and what broke, if anything did. */
export interface Inspection { shots: Buffer[]; says: string[]; problem?: string; notes?: string[]; /** Every state on one sheet: what the checker looks at. */ sheet?: Buffer }

export function lessonSystem(scenes: number): string {
  const one = scenes === 1;
  return `You are a teacher who explains by DRAWING. ${one
    ? 'A student in the middle of a lesson asks a question. You answer it with ONE drawing on a fresh sheet of paper, drawn'
    : 'The student watches a sheet of paper while you talk: your marker draws the thing itself,'} part by part, in step with your voice. Nothing is written on the paper except tiny labels; all the explaining is spoken.

Output exactly this and nothing else:
<lesson title="short title">
<facts>
ANSWER: what answers the question, in one sentence.
TRUE: 3 to 6 short facts an expert would look for in the pictures: what the working parts are and what each touches, what happens in what order and which way, how many, the real colours and proportions.
KEY: the one step the answer hangs on and a quick sketch would leave out, and the scene that shows it large.
</facts>
<storyboard>
One line per scene: the view, the ONE subject, its setting and actors, what moves, and which of the facts it shows.
</storyboard>
<scene>
<say>One spoken sentence.</say>
<say>The next sentence.</say>
<svg viewBox="0 0 1600 900">
<!-- plan -->
...the drawing, in beats...
</svg>
</scene>
${one ? '' : `...exactly ${scenes} scenes...\n`}</lesson>

${one
    ? 'Draw what THIS question is about - the new case, the close-up, the what-if, the example - not the lesson\'s picture again. Keep the colours the lesson used for the same things.'
    : `First decide the ${scenes} pictures that, seen one after another with no words, would already tell the answer, and write them in the storyboard. Each must be a full scene a stranger could recognise the topic from. Then draw exactly those.`}

THE VOICE
${one
    ? '2-4 <say> sentences, 15-35 seconds (35 to 80 words). Answer exactly what was asked, completely; do not repeat the lesson.'
    : '2-4 <say> sentences per scene, 60-100 seconds for the whole lesson (50 to 75 words a scene). Answer the question completely by the last scene.'} Plain spoken words a 14-year-old follows. Each sentence is about what is being drawn at that moment and points at it: name nothing that is not on the paper. Say only what is true and settled, and work every number out twice.
- If you are given THE ANSWER TO TEACH, teach exactly that: the same facts, numbers and result, and nothing that contradicts it.
- Passages FROM THE STUDENT'S MATERIAL are the source of truth for facts, names and numbers.
- If told HOW THE STUDENT WANTS TO BE TAUGHT, speak that way - its language, level and tone. The drawing rules do not change.

${PAPER}`;
}

/** The kit's language becomes shapes, and anything that is plainly not drawing goes before the page ever parses it. The page's allow-list is the real boundary. */
const tidy = (svg: string, says: number) => compileDrawing(svg, says).svg
  .replace(/<(script|style|image|img|use|foreignObject|iframe|a|defs|filter|animate|animateTransform|animateMotion|set|feImage|handler)\b[\s\S]*?(<\/\1>|\/>)/gi, '')
  .replace(/[\s/](on\w+|href|xlink:href|style|transform)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
/** The facts and the plan a lesson opens with: what its scenes are checked against. */
export const planOf = (text: string): string => /<lesson[^>]*>([\s\S]*?)<scene\b/.exec(text)?.[1]?.replace(/<\/?\w+>/g, '').replace(/\n{2,}/g, '\n').trim() ?? '';
/** What the model wrote; the closing tag may be missing if it was cut short. */
const sourceIn = (text: string) => /<svg[\s\S]*(?:<\/svg>|$)/.exec(text)?.[0] ?? '';
const svgIn = (source: string, says: number) => (source ? tidy(source, says) : '');

const CHECK = readFileSync(new URL('./check.html', import.meta.url), 'utf8');
let hand: string | undefined;
function handFont(): string {
  if (hand === undefined) {
    try { hand = readFileSync(new URL('./runtime/hand.woff2', import.meta.url)).toString('base64'); } catch { hand = ''; }
  }
  return hand ? `@font-face { font-family: 'Kit Hand'; src: url(data:font/woff2;base64,${hand}) format('woff2'); }` : '';
}

/** The page one scene is drawn, measured and photographed in. Same protocol as a 3D scene's page, so the same browser runs it. */
export function checkDocument(scene: { say: string[]; svg: string }): string {
  return CHECK
    .replace('/*FONT*/', () => handFont())
    .replace('/*SHOOT*/false', () => 'true')
    .replace('/*LESSON*/null', () => JSON.stringify({ title: '', notes: '', scenes: [scene] }).replace(/</g, '\\u003c'));
}

export interface DrawnScene {
  say: string[];
  /** The photograph: what was checked, and what the board keeps. */
  png: Buffer;
  /** The page's prepared drawing, for the board to draw stroke by stroke. */
  prepared: string;
  /** How long the drawing takes at speaking pace. */
  seconds: number;
  /** Whether the check asked for a change. */
  redrawn: boolean;
  /** What the last look still found wrong, if anything: the scene is shown with its best version, and the app may say so, ask again or leave it out. */
  doubts: string[];
}

export interface DrawRequest {
  question: string;
  /** How many drawings: three for a new lesson, one for a follow-up. */
  scenes: number;
  /** The tutor's written answer, when there is one: the drawing teaches exactly this. */
  answer?: string;
  /** Passages retrieved from the student's own material. */
  passages?: string[];
  /** What this notebook has covered so far. */
  lessonSoFar?: string;
  /** What the student marked on the board, and anything else this turn is about. */
  about?: string;
  style?: string;
  profile?: string;
  signal?: AbortSignal;
  onTitle?: (title: string) => void;
}

export interface DrawDeps {
  /** The illustrator, streamed: called with the whole text so far as it grows. */
  stream: (system: string, user: string, onText: (text: string) => void) => Promise<string>;
  /** The illustrator, for a redraw. */
  write: (system: string, user: string) => Promise<string>;
  /** The checker: sees the picture. */
  look: (system: string, text: string, png: Buffer) => Promise<string>;
  inspect: (html: string) => Promise<Inspection>;
  onProblem?: (problem: string) => void;
}

function userText(input: DrawRequest): string {
  return [
    input.lessonSoFar ? `THE LESSON SO FAR:\n${input.lessonSoFar.slice(0, 2500)}` : '',
    input.about ? `THIS TURN IS ABOUT:\n${input.about.slice(0, 2000)}` : '',
    input.passages?.length ? `FROM THE STUDENT'S MATERIAL:\n${input.passages.map((p) => p.slice(0, 1200)).slice(0, 6).join('\n---\n')}` : '',
    input.profile ? `ABOUT THE STUDENT:\n${input.profile.slice(0, 600)}` : '',
    input.style ? `HOW THE STUDENT WANTS TO BE TAUGHT: ${input.style.slice(0, 300)}` : '',
    input.answer ? `THE ANSWER TO TEACH:\n${input.answer.slice(0, 3000)}` : '',
    `The student asks: ${input.question}`,
  ].filter(Boolean).join('\n\n');
}

export interface Scene { say: string[]; svg: string; source: string }
/** A scene as text: what the illustrator is shown when it has to be put right. */
export const sceneText = (scene: Scene): string => `<scene>\n${scene.say.map((s) => `<say>${s}</say>`).join('\n')}\n${scene.source}\n</scene>`;
/** And back. `earlier` holds what the scenes before it drew, whose parts it may use. */
export function sceneOf(body: string, earlier: readonly string[] = []): Scene {
  const say = [...body.matchAll(/<say>([\s\S]*?)<\/say>/g)].map((m) => m[1]!.replace(/\s+/g, ' ').trim()).filter(Boolean), source = withParts(sourceIn(body), earlier);
  return { say, source, svg: svgIn(source, say.length) };
}
/** The scene with a checker's faults put right, or undefined if the reply changed nothing. */
export function mended(scene: Scene, reply: string): Scene | undefined {
  const before = sceneText(scene), edited = applyEdits(before, reply), whole = edited.made ? edited.text : /<svg[\s\S]*<\/svg>/.test(reply) ? reply : '';
  if (!whole || whole === before) return undefined;
  const next = sceneOf(whole);
  if (next.say.length !== scene.say.length) next.say = scene.say;
  return next.svg ? next : undefined;
}

interface Place { plan: string; index: number; scenes: number }
async function checkScene(question: string, first: Scene, place: Place, deps: DrawDeps, signal?: AbortSignal): Promise<DrawnScene | undefined> {
  const look = async (scene: Scene) => {
    const run = await deps.inspect(checkDocument(scene)), png = run.shots[0];
    if (!png || !run.says[1]) return { scene, faults: broken(run.problem || 'nothing was drawn') };
    signal?.throwIfAborted();
    const verdict = await judged(() => deps.look(LOOK_DRAWING, drawingFacts({ question, plan: place.plan, say: scene.say, measured: run.says[0] ?? '', scene: place.index, scenes: place.scenes }), run.sheet ?? png), signal);
    return { scene, png, prepared: run.says[1], seconds: Number(run.says[2]) || 8, faults: verdict.faults, read: verdict.read };
  };
  let best: { scene: Scene; png?: Buffer; prepared?: string; seconds?: number; faults: Fault[]; read?: boolean } = await look(first), redrawn = false;
  for (let turn = 0; turn < REPAIRS && mustFix(best.faults); turn++) {
    signal?.throwIfAborted();
    deps.onProblem?.(best.faults.map((f) => f.what).join(' Also: ').slice(0, 500));
    // It is shown its own drawing, in the language it wrote it in, not the hundred paths that became of it.
    const next = mended(best.scene, await deps.write(`${FIX_DRAWING}\n\n${PAPER}`, fixRequest({ question, written: sceneText(best.scene), faults: best.faults })).catch(() => ''));
    if (!next) break;
    const seen = await look(next);
    // A change that made it worse, or that nobody could look at, is not kept.
    if (!seen.png || (best.png && !seen.read) || (best.png && weightOf(seen.faults) >= weightOf(best.faults))) continue;
    best = seen; redrawn = true;
  }
  return best.png ? { say: best.scene.say, png: best.png, prepared: best.prepared!, seconds: best.seconds!, redrawn, doubts: doubtsOf(best) } : undefined;
}

/**
 * Draw the answer. `onScene` is called once per scene, in order, as each has
 * passed its check - the first long before the last is written.
 */
export async function drawLesson(input: DrawRequest, deps: DrawDeps, onScene: (scene: DrawnScene, index: number) => void): Promise<{ title: string; scenes: number }> {
  let title = '', seen = 0, shown = 0;
  const drawn: string[] = [];
  let chain: Promise<void> = Promise.resolve();
  const take = (text: string) => {
    if (!title) {
      const found = /<lesson[^>]*title="([^"]*)"/.exec(text)?.[1]?.trim();
      if (found) { title = found.slice(0, 120); input.onTitle?.(title); }
    }
    if (text.split('</scene>').length - 1 <= seen) return;
    const all = [...text.matchAll(/<scene>([\s\S]*?)<\/scene>/g)];
    while (seen < all.length && seen < input.scenes) {
      const body = all[seen++]![1]!;
      const scene = sceneOf(body, drawn);
      drawn.push(scene.source);
      if (!scene.svg || scene.say.length === 0) continue;
      const checked = checkScene(input.question, scene, { plan: planOf(text), index: seen - 1, scenes: input.scenes }, deps, input.signal).catch(() => undefined);
      chain = chain.then(async () => {
        const done = await checked;
        if (done && !input.signal?.aborted) onScene(done, shown++);
      });
    }
  };
  take(await deps.stream(lessonSystem(input.scenes), userText(input), take));
  await chain;
  input.signal?.throwIfAborted();
  return { title, scenes: shown };
}
