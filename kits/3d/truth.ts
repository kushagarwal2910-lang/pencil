/**
 * Whether a picture is true, and how it is put right. Shared by both kits.
 *
 * A drawing can render without a flaw and teach something false: a label on
 * the wrong part, a voice that speaks of lava nobody drew, a mechanism with
 * the one part missing that makes it work. No amount of geometry catches that.
 * So a second model looks at every picture before a student does, and it works
 * in a fixed order: first it writes down, from its own knowledge, what the
 * picture must show; only then does it look for each of those things. A
 * checker that is simply asked "is this right?" reads the sentences, sees a
 * picture that resembles them, and says yes.
 *
 * What it finds is put right by edits to what was written, not by drawing
 * again: a few lines come back in a few seconds, and what was right stays.
 */

export interface Fault { severity: 'major' | 'minor'; where: string; what: string; fix: string }
export interface Verdict { must: Array<{ fact: string; seen: string }>; faults: Fault[]; read: boolean }

/** Small slips a picture may carry and still be shown. Only the checker's reader knows of it: whoever draws is never told. */
export const MINOR_ALLOWED = 2;

const METHOD = `Work in this order and answer with ONLY this JSON:
{"must":[{"fact":"...","seen":"yes|no|wrong"}],"faults":[{"severity":"major|minor","where":"which picture and which part","what":"what is false or missing","fix":"exactly what to change, so that somebody who cannot see the picture can do it"}]}

1. must - BEFORE judging, from your own knowledge of the subject: the 3 to 6 things these pictures have to show for this question to be answered truly. Which parts do the work and what each touches; which way things go, turn, flow or push; order and count; the colour, shape and proportions a thing is known by; and the one step the answer hangs on.
2. Look for each of them in the pictures themselves. Believe only what is drawn, not the sentences and not the labels. Follow every arrow from tail to head. Follow every label's line to the spot where it ends and say to yourself what that spot really is. Count what can be counted. Work every number out again. Then write yes, no (it is not there) or wrong (it is there and false).
3. faults - at most 4, the worst first.

MAJOR: the student would learn something false, or would not get the answer.
- FALSE: a part in the wrong place or joined to the wrong thing; parts touching that must not, or apart that must touch; an arrow or movement the wrong way; a wrong count, order, value or colour; two true things matched wrongly, one set under, beside or in step with another it does not belong to; something passing through what is solid, or a level or amount that stands still while a sentence says it changes; a label that ends on a different part; a picture that, taken at its word, would give the opposite answer.
- SAID, NOT SHOWN: a sentence says that a thing is there or that something happens, the answer depends on it, and no picture shows it - or the picture shows otherwise.
- THE POINT IS MISSING: the step the answer hangs on is in no picture. Where the question asks why or how, the reason itself has to be said and shown: the rule, the formula or the result said over again is not a reason. In the last scene, hold the whole lesson to this.
- A sentence is untrue, or its arithmetic is wrong.
- NOT ITSELF: with its labels covered, somebody who knows the thing would not know it. What everybody knows it by has to be there: a famous building its own arches, dome, tiers and colour, an animal its own body, a machine its own working parts. Plain blocks that could be any building, a box that could be any machine, or boxes of words joined by arrows, are major.
- Broken: the subject hidden, cut off or a speck, words over one another, almost nothing there.
MINOR: the point is still shown truly, but a small thing is off: a secondary detail or proportion, a label a little misplaced, two things that collide.
NOT A FAULT: it is simplified, stylised or rough; something true is left out that no sentence speaks of and the answer does not need; you would have done it another way; you are not sure. Do not look for something to say: a plain picture that is true has an empty list, and most pictures are true.`;

export const LOOK_DRAWING = `You are a strict teacher of the subject, checking ONE scene of a drawn lesson before a student sees it. You get the question, the plan of the whole lesson, the sentences spoken over this scene, some measurements, and a sheet of pictures: the paper as it stands at the end of each sentence, in reading order. The last is how the scene is left. Things that move are caught at one moment. Judge this scene for what its own sentences and the plan give it to show: what another scene shows is not missing here.

${METHOD}`;

export const LOOK_MODEL = `You are a strict teacher of the subject, checking a 3D teaching model before a student sees it. You get the question, the sentence spoken at each step, some measurements, and a sheet of photographs, one for each step in reading order. The student can also turn the model. Parts are turned to pale ghosts on purpose, so that others stand out; things that move are caught at one moment. An orange outline marks what a step is about.

${METHOD}`;

const EDITS = `First judge each fault yourself: a checker can be mistaken. Where it is right, put it right with everything that depends on it; where it is mistaken, leave that part alone.

Answer with edits and nothing else:
<edit><old>text copied exactly from above, enough of it to be found only once</old><new>what stands there instead</new></edit>
- As many edits as it takes, each as short as it can be: a tag, a line, a few lines. An empty <new> removes. To add something, take the line it goes after as <old> and write that line and the new ones as <new>.
- Never lay a correction over what is wrong: change or remove what is wrong.
- What is said and what is shown agree when you are done. If a sentence is untrue, or speaks of what cannot be shown, change the sentence; if it is true, show it.
- Leave alone what was right.`;

export const FIX_DRAWING = `You are the illustrator of a drawn lesson. One of its scenes failed its check. Put it right.

${EDITS}
- The number of <say> sentences stays the same.
- Only if the scene cannot be saved, answer instead with the whole of it again: <scene> its <say> sentences and its <svg viewBox="0 0 1600 900">...</svg> </scene>.`;

