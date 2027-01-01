/**
 * Layer 1 Pre-Baked Neural TTS (zero API key).
 *
 * Uses Microsoft Edge's neural voices at build time so every mobile WebView
 * (iOS WKWebView, Android WebView, Gemini/Claude/ChatGPT mobile) plays audio
 * through standard HTML5 <audio> / Web Audio — never hitting broken
 * window.speechSynthesis APIs — AND supplies exact audio buffers for MP4 export.
 *
 * Strategy:
 *   1. Try Node `edge-tts-universal` (with strict timeout).
 *   2. Fallback to Python `edge-tts` (if installed; returns WordBoundary timing too).
 *   3. Optionally transcode to lean mono MP3 (e.g. 24k/32k) via ffmpeg when requested.
 *   4. In `auto` mode, gracefully return null if offline so Layer 2/3 handles playback.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface WordTiming { text: string; offsetMs: number; durationMs: number }
export interface NeuralSound {
  type: string;
  data: Buffer;
  voice: string;
  durationMs?: number;
  words?: WordTiming[];
}
export interface SynthesizeOptions {
  voice?: string;
  rate?: string;
  pitch?: string;
  bitrate?: string;
  timeoutMs?: number;
  retries?: number;
  provider?: 'auto' | 'node' | 'python';
}

export const DEFAULT_VOICES: Record<string, string> = {
  en: 'en-US-EmmaMultilingualNeural',
  'en-in': 'en-IN-NeerjaExpressiveNeural',
  'en-gb': 'en-GB-SoniaNeural',
  hi: 'hi-IN-SwaraNeural',
  es: 'es-ES-ElviraNeural',
  ar: 'ar-SA-ZariyahNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  ja: 'ja-JP-NanamiNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  pt: 'pt-BR-FranciscaNeural',
  ko: 'ko-KR-SunHiNeural',
  ru: 'ru-RU-SvetlanaNeural',
  it: 'it-IT-ElsaNeural',
  bn: 'bn-IN-TanishaaNeural',
  ta: 'ta-IN-PallaviNeural',
  te: 'te-IN-ShrutiNeural',
  mr: 'mr-IN-AarohiNeural',
  gu: 'gu-IN-DhwaniNeural',
  tr: 'tr-TR-EmelNeural',
  id: 'id-ID-GadisNeural',
  vi: 'vi-VN-HoaiMyNeural',
  nl: 'nl-NL-ColetteNeural',
  pl: 'pl-PL-ZofiaNeural',
  uk: 'uk-UA-PolinaNeural',
  ur: 'ur-PK-UzmaNeural',
};

export function pickVoiceForLanguage(language = 'en', override?: string): string {
  if (override?.trim()) return override.trim();
  const norm = String(language || 'en').toLowerCase().replace('_', '-').trim();
  if (DEFAULT_VOICES[norm]) return DEFAULT_VOICES[norm];
  const base = norm.split('-')[0] || 'en';
  return DEFAULT_VOICES[base] ?? DEFAULT_VOICES.en!;
}

const cleanForSpeech = (text: string) => String(text ?? '')
  .replace(/\s+/g, ' ')
  .replace(/[→⇒]/g, ' to ')
  .replace(/[×·]/g, ' times ')
  .replace(/²/g, ' squared ')
  .replace(/³/g, ' cubed ')
  .trim();

function runWithTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error(`TTS timed out after ${timeoutMs}ms`)), timeoutMs);
  timer.unref?.();
  return fn(ac.signal).finally(() => clearTimeout(timer));
}

async function synthesizeViaNode(text: string, voice: string, opts: SynthesizeOptions): Promise<NeuralSound> {
  return runWithTimeout(async (signal) => {
    const mod: any = await import('edge-tts-universal');
    const Communicate = mod.Communicate ?? mod.IsomorphicCommunicate ?? mod.UniversalCommunicate;
    if (!Communicate) throw new Error('edge-tts-universal Communicate export missing');
    const comm = new Communicate(text, { voice, rate: opts.rate ?? '+0%', pitch: opts.pitch ?? '+0Hz' });
    const chunks: Buffer[] = [];
    const words: WordTiming[] = [];
    let endMs = 0;
    const onAbort = () => { try { comm.close?.(); } catch { /* ignore */ } };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      for await (const ch of comm.stream()) {
        if (signal.aborted) throw signal.reason ?? new Error('aborted');
        if (ch?.type === 'audio' && ch.data) {
          chunks.push(Buffer.isBuffer(ch.data) ? ch.data : Buffer.from(ch.data));
        } else if (ch?.type === 'WordBoundary' && ch.text) {
          // Edge ticks are 100-nanosecond units.
          const offsetMs = Math.round(Number(ch.offset ?? 0) / 10000);
          const durationMs = Math.round(Number(ch.duration ?? 0) / 10000);
          words.push({ text: String(ch.text), offsetMs, durationMs });
          endMs = Math.max(endMs, offsetMs + durationMs);
        }
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
    const data = Buffer.concat(chunks);
    if (!data.length) throw new Error('edge-tts-universal returned empty audio');
    return { type: 'audio/mpeg', data, voice, durationMs: endMs || undefined, words: words.length ? words : undefined };
  }, opts.timeoutMs ?? 8000);
}

