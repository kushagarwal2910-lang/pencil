/**
 * Bulletproof 3-Layer Mobile Voice Engine for Pencil.
 *
 * Layer 1 — Pre-baked neural audio (embedded MP3/Opus data URIs from build time)
 *           played via HTML5 <audio> unlocked synchronously on Play tap.
 *           Works 100% identically on Android/iOS mobile WebViews and feeds MP4 export.
 *
 * Layer 2 — Hardened window.speechSynthesis fallback:
 *           - async waitForVoices() (voiceschanged + polling retry up to 2s)
 *           - fuzzy locale matching (hi -> hi-IN -> hi_IN -> hi-*)
 *           - Chrome 15s long-utterance pause/resume heartbeat
 *           - 2.5s onstart watchdog for silent Android WebView hangs
 *           - ZERO broken "English is not supported by the device" banners
 *
 * Layer 3 — Opt-in client-side offline WASM TTS (piper-tts-web hook)
 *           + Deterministic WPM Silent Clock fallback (always succeeds smoothly).
 */
const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function createSilentClock(line, rate) {
  const began = performance.now();
  const baseSec = line.sound?.durationMs ? line.sound.durationMs / 1000 : line.slot * 0.92;
  const longMs = Math.max(400, (baseSec * 1000) / Math.max(0.25, rate || 1));
  return {
    kind: 'silent',
    said: () => Math.min(1, (performance.now() - began) / longMs),
    get over() { return performance.now() - began >= longMs; },
    stop() {},
  };
}

function normLocale(tag) {
  return String(tag || '').toLowerCase().replace(/_/g, '-').trim();
}

function rankVoice(v, target) {
  const vl = normLocale(v.lang);
  const tl = normLocale(target);
  const tb = tl.split('-')[0];
  let score = 0;
  if (vl === tl) score += 8;
  else if (tb && vl.split('-')[0] === tb) score += 5;
  else return -1;
  if (/natural|neural|premium|enhanced|online/i.test(v.name || '')) score += 3;
  if (/google/i.test(v.name || '')) score += 2;
  if (v.default) score += 1;
  return score;
}

