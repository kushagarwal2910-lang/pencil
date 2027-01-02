/**
 * Standalone Audio Exporter & On-Demand Client-Side Neural TTS Synthesis for Pencil.
 *
 * - Priority 1: Uses pre-baked Layer 1 neural audio embedded in line.sound (from make --tts auto / .pencil bundle).
 * - Priority 2: On #v1 link pages (no embedded MP3s), synthesizes real spoken neural audio on demand
 *               directly in the browser via @mintplex-labs/piper-tts-web (WASM/ONNX, OPFS cached, zero API key!)
 *               and attaches each clip to line.sound so playback, MP4 muxing, and Audio download reuse it.
 * - Priority 3: If offline & uncached, cleanly falls back to a timed beat-cue WAV/M4A track (never crashes or emits corrupt files).
 */
const AUDIO_SAMPLE_RATE = 48000;
const AUDIO_SENTENCE_PAUSE = 0.2;
const AUDIO_SCENE_PAUSE = 0.55;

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
};

const PIPER_WASM_PATHS = {
  onnxWasm: 'https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/',
  piperData: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
  piperWasm: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
};

let __piperLoader = null;
let __piperSession = null;
let __piperSessionVoice = '';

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
  if (overrideVoice) return overrideVoice;
  const base = String(language || 'en').toLowerCase().split(/[-_]/)[0];
  return PIPER_VOICE_MAP[base] || PIPER_VOICE_MAP.en;
}

/**
 * Ensures every sentence line in `pad` has real spoken audio attached to `line.sound`,
 * synthesizing on demand in-browser via Piper WASM when no pre-baked Layer 1 audio exists.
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

  // Dynamic import of Piper WASM (zero API key, caches voice ONNX model in OPFS after first fetch).
  onProgress({ percent: 4, label: 'Loading in-browser neural voice…' });
  try {
    if (!__piperLoader) {
      const url = options.piperUrl || 'https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web/+esm';
      __piperLoader = Promise.race([
        import(/* @vite-ignore */ url),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Neural TTS CDN timed out')), 12000)),
      ]).catch((err) => { __piperLoader = null; throw err; });
    }
    const tts = await __piperLoader;
    if (!tts?.TtsSession && !tts?.predict) throw new Error('Piper TTS API unavailable');

    const resolvePiperVoice = (lang) => {
      const want = __pickPiperVoice(lang, options.piperVoice);
      const map = tts.PATH_MAP;
      if (!map) return want;
      if (map[want]) return want;
      const base = String(lang || 'en').toLowerCase().split(/[-_]/)[0];
      const match = Object.keys(map).find((k) => k.toLowerCase().startsWith(`${base}_`) && k.includes('medium'))
        || Object.keys(map).find((k) => k.toLowerCase().startsWith(`${base}_`));
      return match || 'en_US-hfc_female-medium';
    };

    const AC = window.AudioContext || window.webkitAudioContext;
    const probeCtx = AC ? new AC() : null;
    let synthesized = 0;
    try {
      for (let k = 0; k < missing.length; k++) {
        __audioCheckAbort(signal);
        const { i, line } = missing[k];
        const voiceId = resolvePiperVoice(line.part?.row?.language || options.language);
        onProgress({
          percent: Math.round(8 + (k / missing.length) * 32),
          label: `Synthesizing voice ${k + 1}/${missing.length}…`,
        });
        let wavBlob = null;
        if (tts.TtsSession) {
          if (!__piperSession || __piperSessionVoice !== voiceId) {
            if (tts.TtsSession._instance && __piperSessionVoice !== voiceId) {
              try { tts.TtsSession._instance = null; } catch { /* ignore */ }
            }
            __piperSession = await tts.TtsSession.create({
              voiceId,
              wasmPaths: options.wasmPaths || PIPER_WASM_PATHS,
            });
            __piperSessionVoice = voiceId;
          }
          wavBlob = await __piperSession.predict(line.say);
        } else {
          wavBlob = await tts.predict({ text: line.say, voiceId });
        }
        if (!wavBlob) continue;
        const arrBuf = await wavBlob.arrayBuffer();
        let durationMs = Math.round(line.slot * 920);
        if (probeCtx) {
          try {
            const decoded = await probeCtx.decodeAudioData(arrBuf.slice(0));
            durationMs = Math.max(300, Math.round(decoded.duration * 1000));
          } catch { /* fallback slot duration */ }
        }
        const sound = { type: wavBlob.type || 'audio/wav', data: __audioBytesToB64(new Uint8Array(arrBuf)), durationMs };
        pad.setLineSound?.(i, sound);
        synthesized++;
      }
    } finally {
      try { await probeCtx?.close?.(); } catch { /* ignore */ }
    }
    if (synthesized > 0) {
      return { ready: true, source: 'piper-wasm', count: synthesized };
    }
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
  view.setUint16(20, 1, true); // PCM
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

/** Synthesizes gentle acoustic beat-pacing chimes at sentence boundaries ONLY if completely offline with no TTS. */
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

/**
 * Exports a single continuous standalone audio track for the entire lesson (all chapters/scenes).
 * Uses Mediabunny AAC (.m4a) when WebCodecs AudioEncoder supports AAC, else universal 16-bit PCM (.wav).
 */
export async function exportLessonAudio(pad, config = {}, onProgress = () => {}) {
  const signal = config.signal;
  const format = config.format || 'auto'; // 'auto' | 'wav' | 'm4a'
  const lines = pad.getLines?.() || [];
  if (!lines.length) throw new Error('No lesson sentences loaded.');

  onProgress({ percent: 5, label: 'Preparing audio track…' });
  let sourceKind = 'embedded';
  if (!pad.hasRecordedAudio?.()) {
    const synth = await ensureVoiceAudio(pad, {
      signal,
      piperUrl: config.piperUrl,
      piperVoice: config.piperVoice,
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

  // Prefer M4A (AAC) via Mediabunny when supported and format !== 'wav'.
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
  globalThis.__pencilEnsureVoiceAudio = ensureVoiceAudio;
  globalThis.__pencilExportAudio = exportLessonAudio;
}