const PY_TTS_SCRIPT = `
import asyncio, json, sys, edge_tts
async def main():
    text, voice, rate, pitch, out_mp3 = sys.argv[1:6]
    comm = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    audio = bytearray()
    words = []
    end_ms = 0
    async for ch in comm.stream():
        t = ch.get("type")
        if t == "audio" and ch.get("data"):
            audio.extend(ch["data"])
        elif t == "WordBoundary":
            off = round(int(ch.get("offset", 0)) / 10000)
            dur = round(int(ch.get("duration", 0)) / 10000)
            words.append({"text": str(ch.get("text", "")), "offsetMs": off, "durationMs": dur})
            if off + dur > end_ms:
                end_ms = off + dur
    if not audio:
        raise RuntimeError("empty audio")
    with open(out_mp3, "wb") as f:
        f.write(audio)
    print(json.dumps({"durationMs": end_ms, "words": words}))
asyncio.run(main())
`;

function spawnCollect(bin: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try { child.kill(); } catch { /* ignore */ }
      reject(new Error(`${bin} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', (b) => { stdout += String(b); });
    child.stderr.on('data', (b) => { stderr += String(b); });
    child.on('error', (err) => { if (!finished) { finished = true; clearTimeout(timer); reject(err); } });
    child.on('close', (code) => { if (!finished) { finished = true; clearTimeout(timer); done({ code: code ?? 1, stdout, stderr }); } });
  });
}

let cachedPythonBin: string | null | undefined;
async function findPythonWithEdgeTts(): Promise<string | null> {
  if (cachedPythonBin !== undefined) return cachedPythonBin;
  for (const bin of ['python', 'python3', 'py']) {
    try {
      const r = await spawnCollect(bin, ['-c', 'import edge_tts; print("OK")'], 5000);
      if (r.code === 0 && r.stdout.includes('OK')) {
        cachedPythonBin = bin;
        return bin;
      }
    } catch { /* try next */ }
  }
  cachedPythonBin = null;
  return null;
}

async function synthesizeViaPython(text: string, voice: string, opts: SynthesizeOptions): Promise<NeuralSound> {
  const py = await findPythonWithEdgeTts();
  if (!py) throw new Error('Python edge-tts is not installed');
  const dir = mkdtempSync(join(tmpdir(), 'pencil-tts-'));
  const outMp3 = join(dir, 'out.mp3');
  try {
    const r = await spawnCollect(py, ['-c', PY_TTS_SCRIPT, text, voice, opts.rate ?? '+0%', opts.pitch ?? '+0Hz', outMp3], opts.timeoutMs ?? 15000);
    if (r.code !== 0 || !existsSync(outMp3)) {
      throw new Error(`Python edge-tts failed (${r.code}): ${(r.stderr || r.stdout).trim().slice(0, 240)}`);
    }
    const data = readFileSync(outMp3);
    if (!data.length) throw new Error('Python edge-tts wrote empty audio');
    let meta: { durationMs?: number; words?: WordTiming[] } = {};
    try { meta = JSON.parse(r.stdout.trim().split(/\r?\n/).at(-1) || '{}'); } catch { /* ignore */ }
    return { type: 'audio/mpeg', data, voice, durationMs: meta.durationMs || undefined, words: meta.words?.length ? meta.words : undefined };
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function maybeTranscode(sound: NeuralSound, bitrate?: string): Promise<NeuralSound> {
  if (!bitrate || bitrate === 'native') return sound;
  const dir = mkdtempSync(join(tmpdir(), 'pencil-mp3-'));
  const inFile = join(dir, 'in.mp3');
  const outFile = join(dir, 'out.mp3');
  try {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(inFile, sound.data);
    const r = await spawnCollect('ffmpeg', ['-y', '-loglevel', 'error', '-i', inFile, '-ac', '1', '-ar', '24000', '-b:a', bitrate, outFile], 15000);
    if (r.code === 0 && existsSync(outFile)) {
      const data = readFileSync(outFile);
      if (data.length > 0 && data.length < sound.data.length) return { ...sound, data };
    }
  } catch { /* keep original if ffmpeg unavailable */ } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  return sound;
}

/** Synthesize a single sentence using Node edge-tts-universal, with Python edge-tts fallback. */
export async function synthesizeSentence(text: string, language = 'en', opts: SynthesizeOptions = {}): Promise<NeuralSound> {
  const spoken = cleanForSpeech(text);
  if (!spoken) throw new Error('Cannot synthesize empty text');
  const voice = pickVoiceForLanguage(language, opts.voice);
  const retries = Math.max(0, opts.retries ?? 1);
  const provider = opts.provider ?? 'auto';
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    // When provider=auto, prefer Python edge-tts if present (more reliable handshake), else Node.
    const tryOrder = provider === 'node' ? ['node'] : provider === 'python' ? ['python'] : (await findPythonWithEdgeTts()) ? ['python', 'node'] : ['node', 'python'];
    for (const p of tryOrder) {
      try {
        const raw = p === 'python'
          ? await synthesizeViaPython(spoken, voice, opts)
          : await synthesizeViaNode(spoken, voice, opts);
        return await maybeTranscode(raw, opts.bitrate);
      } catch (err) {
        lastErr = err;
      }
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? 'Neural TTS failed'));
}

export interface EmbeddedSound {
  type: string;
  data: string;
  durationMs?: number;
  voice?: string;
  words?: WordTiming[];
}

/**
 * Synthesize all sentences in a part with bounded concurrency (default 3).
 * Failed sentences return null so the player smoothly falls back to Layer 2/3.
 */
export async function synthesizePartSounds(
  say: string[],
  language = 'en',
  opts: SynthesizeOptions & { concurrency?: number; onWarn?: (msg: string) => void } = {},
): Promise<Array<EmbeddedSound | null>> {
  const out: Array<EmbeddedSound | null> = new Array(say.length).fill(null);
  const limit = Math.max(1, Math.min(4, opts.concurrency ?? 3));
  let next = 0;
  let consecutiveFailures = 0;

  async function worker() {
    while (next < say.length) {
      const i = next++;
      if (consecutiveFailures >= 3) break;
      try {
        const got = await synthesizeSentence(say[i]!, language, opts);
        consecutiveFailures = 0;
        out[i] = {
          type: got.type,
          data: got.data.toString('base64'),
          ...(got.durationMs ? { durationMs: got.durationMs } : {}),
          voice: got.voice,
          ...(got.words ? { words: got.words } : {}),
        };
      } catch (err) {
        consecutiveFailures++;
        opts.onWarn?.(`Neural TTS skipped sentence ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, say.length) }, () => worker()));
  return out;
}