export const FIX_MODEL = `You are the illustrator of a 3D teaching model. It failed its check. Put it right.

${EDITS}
- Only if the model cannot be saved, answer instead with the whole program again, as plain JavaScript.`;

/** What the checker is told about a scene of a drawing. */
export function drawingFacts(input: { question: string; plan?: string; say: string[]; measured: string; scene?: number; scenes?: number }): string {
  return [
    `The question: ${input.question}`,
    input.plan ? `The plan of the whole lesson:\n${input.plan.slice(0, 2400)}` : '',
    input.scenes ? `This is scene ${(input.scene ?? 0) + 1} of ${input.scenes}.${(input.scene ?? 0) + 1 === input.scenes ? ' The lesson ends here.' : ''}` : '',
    `Spoken over this scene:\n${input.say.map((s, k) => `${k + 1}. ${s}`).join('\n')}`,
    `Measured: ${input.measured} (the paper is 1600 by 900; lostLabels counts names that found no room)`,
  ].filter(Boolean).join('\n\n');
}

/** What the checker is told about a model. */
export function modelFacts(input: { question: string; says: string[]; notes?: string[]; answer?: string }): string {
  return [
    `The question: ${input.question}`,
    input.answer ? `The answer it was to teach:\n${input.answer.slice(0, 2000)}` : '',
    `Spoken at each step:\n${input.says.map((s, k) => `${k + 1}. ${s}`).join('\n')}`,
    input.notes?.length ? `Measured:\n${input.notes.slice(0, 12).map((n) => `- ${n}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** What whoever drew it is told, to put it right. */
export function fixRequest(input: { question: string; written: string; faults: Fault[] }): string {
  return `The question: ${input.question}\n\nWhat was written:\n${input.written.trim()}\n\nWhat the check found:\n${input.faults.map((f, k) => `${k + 1}. (${f.severity}) ${f.where ? `${f.where}: ` : ''}${f.what}${f.fix ? ` To put it right: ${f.fix}` : ''}`).join('\n')}`;
}

/** Reads a checker's answer. One that cannot be read holds nothing back, but says that it was not read. */
export function verdictOf(raw: string): Verdict {
  const tidy = (v: unknown, most: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
  try {
    const found = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as { must?: Array<Record<string, unknown>>; faults?: Array<Record<string, unknown>> };
    return {
      read: true,
      must: (Array.isArray(found.must) ? found.must : []).map((m) => ({ fact: tidy(m.fact, 300), seen: tidy(m.seen, 10).toLowerCase() })),
      faults: (Array.isArray(found.faults) ? found.faults : []).map((f): Fault => ({ severity: tidy(f.severity, 10).toLowerCase() === 'major' ? 'major' : 'minor', where: tidy(f.where, 160), what: tidy(f.what, 500), fix: tidy(f.fix, 600) })).filter((f) => f.what).slice(0, 6),
    };
  } catch { return { read: false, must: [], faults: [] }; }
}

/** Asks the checker, and once more if its answer is lost or makes no sense. */
export async function judged(ask: () => Promise<string>, signal?: AbortSignal): Promise<Verdict> {
  let verdict = verdictOf('');
  for (let turn = 0; turn < 2 && !verdict.read; turn++) { signal?.throwIfAborted(); verdict = verdictOf(await ask().catch(() => '')); }
  return verdict;
}
/** What the app is told: the false things that are left, or that nobody could look. */
export const doubtsOf = (seen: { faults: Fault[]; read?: boolean }): string[] => (seen.read ? [] : ['it could not be checked']).concat(seen.faults.filter((f) => f.severity === 'major').map((f) => f.what));

/** How bad it is, so that two tries can be compared: a wrong fact outweighs any number of slips. */
export const weightOf = (faults: Fault[]): number => faults.reduce((sum, f) => sum + (f.severity === 'major' ? 10 : 1), 0);
export const mustFix = (faults: Fault[]): boolean => faults.some((f) => f.severity === 'major') || faults.length > MINOR_ALLOWED;
/** Something that did not run at all, put as a fault so that it is put right the same way. */
export const broken = (problem: string): Fault[] => [{ severity: 'major', where: '', what: `it does not work: ${problem.slice(0, 400)}`, fix: '' }];

const plain = (s: string) => s.replace(/^\s*```\w*\n?|\n?```\s*$/g, '').replace(/^\r?\n|\r?\n$/g, '');
/**
 * What was written, with the edits made. An edit whose text differs from the
 * original only in its spaces is still found; one that is not found, or is
 * found twice where that matters, is left out and counted.
 */
export function applyEdits(written: string, reply: string): { text: string; made: number; missed: number } {
  let text = written, made = 0, missed = 0;
  for (const m of reply.matchAll(/<edit>\s*<old>([\s\S]*?)<\/old>\s*<new>([\s\S]*?)<\/new>\s*<\/edit>/g)) {
    const from = plain(m[1]!), to = plain(m[2]!);
    if (!from.trim()) { missed++; continue; }
    let at = text.indexOf(from), size = from.length;
    if (at < 0) {
      const loose = new RegExp(from.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')).exec(text);
      if (loose) { at = loose.index; size = loose[0].length; }
    }
    if (at < 0) { missed++; continue; }
    text = text.slice(0, at) + to + text.slice(at + size); made++;
  }
  return { text, made, missed };
}
