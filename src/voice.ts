/**
 * The voice. Without one of these the lesson is spoken by the student's own
 * browser, which is free and needs no key. With one, each sentence comes back
 * as sound, and the drawing keeps time with the sound itself.
 */
export interface Sound { type: string; data: Buffer }
export type Speak = (sentence: string, language: string, signal?: AbortSignal) => Promise<Sound>;

export interface VoiceSettings { url?: string; key?: string; model: string; voice: string; /** How to speak, for voices that take it. */ manner?: string; extra?: Record<string, unknown> }

/** Any voice that speaks the "audio/speech" format: OpenAI, Groq, and programs you run yourself. For another, write a Speak of your own. */
export function connectVoice(settings: VoiceSettings): Speak {
  const base = (settings.url ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
  return async (sentence, _language, signal) => {
    const limit = AbortSignal.timeout(20000);
    const res = await fetch(`${base}/audio/speech`, {
      method: 'POST', signal: signal ? AbortSignal.any([signal, limit]) : limit,
      headers: { 'content-type': 'application/json', ...(settings.key ? { authorization: `Bearer ${settings.key}` } : {}) },
      body: JSON.stringify({ model: settings.model, voice: settings.voice, input: sentence, response_format: 'mp3', ...(settings.manner ? { instructions: settings.manner } : {}), ...settings.extra }),
    });
    if (!res.ok) throw new Error(`The voice at ${new URL(base).host} answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    return { type: res.headers.get('content-type')?.split(';')[0] || 'audio/mpeg', data: Buffer.from(await res.arrayBuffer()) };
  };
}
