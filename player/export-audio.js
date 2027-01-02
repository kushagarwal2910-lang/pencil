/**
 * 4-Tier Real-Audio Synthesis & Standalone Audio Exporter for Pencil.
 *
 * - Tier A: Pre-baked embedded audio (line.sound.data from Tier 1 CLI / Gemini Task Mode).
 * - Tier C: Optional zero-cost Cloudflare Edge-TTS Worker proxy (100+ studio voices <300ms).
 * - Tier B: 100% client-side offline neural TTS via @mintplex-labs/piper-tts-web (WASM/ONNX)
 *           with automatic OPFS caching + direct HuggingFace rhasspy/piper-voices support
 *           for Hindi (hi_IN-pratham-medium, hi_IN-rohan-medium) and 35+ languages!
 * - Fallback: Timed beat-cue audio ONLY when completely offline with zero cached models.
 */
const AUDIO_SAMPLE_RATE = 48000;
const AUDIO_SENTENCE_PAUSE = 0.2;
const AUDIO_SCENE_PAUSE = 0.55;
export const DEFAULT_TTS_PROXY = 'https://pencil-tts-proxy.kush-pencil.workers.dev';

const PIPER_VOICE_MAP = {
  en: 'en_US-hfc_female-medium',
  hi: 'hi_IN-pratham-medium',
  es: 'es_ES-davefx-medium',
  fr: 'fr_FR-siwis-medium',
  de: 'de_DE-thorsten-medium',
  ar: 'ar_JO-kareem-medium',
  pt: 'pt_BR-faber-medium',
  ru: 'ru_RU-dmitri-medium',
  it: 'it_IT-paola-medium',
  zh: 'zh_CN-huayan-medium',
  nl: 'nl_NL-mls-medium',
  pl: 'pl_PL-darkman-medium',
  uk: 'uk_UK-ukrainian_tts-medium',
  tr: 'tr_TR-dfki-medium',
  vi: 'vi_VN-vais1000-medium',
  ne: 'ne_NP-google-medium',
};

// Voices hosted on official HuggingFace rhasspy/piper-voices that are missing from diffusionstudio's older mirror.
const RHASSPY_EXTRA_VOICES = {
  'hi_IN-pratham-medium': 'hi/hi_IN/pratham/medium/hi_IN-pratham-medium.onnx',
  'hi_IN-rohan-medium': 'hi/hi_IN/rohan/medium/hi_IN-rohan-medium.onnx',
  'hi_IN-priyamvada-medium': 'hi/hi_IN/priyamvada/medium/hi_IN-priyamvada-medium.onnx',
};
const RHASSPY_HF_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

const PIPER_WASM_PATHS = {
  onnxWasm: 'https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/',
  piperData: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
  piperWasm: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
};

let __piperLoader = null;
let __piperSession = null;
let __piperSessionVoice = '';
let __piperMutex = Promise.resolve();
const __sentenceAudioCache = new Map();

function __audioCheckAbort(signal) {
  if (signal?.aborted) {
    const err = new Error('Export cancelled');
    err.name = 'AbortError';
    throw err;
  }
}

function __audioB64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function __audioBytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function __audioSlug(text) {
  return String(text || 'pencil-lesson').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'pencil-lesson';
}

function __pickPiperVoice(language, overrideVoice) {
  if (overrideVoice && overrideVoice !== 'auto') return overrideVoice;
  const base = String(language || 'en').toLowerCase().split(/[-_]/)[0];
  return PIPER_VOICE_MAP[base] || PIPER_VOICE_MAP.en;
}

function __normProxySetting(val) {
  const s = String(val || '').trim();
  if (!s) return null;
  if (/^(off|none|false|0)$/i.test(s)) return '';
  return /^https?:\/\//i.test(s) ? s : null;
}

