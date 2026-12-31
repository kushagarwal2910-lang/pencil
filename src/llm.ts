/**
 * Any model behind the sketchpad, reached the same way.
 *
 * Nearly every provider, and every program that runs a model on your own
 * machine, speaks the "chat completions" format: OpenAI, Gemini, Mistral,
 * DeepSeek, Groq, xAI, OpenRouter, Together, Ollama, LM Studio, vLLM. Claude
 * has its own. For anything else, write an Ask of your own: one function.
 *
 * No provider's package is needed, and nothing is kept: a key is read from
 * what you pass in and sent only to the address you name.
 */
export interface Question {
  system: string;
  user: string;
  pictures?: Array<{ type: string; data: Buffer }>;
  /** Called with the whole text so far as it grows. */
  onText?: (text: string) => void;
  signal?: AbortSignal;
}
export type Ask = (question: Question) => Promise<string>;

export interface ModelSettings {
  /** "openai" is the chat completions format, whoever serves it. */
  format: 'openai' | 'claude';
  /** Where it is, up to and including the version: https://api.openai.com/v1, http://localhost:11434/v1 ... */
  url?: string;
  key?: string;
  model: string;
  /** The longest answer. Needed by Claude (64000 unless you say); left to the provider otherwise. */
  maxTokens?: number;
  /** Whatever else your model takes, put into the request as it is: { reasoning_effort: 'low' }, { output_config: { effort: 'low' } } ... */
  extra?: Record<string, unknown>;
  /** Seconds without a single word before it is given up and asked again. */
  patience?: number;
}

/** What went wrong, in words that say what to do about it. */
export class ModelError extends Error {
  status: number; wait: number;
  constructor(message: string, status = 0, wait = 0) { super(message); this.status = status; this.wait = wait; }
}

const TRIES = 4;
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((done, stop) => { const t = setTimeout(done, ms); signal?.addEventListener('abort', () => { clearTimeout(t); stop(signal.reason); }, { once: true }); });

export function connect(settings: ModelSettings): Ask {
  if (!settings.model) throw new ModelError('Name the model to use.');
  const once = settings.format === 'claude' ? claude : completions;
  return async (question) => {
    let text = '';
    // An answer cut off at the model's limit is asked for the rest of it, so a model with short answers can still finish a lesson.
    for (let part = 0; part < 4; part++) {
      const before = text, tell = question.onText && ((now: string) => question.onText!(spoken(before + now)));
      const got = await patiently(settings, question, (signal) => once(settings, { ...question, onText: tell, signal }, before));
      text = before + got.text;
      if (!got.cut || !got.text.trim()) break;
    }
    return spoken(text);
  };
}

/** Asks again when that can help: the line dropped, the provider is busy, or nothing came for a long time. */
async function patiently<T>(settings: ModelSettings, question: Question, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (let turn = 1; ; turn++) {
    question.signal?.throwIfAborted();
    try { return await ask(question.signal ?? new AbortController().signal); } catch (err) {
      if (question.signal?.aborted) throw err;
      const known = err instanceof ModelError ? err : new ModelError(`The model at ${where(settings)} could not be reached (${(err as Error)?.message ?? err}).`);
      const again = known.status === 0 || known.status === 408 || known.status === 409 || known.status === 429 || known.status >= 500;
      if (!again || turn >= TRIES) throw known;
      await pause(Math.min(30000, known.wait || 700 * 2 ** turn * (0.75 + Math.random() / 2)), question.signal);
    }
  }
}