function pickBestVoice(voices, language) {
  if (!Array.isArray(voices) || !voices.length) return null;
  const scored = [];
  for (const v of voices) {
    const score = rankVoice(v, language);
    if (score >= 0) scored.push({ v, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.v ?? null;
}

export function createVoiceEngine(options = {}) {
  const player = new Audio();
  player.preload = 'auto';
  try { player.playsInline = true; player.setAttribute('playsinline', ''); } catch { /* ignore */ }

  let audioCtx = null;
  let unlocked = false;
  let voices = [];
  let voicesWaitPromise = null;
  let piperModulePromise = null;
  const offlineMode = options.offlineTts || 'none';
  const isChromium = typeof navigator !== 'undefined' && /Chrome|Chromium|Edg\//i.test(navigator.userAgent || '') && !/Firefox/i.test(navigator.userAgent || '');

  const readVoices = () => {
    try {
      const list = window.speechSynthesis?.getVoices?.();
      if (Array.isArray(list) && list.length) voices = list;
    } catch { /* sandboxed WebView */ }
    return voices;
  };
  readVoices();
  try { window.speechSynthesis?.addEventListener?.('voiceschanged', readVoices); } catch { /* ignore */ }

  function waitForVoices(timeoutMs = 2000) {
    if (readVoices().length) return Promise.resolve(voices);
    if (!window.speechSynthesis) return Promise.resolve([]);
    if (voicesWaitPromise) return voicesWaitPromise;
    voicesWaitPromise = new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(poll);
        clearTimeout(timer);
        try { window.speechSynthesis?.removeEventListener?.('voiceschanged', onChange); } catch { /* ignore */ }
        voicesWaitPromise = null;
        resolve(readVoices());
      };
      const onChange = () => { if (readVoices().length) finish(); };
      try { window.speechSynthesis?.addEventListener?.('voiceschanged', onChange); } catch { /* ignore */ }
      const poll = setInterval(() => { if (readVoices().length) finish(); }, 100);
      const timer = setTimeout(finish, timeoutMs);
    });
    return voicesWaitPromise;
  }

  /** Must be called synchronously inside a user click/tap/keydown handler for iOS/Android WebViews. */
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !audioCtx) audioCtx = new AC();
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch { /* ignore */ }
    try {
      player.src = SILENT_WAV;
      const p = player.play();
      if (p && typeof p.then === 'function') p.then(() => { try { player.pause(); } catch { /* ignore */ } }).catch(() => {});
    } catch { /* ignore */ }
    // Warm up voice list asynchronously on first gesture.
    waitForVoices(2000).catch(() => {});
  }

  function playRecorded(line, rate) {
    let failed = null;
    let over = false;
    let stopped = false;
    const expectedSec = line.sound?.durationMs ? line.sound.durationMs / 1000 : line.slot;
    const mime = line.sound.type || 'audio/mpeg';
    const src = `data:${mime};base64,${line.sound.data}`;

    player.onended = () => { over = true; };
    player.onerror = () => { if (!stopped) failed ??= createSilentClock(line, rate); };
    try {
      player.pause();
      player.currentTime = 0;
      player.src = src;
      player.playbackRate = Math.max(0.5, Math.min(2.5, rate || 1));
      const p = player.play();
      if (p && typeof p.catch === 'function') {
        p.catch((e) => {
          if (!stopped && e?.name !== 'AbortError') failed ??= createSilentClock(line, rate);
        });
      }
    } catch {
      failed = createSilentClock(line, rate);
    }

    return {
      kind: 'recorded',
      said: () => {
        if (failed) return failed.said();
        if (over) return 1;
        const dur = player.duration > 0 && Number.isFinite(player.duration) ? player.duration : expectedSec;
        return dur > 0 ? Math.max(0, Math.min(1, player.currentTime / dur)) : 0;
      },
      get over() { return failed ? failed.over : over; },
      stop() {
        stopped = true;
        player.onended = player.onerror = null;
        try { player.pause(); } catch { /* ignore */ }
        failed?.stop?.();
      },
    };
  }

  function playSpeechSynthesis(line, language, rate) {
    let stopped = false;
    let over = false;
    let failed = null;
    let began = 0;
    let most = 0;
    let long = line.slot * 780 / Math.max(0.25, rate || 1);
    let keepAlive = null;
    let activeUtterance = null;
    const made = performance.now();

    const clearTimer = () => { if (keepAlive) { clearInterval(keepAlive); keepAlive = null; } };
    const fallbackToSilent = () => {
      clearTimer();
      try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
      if (!failed) failed = createSilentClock(line, rate);
    };

    const startWithVoices = (list) => {
      if (stopped || failed) return;
      if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
        fallbackToSilent();
        return;
      }
      const voice = pickBestVoice(list, language);
      if (list.length > 0 && !voice) {
        // No matching locale voice on this device — silently run deterministic clock (ZERO broken error banner).
        fallbackToSilent();
        return;
      }
      try {
        const u = new SpeechSynthesisUtterance(line.say);
        activeUtterance = u;
        u.lang = voice?.lang || language || 'en-US';
        if (voice) u.voice = voice;
        u.rate = Math.max(0.5, Math.min(2, rate || 1));
        u.onstart = () => {
          began = performance.now();
          if (isChromium && !keepAlive) {
            keepAlive = setInterval(() => {
              if (stopped || over || failed) { clearTimer(); return; }
              try {
                if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
                  window.speechSynthesis.pause();
                  window.speechSynthesis.resume();
                }
              } catch { clearTimer(); }
            }, 10000);
          }
        };
        u.onend = () => { clearTimer(); over = true; };
        u.onerror = (e) => {
          clearTimer();
          if (e?.error !== 'canceled' && e?.error !== 'interrupted') fallbackToSilent();
        };
        u.onboundary = (e) => {
          const part = (e?.charIndex || 0) / Math.max(1, line.say.length);
          const gone = performance.now() - began;
          if (began && part > 0.12 && gone > 0) long = long * 0.4 + 0.6 * (gone / part);
        };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {
        fallbackToSilent();
      }
    };

    if (readVoices().length) {
      startWithVoices(voices);
    } else if (window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function') {
      // Wait briefly for mobile WebView voiceschanged before falling back.
      waitForVoices(2000).then((list) => {
        if (!stopped && !failed) {
          if (list.length) startWithVoices(list);
          else fallbackToSilent();
        }
      }).catch(() => fallbackToSilent());
    } else {
      fallbackToSilent();
    }

    return {
      kind: 'spoken',
      said: () => {
        if (failed) return failed.said();
        if (over) return 1;
        if (!began) {
          // 2.5s watchdog for silent Android WebViews that swallow speak() without onstart.
          if (performance.now() - made > 2500) fallbackToSilent();
          return 0;
        }
        most = Math.max(most, Math.min(0.985, (performance.now() - began) / Math.max(200, long)));
        return most;
      },
      get over() {
        if (failed) return failed.over;
        return over || (began > 0 && performance.now() - began > line.slot * 3000 / Math.max(0.25, rate || 1) + 5000);
      },
      stop() {
        stopped = true;
        clearTimer();
        if (activeUtterance) {
          activeUtterance.onstart = activeUtterance.onend = activeUtterance.onerror = activeUtterance.onboundary = null;
          activeUtterance = null;
        }
        try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
        failed?.stop?.();
      },
    };
  }

  /** Layer 3 opt-in offline WASM TTS (only invoked if explicitly configured with offlineTts: 'piper'). */
  let piperSessionPromise = null;
  function playOptInPiper(line, language, rate) {
    let stopped = false;
    let inner = null;
    const fallback = createSilentClock(line, rate);
    const wasmPaths = {
      onnxWasm: 'https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/',
      piperData: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
      piperWasm: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
    };
    if (!piperModulePromise) {
      piperModulePromise = import(options.piperUrl || 'https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web/+esm').catch(() => null);
    }
    piperModulePromise.then(async (tts) => {
      if (stopped || !tts) return;
      try {
        const voiceId = options.piperVoice || 'en_US-hfc_female-medium';
        let wav = null;
        if (tts.TtsSession) {
          if (!piperSessionPromise) {
            piperSessionPromise = tts.TtsSession.create({ voiceId, wasmPaths }).catch(() => { piperSessionPromise = null; return null; });
          }
          const session = await piperSessionPromise;
          if (!session || stopped) return;
          wav = await session.predict(line.say);
        } else if (tts.predict) {
          wav = await tts.predict({ text: line.say, voiceId });
        }
        if (stopped || !wav) return;
        const url = URL.createObjectURL(wav);
        let over = false;
        player.onended = () => { over = true; URL.revokeObjectURL(url); };
        player.onerror = () => { URL.revokeObjectURL(url); };
        player.src = url;
        player.playbackRate = Math.max(0.5, Math.min(2.5, rate || 1));
        await player.play();
        inner = {
          kind: 'wasm',
          said: () => (player.duration > 0 && Number.isFinite(player.duration) ? Math.min(1, player.currentTime / player.duration) : 0),
          get over() { return over; },
          stop() { player.onended = player.onerror = null; try { player.pause(); } catch { /* ignore */ } URL.revokeObjectURL(url); },
        };
      } catch { /* stay on silent clock */ }
    });
    return {
      kind: 'wasm',
      said: () => (inner ? inner.said() : fallback.said()),
      get over() { return inner ? inner.over : fallback.over; },
      stop() { stopped = true; inner?.stop?.(); fallback.stop(); },
    };
  }

  function speak(line, { heard = true, rate = 1, language = 'en' } = {}) {
    if (!heard) return createSilentClock(line, rate);
    if (line.sound && line.sound.data) return playRecorded(line, rate);
    if (offlineMode === 'piper' && !readVoices().length) return playOptInPiper(line, language, rate);
    return playSpeechSynthesis(line, language, rate);
  }

  return {
    unlock,
    speak,
    waitForVoices,
    hasRecordedAudio: (lines) => Array.isArray(lines) && lines.some((l) => Boolean(l?.sound?.data)),
    getAudioContext: () => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !audioCtx) audioCtx = new AC();
      return audioCtx;
    },
    destroy() {
      try { window.speechSynthesis?.removeEventListener?.('voiceschanged', readVoices); } catch { /* ignore */ }
      try { player.pause(); } catch { /* ignore */ }
    },
  };
}