export function getConfiguredTtsProxy(explicitUrl) {
  const e = __normProxySetting(explicitUrl);
  if (e !== null) return e;
  if (typeof globalThis !== 'undefined') {
    const g = __normProxySetting(globalThis.__PENCIL_TTS_PROXY__);
    if (g !== null) return g;
  }
  try {
    const qp = __normProxySetting(new URLSearchParams(location.search).get('ttsProxy'));
    if (qp !== null) return qp;
  } catch { /* ignore */ }
  try {
    const ls = __normProxySetting(window.localStorage?.getItem('pencil-tts-proxy'));
    if (ls !== null) return ls;
  } catch { /* ignore */ }
  return DEFAULT_TTS_PROXY;
}

async function __writeOpfsPiperFile(filename, blob) {
  if (!navigator.storage?.getDirectory) return false;
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('piper', { create: true });
  const fh = await dir.getFileHandle(filename, { create: true });
  const writable = await fh.createWritable();
  await writable.write(blob);
  await writable.close();
  return true;
}

async function __hasOpfsPiperFile(filename) {
  try {
    if (!navigator.storage?.getDirectory) return false;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('piper', { create: true });
    const fh = await dir.getFileHandle(filename);
    const f = await fh.getFile();
    return f.size > 100;
  } catch {
    return false;
  }
}

/** Pre-cache official rhasspy/piper-voices ONNX + JSON into OPFS so Hindi & new languages work natively in piper-tts-web. */
async function __ensureRhasspyVoiceInOpfs(voiceId, onProgress) {
  const rel = RHASSPY_EXTRA_VOICES[voiceId];
  if (!rel) return;
  const onnxName = rel.split('/').at(-1);
  const jsonName = `${onnxName}.json`;
  if (!(await __hasOpfsPiperFile(jsonName))) {
    const r = await fetch(`${RHASSPY_HF_BASE}/${rel}.json`);
    if (!r.ok) throw new Error(`Voice config fetch failed (${r.status})`);
    await __writeOpfsPiperFile(jsonName, await r.blob());
  }
  if (!(await __hasOpfsPiperFile(onnxName))) {
    onProgress?.({ percent: 10, label: `Downloading ${voiceId.split('-')[0]} voice model (cached offline)…` });
    const r = await fetch(`${RHASSPY_HF_BASE}/${rel}`);
    if (!r.ok) throw new Error(`Voice model fetch failed (${r.status})`);
    await __writeOpfsPiperFile(onnxName, await r.blob());
  }
}

async function __probeDurationMs(arrBuf, fallbackMs = 2500) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return fallbackMs;
    const ctx = new AC();
    try {
      const dec = await ctx.decodeAudioData(arrBuf.slice(0));
      return Math.max(300, Math.round(dec.duration * 1000));
    } finally {
      try { await ctx.close(); } catch { /* ignore */ }
    }
  } catch {
    return fallbackMs;
  }
}

/**
 * Synthesizes ONE sentence into `{ type, data (base64), durationMs, source }`.
 * Priority: in-memory cache -> Tier C Cloudflare Edge-TTS proxy (if configured) -> Tier B Piper WASM (EN/HI/35+ langs).
 */