/** What a model says aloud to itself first is not its answer. */
const spoken = (text: string) => text.replace(/^\s*<(think|thinking|reasoning)>[\s\S]*?(<\/\1>|$)/i, '');
const where = (s: ModelSettings) => { try { return new URL(address(s)).host; } catch { return s.url ?? s.format; } };
const address = (s: ModelSettings) => (s.url ?? (s.format === 'claude' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1')).replace(/\/+$/, '');
const GO_ON = 'You were cut off. Go on from exactly where you stopped, in the middle of a word if need be. Repeat nothing and explain nothing.';

/** One request, its answer read line by line as it comes. */
async function* lines(settings: ModelSettings, path: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): AsyncGenerator<any> {
  const stop = new AbortController(), patience = (settings.patience ?? 120) * 1000, abort = () => stop.abort(signal!.reason);
  signal?.addEventListener('abort', abort, { once: true });
  let timer = setTimeout(() => stop.abort(new ModelError(`${where(settings)} went quiet for ${patience / 1000} seconds.`)), patience);
  try {
    const res = await fetch(address(settings) + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: stop.signal });
    if (!res.ok) {
      const raw = await res.text().catch(() => ''), said = (() => { try { const j = JSON.parse(raw), one = Array.isArray(j) ? j[0] : j; return one?.error?.message ?? one?.message ?? (typeof one?.error === 'string' ? one.error : raw); } catch { return raw; } })();
      const after = Number(res.headers.get('retry-after')), hint = res.status === 401 || res.status === 403 ? ' Check the key.' : res.status === 404 ? ' Check the address and the name of the model.' : res.status === 413 ? ' The material is too large for this model.' : '';
      throw new ModelError(`${where(settings)} answered ${res.status}: ${String(said).replace(/\s+/g, ' ').slice(0, 300)}${hint}`, res.status, after > 0 ? after * 1000 : 0);
    }
    const reader = res.body!.getReader(), decoder = new TextDecoder();
    for (let rest = '', done = false; !done;) {
      const got = await reader.read(); done = got.done;
      clearTimeout(timer); timer = setTimeout(() => stop.abort(new ModelError(`${where(settings)} went quiet for ${patience / 1000} seconds.`)), patience);
      rest += done ? `${decoder.decode()}\n` : decoder.decode(got.value, { stream: true });
      const all = rest.split(/\r?\n/); rest = all.pop()!;
      for (const line of all) {
        const data = /^data:\s*(.*)$/.exec(line)?.[1] ?? (line.startsWith('{') ? line : '');
        if (!data || data === '[DONE]') continue;
        try { yield JSON.parse(data); } catch { /* a comment or half a line */ }
      }
    }
  } catch (err) { throw stop.signal.aborted && stop.signal.reason instanceof ModelError ? stop.signal.reason : err; } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

interface Got { text: string; cut: boolean }
/** An answer whose line drops half way is gone on with, not begun again: the student may already be watching its first scene. */
async function kept(got: Got, q: Question, read: () => Promise<void>): Promise<Got> {
  try { await read(); } catch (err) { if (q.signal?.aborted || got.text.length < 400 || (err instanceof ModelError && err.status === 400)) throw err; got.cut = true; return got; }
  if (!got.text.trim()) throw new ModelError(got.cut ? 'The model used up its whole answer thinking. Allow longer answers or lower its thinking.' : 'The model sent an empty answer.', got.cut ? 400 : 500);
  return got;
}

async function completions(s: ModelSettings, q: Question, before: string): Promise<Got> {
  const seen = (q.pictures ?? []).map((p) => ({ type: 'image_url', image_url: { url: `data:${p.type};base64,${p.data.toString('base64')}` } }));
  const messages: unknown[] = [{ role: 'system', content: q.system }, { role: 'user', content: seen.length ? [...seen, { type: 'text', text: q.user }] : q.user }];
  if (before) messages.push({ role: 'assistant', content: before }, { role: 'user', content: GO_ON });
  const got: Got = { text: '', cut: false };
  return kept(got, q, async () => { for await (const m of lines(s, '/chat/completions', s.key ? { authorization: `Bearer ${s.key}` } : {}, { model: s.model, stream: true, messages, ...(s.maxTokens ? { max_tokens: s.maxTokens } : {}), ...s.extra }, q.signal)) {
    if (m.error) throw new ModelError(`${where(s)}: ${m.error.message ?? JSON.stringify(m.error).slice(0, 200)}`, Number(m.error.code) || 500);
    const choice = m.choices?.[0], piece = choice?.delta?.content ?? choice?.message?.content;
    if (typeof piece === 'string' && piece) { got.text += piece; q.onText?.(got.text); }
    if (choice?.finish_reason === 'length') got.cut = true;
    if (choice?.finish_reason === 'content_filter' && !got.text) throw new ModelError('The model declined to answer this.', 400);
  } });
}

async function claude(s: ModelSettings, q: Question, before: string): Promise<Got> {
  const seen = (q.pictures ?? []).map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data.toString('base64') } }));
  const messages: unknown[] = [{ role: 'user', content: [...seen, { type: 'text', text: q.user }] }];
  if (before) messages.push({ role: 'assistant', content: before.trimEnd() }, { role: 'user', content: GO_ON });
  const got: Got = { text: '', cut: false };
  // The brief is the same for every lesson, so it is kept on the provider's side and read again for a fraction of the price.
  const body = { model: s.model, max_tokens: s.maxTokens ?? 64000, stream: true, system: [{ type: 'text', text: q.system, cache_control: { type: 'ephemeral' } }], messages, ...s.extra };
  return kept(got, q, async () => { for await (const m of lines(s, '/messages', { 'anthropic-version': '2026-10-21', ...(s.key ? { 'x-api-key': s.key } : {}) }, body, q.signal)) {
    if (m.type === 'error') throw new ModelError(`${where(s)}: ${m.error?.message ?? 'the answer broke off'}`, m.error?.type === 'invalid_request_error' ? 400 : 529);
    if (m.type === 'content_block_delta' && m.delta?.type === 'text_delta') { got.text += m.delta.text; q.onText?.(got.text); }
    if (m.type === 'message_delta') { if (m.delta?.stop_reason === 'max_tokens') got.cut = true; if (m.delta?.stop_reason === 'refusal') throw new ModelError('The model declined to answer this.', 400); }
  } });
}
