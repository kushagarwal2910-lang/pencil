/**
 * A question answered by a 3D model a student can turn and step through.
 *
 * One call writes the program (brief3d.ts), it is run and photographed at
 * every step in a sandboxed browser, and a second model looks at the
 * photographs (truth.ts). What is false, hidden, or spoken of and not built is
 * put right by a few edits and looked at again.
 */
import { SCENE_SYSTEM, cleanScene } from './brief3d.ts';
import { modelPage } from './page3d.ts';
import { FIX_MODEL, LOOK_MODEL, applyEdits, broken, doubtsOf, fixRequest, judged, modelFacts, mustFix, weightOf, type Fault } from './truth.ts';
import type { Inspection } from './inspect.ts';

const REPAIRS = 2;

export interface ModelRequest {
  question: string;
  /** The tutor's written answer, when there is one: the model teaches exactly this. */
  answer?: string;
  passages?: string[];
  style?: string;
  signal?: AbortSignal;
}
export interface ModelDeps {
  write: (system: string, user: string) => Promise<string>;
  /** The checker: sees the photographs, all steps on one sheet. */
  look: (system: string, text: string, picture: Buffer) => Promise<string>;
  inspect: (html: string) => Promise<Inspection>;
  onProblem?: (problem: string) => void;
}
export interface BuiltModel {
  /** The program. modelPage(code) is the page to show, in <iframe sandbox="allow-scripts">. */
  code: string;
  page: string;
  say: string[];
  /** One photograph a step. */
  shots: Buffer[];
  /** What the last look still found wrong, if anything. */
  doubts: string[];
}

/** The program with a checker's faults put right, or undefined if the reply changed nothing. */
export function mendedModel(code: string, reply: string): string | undefined {
  const edited = applyEdits(code, reply), next = edited.made ? edited.text : /api\.steps\s*\(/.test(reply) ? cleanScene(reply) : '';
  return next && next !== code ? next : undefined;
}

const request = (input: ModelRequest) => [
  input.passages?.length ? `FROM THE STUDENT'S MATERIAL:\n${input.passages.map((p) => p.slice(0, 1200)).slice(0, 6).join('\n---\n')}` : '',
  input.style ? `HOW THE STUDENT WANTS TO BE TAUGHT: ${input.style.slice(0, 300)}` : '',
  input.answer ? `THE ANSWER TO TEACH:\n${input.answer.slice(0, 3000)}` : '',
  `The student asks: ${input.question}`,
].filter(Boolean).join('\n\n');

export async function buildModel(input: ModelRequest, deps: ModelDeps): Promise<BuiltModel | undefined> {
  const look = async (code: string): Promise<{ code: string; faults: Fault[]; run?: Inspection; read?: boolean }> => {
    input.signal?.throwIfAborted();
    let run: Inspection;
    try { run = await deps.inspect(modelPage(code, 'check')); } catch (err) { return { code, faults: broken(err instanceof Error ? err.message : String(err)) }; }
    if (run.problem || !run.shots.length) return { code, faults: broken(run.problem || 'nothing was built') };
    const verdict = await judged(() => deps.look(LOOK_MODEL, modelFacts({ question: input.question, answer: input.answer, says: run.says, notes: run.notes }), run.sheet ?? run.shots.at(-1)!), input.signal);
    return { code, run, faults: verdict.faults, read: verdict.read };
  };
  let best = await look(cleanScene(await deps.write(SCENE_SYSTEM, request(input))));
  for (let turn = 0; turn < REPAIRS && mustFix(best.faults); turn++) {
    deps.onProblem?.(best.faults.map((f) => f.what).join(' Also: ').slice(0, 500));
    const next = mendedModel(best.code, await deps.write(`${FIX_MODEL}\n\n${SCENE_SYSTEM}`, fixRequest({ question: input.question, written: best.code, faults: best.faults })).catch(() => ''));
    if (!next) break;
    const seen = await look(next);
    if (!seen.run || (best.run && !seen.read) || (best.run && weightOf(seen.faults) >= weightOf(best.faults))) continue;
    best = seen;
  }
  return best.run ? { code: best.code, page: modelPage(best.code), say: best.run.says, shots: best.run.shots, doubts: doubtsOf(best) } : undefined;
}