export async function synthesizeSentenceAudio(text, language = 'en', options = {}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;
  const lang = String(language || 'en').toLowerCase();
  const voiceKey = `${lang}|${options.piperVoice || 'auto'}|${cleanText}`;
  if (__sentenceAudioCache.has(voiceKey)) return __sentenceAudioCache.get(voiceKey);

  // Tier C — Zero-cost Cloudflare Edge-TTS Worker proxy (<500ms studio voices in 100+ languages).
  const proxyUrl = getConfiguredTtsProxy(options.ttsProxyUrl);
  if (proxyUrl) {
    try {
      __audioCheckAbort(options.signal);
      const ctrl = new AbortController();
      const onOuterAbort = () => ctrl.abort();
      options.signal?.addEventListener?.('abort', onOuterAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(), options.proxyTimeoutMs || 8000);
      try {
        const res = await fetch(proxyUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: cleanText, language: lang, voice: options.edgeVoice || '' }),
          signal: ctrl.signal,
        });
        if (res.ok) {
          const mime = res.headers.get('content-type') || 'audio/mpeg';
          const arrBuf = await res.arrayBuffer();
          if (arrBuf.byteLength > 200) {
            const durationMs = await __probeDurationMs(arrBuf, Math.max(1200, cleanText.split(/\s+/).length * 420));
            const clip = { type: mime.split(';')[0], data: __audioBytesToB64(new Uint8Array(arrBuf)), durationMs, source: 'edge-worker' };
            __sentenceAudioCache.set(voiceKey, clip);
            return clip;
          }
        }
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener?.('abort', onOuterAbort);
      }
    } catch (err) {
      if (options.signal?.aborted) throw err;
      /* fall through cleanly to Tier B Piper WASM */
    }
  }
  if (options.proxyOnly) return null;

  // Tier B — 100% Client-Side Offline Neural TTS (Piper VITS ONNX/WASM, serialized via mutex).
  const runPiper = async () => {
    __audioCheckAbort(options.signal);
    if (__sentenceAudioCache.has(voiceKey)) return __sentenceAudioCache.get(voiceKey);

    if (!__piperLoader) {
      const url = options.piperUrl || 'https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web/+esm';
      __piperLoader = Promise.race([
        import(/* @vite-ignore */ url),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Neural voice loader timed out')), 15000)),
      ]).catch((err) => { __piperLoader = null; throw err; });
    }
    const tts = await __piperLoader;
    if (!tts?.TtsSession && !tts?.predict) throw new Error('Piper TTS unavailable');

    // Register rhasspy extra voices (Hindi etc.) on PATH_MAP so TtsSession recognizes them.
    if (tts.PATH_MAP) {
      for (const [k, v] of Object.entries(RHASSPY_EXTRA_VOICES)) {
        if (!tts.PATH_MAP[k]) tts.PATH_MAP[k] = v;
      }
    }

    let voiceId = __pickPiperVoice(lang, options.piperVoice);
    if (tts.PATH_MAP && !tts.PATH_MAP[voiceId]) {
      const base = lang.split(/[-_]/)[0];
      voiceId = Object.keys(tts.PATH_MAP).find((k) => k.toLowerCase().startsWith(`${base}_`) && k.includes('medium'))
        || Object.keys(tts.PATH_MAP).find((k) => k.toLowerCase().startsWith(`${base}_`))
        || 'en_US-hfc_female-medium';
    }

    if (RHASSPY_EXTRA_VOICES[voiceId]) {
      await __ensureRhasspyVoiceInOpfs(voiceId, options.onProgress);
    }

    let wavBlob = null;
    if (tts.TtsSession) {
      if (!__piperSession || __piperSessionVoice !== voiceId) {
        if (tts.TtsSession._instance && __piperSessionVoice !== voiceId) {
          try { tts.TtsSession._instance = null; } catch { /* ignore */ }
        }
        __piperSession = await tts.TtsSession.create({
          voiceId,
          wasmPaths: options.wasmPaths || PIPER_WASM_PATHS,
          progress: (p) => {
            if (p?.total) {
              const pct = Math.round((p.loaded / p.total) * 100);
              options.onProgress?.({ percent: Math.min(35, Math.round(pct * 0.35)), label: `Loading voice (${pct}%)…` });
            }
          },
        });
        __piperSessionVoice = voiceId;
      }
      wavBlob = await __piperSession.predict(cleanText);
    } else {
      wavBlob = await tts.predict({ text: cleanText, voiceId });
    }
    if (!wavBlob) throw new Error('Empty audio output');
    const arrBuf = await wavBlob.arrayBuffer();
    const durationMs = await __probeDurationMs(arrBuf, Math.max(1200, cleanText.split(/\s+/).length * 420));
    const clip = { type: wavBlob.type || 'audio/wav', data: __audioBytesToB64(new Uint8Array(arrBuf)), durationMs, source: 'piper-wasm', voiceId };
    __sentenceAudioCache.set(voiceKey, clip);
    return clip;
  };

  const p = __piperMutex.then(runPiper, runPiper);
  __piperMutex = p.catch(() => {});
  return p;
}

/**
 * Ensures every sentence line in `pad` has real spoken audio attached to `line.sound`,
 * using Tier A embedded -> Tier C Edge Worker -> Tier B Piper WASM.
 */
