/**
 * Bulletproof 4-Tier Multilingual Mobile Voice Engine for Pencil.
 *
 * - Synchronous Mobile Gesture Unlock on Play tap (AudioContext.resume + silent WAV + speechSynthesis warm-up)
 * - Tier A: Pre-baked embedded audio (line.sound.data) via unlocked HTML5 <audio>
 * - Tier B: 100% Client-Side Offline Neural TTS (Piper WASM via __pencilSynthesizeSentence — EN, HI, 35+ langs, OPFS cached)
 * - Tier C: Optional Zero-Cost Cloudflare Edge-TTS Worker proxy (<300ms, 100+ studio voices)
 * - Tier D: Hardened window.speechSynthesis (async waitForVoices + fuzzy locale matching + Chrome keepalive + 2.5s watchdog)
 *           -> Deterministic WPM Silent Clock fallback (ZERO "not supported by device" errors ever).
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
  let preferredLang = options.preferredLang || '';
  let preferredMode = options.preferredMode || 'auto'; // 'auto' | 'neural' | 'device' | 'silent'
  const offlineMode = options.offlineTts || 'none';
  const ttsProxyUrl = options.ttsProxyUrl || '';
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

  function waitForVoices(timeoutMs = 1500) {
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
      const poll = setInterval(() => { if (readVoices().length) finish(); }, 90);
      const timer = setTimeout(finish, timeoutMs);
    });
    return voicesWaitPromise;
  }

  /**
   * Synchronous Mobile Gesture Unlock: MUST run synchronously inside click/tap handler
   * BEFORE any await so iOS Safari View Controller & Android WebView allow audio playback!
   */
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
    try {
      if (window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function') {
        readVoices();
        const u = new SpeechSynthesisUtterance('');
        u.volume = 0;
        window.speechSynthesis.speak(u);
      }
    } catch { /* ignore broken WebView speechSynthesis */ }
    waitForVoices(1500).catch(() => {});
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
      kind: line.sound.source === 'piper-wasm' ? 'neural-wasm' : line.sound.source === 'edge-worker' ? 'edge-worker' : 'recorded',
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

  /** Tier B/C Real-Audio Neural Synthesis (Piper WASM EN/HI/35+ langs or Cloudflare Edge Worker). */
  function playNeural(line, language, rate) {
    let stopped = false;
    let inner = null;
    let fallback = null;
    let readyKind = 'neural-wasm';
    const synthFn = globalThis.__pencilSynthesizeSentence;

    if (typeof synthFn !== 'function') {
      return createSilentClock(line, rate);
    }

    // Delay loading pill by 450ms so fast Edge-TTS Worker hits (<400ms) feel instantaneous with zero UI flicker!
    const statusTimer = setTimeout(() => { if (!stopped && !inner && !fallback) options.onStatus?.('Loading neural voice…'); }, 450);
    synthFn(line.say, language, {
      piperUrl: options.piperUrl,
      piperVoice: options.piperVoice,
      ttsProxyUrl,
      onProgress: (p) => { if (!stopped && p?.label) options.onStatus?.(p.label); },
    }).then((clip) => {
      clearTimeout(statusTimer);
      if (stopped) return;
      options.onStatus?.('');
      if (clip?.data) {
        line.sound = clip;
        readyKind = clip.source || 'neural-wasm';
        // Cache back onto real pad line so MP4 & Audio downloads reuse this exact voice!
        if (typeof window !== 'undefined' && window.pad?.getLines && window.pad?.setLineSound) {
          const all = window.pad.getLines();
          const idx = all.findIndex((x) => x.say === line.say && x.k === line.k);
          if (idx >= 0) window.pad.setLineSound(idx, clip);
          // Background prefetch next sentence for 0ms seamless transition!
          const next = all[idx + 1];
          if (next && !next.sound?.data) {
            synthFn(next.say, preferredLang || next.part?.row?.language || language, {
              piperUrl: options.piperUrl,
              piperVoice: options.piperVoice,
              ttsProxyUrl,
            }).then((nc) => { if (nc?.data) window.pad?.setLineSound?.(idx + 1, nc); }).catch(() => {});
          }
        }
        inner = playRecorded(line, rate);
      } else {
        fallback = readVoices().length ? playSpeechSynthesis(line, language, rate, false) : createSilentClock(line, rate);
      }
    }).catch(() => {
      clearTimeout(statusTimer);
      if (stopped) return;
      options.onStatus?.('');
      fallback = readVoices().length ? playSpeechSynthesis(line, language, rate, false) : createSilentClock(line, rate);
    });

    return {
      get kind() { return inner ? readyKind : fallback ? fallback.kind : 'neural-loading'; },
      said: () => (inner ? inner.said() : fallback ? fallback.said() : 0),
      get over() { return inner ? inner.over : fallback ? fallback.over : false; },
      stop() {
        stopped = true;
        clearTimeout(statusTimer);
        options.onStatus?.('');
        inner?.stop?.();
        fallback?.stop?.();
      },
    };
  }

  function playSpeechSynthesis(line, language, rate, allowNeuralFallback) {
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
    const fallbackOut = () => {
      clearTimer();
      try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
      if (!failed) {
        if (allowNeuralFallback && offlineMode === 'piper' && typeof globalThis.__pencilSynthesizeSentence === 'function') {
          failed = playNeural(line, language, rate);
        } else {
          failed = createSilentClock(line, rate);
        }
      }
    };

    const startWithVoices = (list) => {
      if (stopped || failed) return;
      if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
        fallbackOut();
        return;
      }
      const voice = pickBestVoice(list, language);
      if (list.length > 0 && !voice) {
        fallbackOut();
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
          if (e?.error !== 'canceled' && e?.error !== 'interrupted') fallbackOut();
        };
        u.onboundary = (e) => {
          const part = (e?.charIndex || 0) / Math.max(1, line.say.length);
          const gone = performance.now() - began;
          if (began && part > 0.12 && gone > 0) long = long * 0.4 + 0.6 * (gone / part);
        };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {
        fallbackOut();
      }
    };

    if (readVoices().length) {
      startWithVoices(voices);
    } else if (window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function') {
      waitForVoices(1500).then((list) => {
        if (!stopped && !failed) {
          if (list.length) startWithVoices(list);
          else fallbackOut();
        }
      }).catch(() => fallbackOut());
    } else {
      fallbackOut();
    }

    return {
      get kind() { return failed ? failed.kind : 'spoken'; },
      said: () => {
        if (failed) return failed.said();
        if (over) return 1;
        if (!began) {
          if (performance.now() - made > 2500) fallbackOut();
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

  function hasProxy() {
    if (ttsProxyUrl) return true;
    try { return Boolean(globalThis.__pencilGetTtsProxy?.()); } catch { return false; }
  }

  function prefetchFirst(pad) {
    if (preferredMode === 'device' || preferredMode === 'silent' || !hasProxy()) return;
    const synthFn = globalThis.__pencilSynthesizeSentence;
    const lines = pad?.getLines?.();
    if (typeof synthFn !== 'function' || !Array.isArray(lines) || !lines.length) return;
    const first = lines[0];
    if (!first?.say || first.sound?.data) return;
    const lang = preferredLang || first.part?.row?.language || pad?.getLessons?.()?.[0]?.language || 'en';
    synthFn(first.say, lang, { ttsProxyUrl, proxyOnly: true })
      .then((clip) => { if (clip?.data && !first.sound?.data) pad.setLineSound?.(0, clip); })
      .catch(() => {});
  }

  function speak(line, { heard = true, rate = 1, language = 'en' } = {}) {
    const lang = preferredLang || language || 'en';
    if (!heard || preferredMode === 'silent') return createSilentClock(line, rate);
    // Tier A: pre-baked embedded audio (or prefetched/cached neural clip) -> 0ms playback!
    if (line.sound && line.sound.data) return playRecorded(line, rate);
    // Tier C/B: explicit neural mode OR default/configured Edge-TTS Cloudflare Worker proxy
    if (preferredMode === 'neural' || (preferredMode === 'auto' && hasProxy())) return playNeural(line, lang, rate);
    // Tier D with automatic Tier B Piper WASM fallback if device speechSynthesis is empty/broken!
    if (offlineMode === 'piper' && !readVoices().length) return playNeural(line, lang, rate);
    return playSpeechSynthesis(line, lang, rate, preferredMode !== 'device');
  }

  return {
    unlock,
    speak,
    prefetchFirst,
    waitForVoices,
    setPreference: ({ mode, language } = {}) => {
      if (mode) preferredMode = mode;
      if (language !== undefined) preferredLang = language;
    },
    getPreference: () => ({ mode: preferredMode, language: preferredLang }),
    isSpeechAvailable: () => Boolean(window.speechSynthesis && readVoices().length > 0),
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
