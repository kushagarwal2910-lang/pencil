/** Which model and voice to use, read from the environment. See .env.example. */
import { connect, type Ask, type ModelSettings } from './llm.ts';
import type { SketchpadOptions } from './explain.ts';
import { connectVoice } from './voice.ts';

export function optionsFrom(env: Record<string, string | undefined>): SketchpadOptions {
  const get = (name: string) => env[`SKETCHPAD_${name}`]?.trim() || undefined;
  const model = get('MODEL'), format = get('FORMAT') ?? 'openai';
  if (!model) throw new Error('No model is set. Copy .env.example to .env and fill in SKETCHPAD_MODEL, with SKETCHPAD_URL and SKETCHPAD_KEY where your model needs them.');
  if (format !== 'openai' && format !== 'claude') throw new Error('SKETCHPAD_FORMAT is "openai" or "claude".');
  let extra: Record<string, unknown> | undefined;
  try { extra = get('EXTRA') ? JSON.parse(get('EXTRA')!) : undefined; } catch { throw new Error('SKETCHPAD_EXTRA is not JSON.'); }
  const base: ModelSettings = { format, url: get('URL'), key: get('KEY'), model, maxTokens: Number(get('MAX_TOKENS')) || undefined, extra };
  const other = (name: string): Ask | undefined => (get(name) ? connect({ ...base, model: get(name)! }) : undefined);
  const voice = get('VOICE') && get('VOICE_MODEL') ? connectVoice({ url: get('VOICE_URL') ?? get('URL'), key: get('VOICE_KEY') ?? get('KEY'), model: get('VOICE_MODEL')!, voice: get('VOICE')! }) : undefined;
  return { model: connect(base), checker: get('CHECKER') === 'none' ? 'none' : other('CHECKER'), reader: other('READER'), voice, room: Number(get('ROOM')) || undefined };
}