export async function ensureVoiceAudio(pad, options = {}) {
  const signal = options.signal;
  const onProgress = options.onProgress || (() => {});
  const lines = pad.getLines?.() || [];
  if (!lines.length) return { ready: false, source: 'empty', count: 0 };

  const missing = [];
  lines.forEach((l, i) => {
    if (!l.sound?.data) missing.push({ i, line: l });
  });
  if (!missing.length) return { ready: true, source: 'embedded', count: lines.length };

  onProgress({ percent: 4, label: 'Preparing neural voice…' });
  let synthesized = 0;
  let lastSource = 'piper-wasm';
  try {
    for (let k = 0; k < missing.length; k++) {
      __audioCheckAbort(signal);
      const { i, line } = missing[k];
      const lang = options.language || line.part?.row?.language || 'en';
      onProgress({
        percent: Math.round(8 + (k / missing.length) * 34),
        label: `Synthesizing voice ${k + 1}/${missing.length}…`,
      });
      const clip = await synthesizeSentenceAudio(line.say, lang, {
        signal,
        piperUrl: options.piperUrl,
        piperVoice: options.piperVoice,
        ttsProxyUrl: options.ttsProxyUrl,
        onProgress,
      });
      if (clip?.data) {
        pad.setLineSound?.(i, clip);
        lastSource = clip.source || 'piper-wasm';
        synthesized++;
      }
    }
    if (synthesized > 0) return { ready: true, source: lastSource, count: synthesized };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    return { ready: false, source: 'unavailable', error: err?.message || String(err), count: 0 };
  }
  return { ready: false, source: 'unavailable', count: 0 };
}

/** Pure-JS 16-bit PCM RIFF WAV encoder (zero external dependencies, playable everywhere). */
export function encodeWavBlob(audioBuffer) {
  const numCh = Math.min(2, audioBuffer.numberOfChannels || 1);
  const sampleRate = audioBuffer.sampleRate || AUDIO_SAMPLE_RATE;
  const length = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = length * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let c = 0; c < numCh; c++) channels.push(audioBuffer.getChannelData(c));
  let off = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function buildBeatCueBuffer(lines) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC) throw new Error('Web Audio API unavailable in this browser.');
  let cursor = 0;
  const cues = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const nextPart = lines[i + 1]?.part !== l.part;
    cues.push({ at: cursor, sceneStart: l.k === 0 });
    cursor += Math.max(1.2, l.slot * 0.92) + (nextPart ? AUDIO_SCENE_PAUSE : AUDIO_SENTENCE_PAUSE);
  }
  const totalSec = Math.max(1, cursor);
  const offline = new OAC(2, Math.ceil(totalSec * AUDIO_SAMPLE_RATE), AUDIO_SAMPLE_RATE);
  for (const cue of cues) {
    const osc = offline.createOscillator();
    const gain = offline.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(cue.sceneStart ? 523.25 : 440, cue.at);
    gain.gain.setValueAtTime(0.0001, cue.at);
    gain.gain.exponentialRampToValueAtTime(0.14, cue.at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, cue.at + 0.24);
    osc.connect(gain);
    gain.connect(offline.destination);
    osc.start(cue.at);
    osc.stop(cue.at + 0.26);
  }
  return offline.startRendering();
}

export async function exportLessonAudio(pad, config = {}, onProgress = () => {}) {
  const signal = config.signal;
  const format = config.format || 'auto';
  const lines = pad.getLines?.() || [];
  if (!lines.length) throw new Error('No lesson sentences loaded.');

  onProgress({ percent: 5, label: 'Preparing audio track…' });
  let sourceKind = 'embedded';
  if (!pad.hasRecordedAudio?.()) {
    const synth = await ensureVoiceAudio(pad, {
      signal,
      language: config.language,
      piperUrl: config.piperUrl,
      piperVoice: config.piperVoice,
      ttsProxyUrl: config.ttsProxyUrl,
      onProgress: (p) => onProgress({ percent: p.percent, label: p.label }),
    });
    sourceKind = synth.source;
  }

  __audioCheckAbort(signal);
  const freshLines = pad.getLines?.() || [];
  const hasRealAudio = freshLines.some((l) => Boolean(l.sound?.data));
  let masterAudio = null;

  if (hasRealAudio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC || !OAC) throw new Error('Web Audio API unavailable.');
    const decodeCtx = new AC({ sampleRate: AUDIO_SAMPLE_RATE });
    const decoded = [];
    let cursor = 0;
    try {
      for (let i = 0; i < freshLines.length; i++) {
        __audioCheckAbort(signal);
        const l = freshLines[i];
        onProgress({ percent: Math.round(45 + (i / freshLines.length) * 35), label: `Stitching audio ${i + 1}/${freshLines.length}…` });
        let buf = null;
        if (l.sound?.data) {
          try { buf = await decodeCtx.decodeAudioData(__audioB64ToBuf(l.sound.data)); } catch { buf = null; }
        }
        const nextDiffPart = freshLines[i + 1]?.part !== l.part;
        const pause = nextDiffPart ? AUDIO_SCENE_PAUSE : AUDIO_SENTENCE_PAUSE;
        const dur = buf ? buf.duration : Math.max(1.2, l.slot * 0.92);
        if (buf) decoded.push({ buf, at: cursor });
        cursor += dur + pause;
      }
    } finally {
      try { await decodeCtx.close(); } catch { /* ignore */ }
    }
    if (decoded.length) {
      const offline = new OAC(2, Math.max(1, Math.ceil(cursor * AUDIO_SAMPLE_RATE)), AUDIO_SAMPLE_RATE);
      for (const { buf, at } of decoded) {
        const src = offline.createBufferSource();
        src.buffer = buf;
        src.connect(offline.destination);
        src.start(at);
      }
      masterAudio = await offline.startRendering();
    }
  }

  if (!masterAudio) {
    sourceKind = 'beat-cue-fallback';
    onProgress({ percent: 70, label: 'Offline — generating timed beat-cue audio…' });
    masterAudio = await buildBeatCueBuffer(freshLines);
  }

  __audioCheckAbort(signal);
  const title = pad.getLessons?.()?.[0]?.title || document.title || 'pencil-lesson';
  const mb = globalThis.__PencilMediabunny;

  if (format !== 'wav' && mb?.Output && mb?.Mp4OutputFormat && mb?.AudioBufferSource && typeof AudioEncoder === 'function') {
    let aacOk = false;
    try {
      const sup = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: masterAudio.sampleRate, numberOfChannels: masterAudio.numberOfChannels, bitrate: 128000 });
      aacOk = Boolean(sup?.supported);
    } catch { aacOk = false; }
    if (aacOk) {
      try {
        onProgress({ percent: 90, label: 'Encoding M4A audio…' });
        const output = new mb.Output({
          format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
          target: new mb.BufferTarget(),
        });
        const src = new mb.AudioBufferSource({ codec: 'aac', bitrate: 128000 });
        output.addAudioTrack(src);
        await output.start();
        await src.add(masterAudio);
        await output.finalize();
        const blob = new Blob([output.target.buffer], { type: 'audio/mp4' });
        onProgress({ percent: 100, label: 'Done' });
        return {
          blob,
          filename: `${__audioSlug(title)}-audio.m4a`,
          mime: 'audio/mp4',
          duration: masterAudio.duration,
          source: sourceKind,
        };
      } catch { /* fall back cleanly to WAV */ }
    }
  }

  onProgress({ percent: 92, label: 'Encoding WAV audio…' });
  const blob = encodeWavBlob(masterAudio);
  onProgress({ percent: 100, label: 'Done' });
  return {
    blob,
    filename: `${__audioSlug(title)}-audio.wav`,
    mime: 'audio/wav',
    duration: masterAudio.duration,
    source: sourceKind,
  };
}

if (typeof globalThis !== 'undefined') {
  globalThis.__pencilSynthesizeSentence = synthesizeSentenceAudio;
  globalThis.__pencilEnsureVoiceAudio = ensureVoiceAudio;
  globalThis.__pencilExportAudio = exportLessonAudio;
}
