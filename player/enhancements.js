/**
 * Composable player enhancements mounted on top of the untouched Pencil core:
 *   - Optional Captions (CC) toggle inside .sp-bar (safe localStorage persistence)
 *   - Deterministic MP4 Export popover (16:9 Landscape / 9:16 Portrait, voice/silent, CC)
 *   - Subtle multi-chapter jumper pill (hidden when <= 1 chapter)
 */
const CC_KEY = 'pencil-captions';
const CC_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M10.2 10.1a2.3 2.3 0 100 3.8M17.2 10.1a2.3 2.3 0 100 3.8"/></svg>';
const EXPORT_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10m0 0l-4-4m4 4l4-4"/><path d="M5 17v2a1 1 0 001 1h12a1 1 0 001-1v-2"/></svg>';

function readStorage(key) {
  try { return window.localStorage?.getItem(key); } catch { return null; }
}
function writeStorage(key, value) {
  try { window.localStorage?.setItem(key, value); } catch { /* sandboxed iframe */ }
}

export function enhanceSketchpad(pad, host, options = {}) {
  const { bar } = pad.elements;
  if (!bar) return null;

  // --- 0. Subtle non-blocking neural voice status pill (hidden unless downloading model) ---
  let voicePill = null;
  const setVoiceStatus = (text) => {
    if (!text) {
      if (voicePill) voicePill.hidden = true;
      return;
    }
    if (!voicePill) {
      voicePill = document.createElement('div');
      voicePill.className = 'sp-voice-status';
      voicePill.setAttribute('role', 'status');
      host.append(voicePill);
    }
    voicePill.textContent = text;
    voicePill.hidden = false;
  };
  if (typeof options.onBindVoiceStatus === 'function') options.onBindVoiceStatus(setVoiceStatus);

  // --- 1. Optional Captions (CC) Toggle ---
  const saved = readStorage(CC_KEY);
  const inIframe = (() => { try { return window.self !== window.top; } catch { return true; } })();
  const noVoiceInFrame = inIframe && !(pad.hasRecordedAudio?.()) && !(options.voiceEngine?.isSpeechAvailable?.());
  let captionsOn = options.captions === 'off' ? false : options.captions === 'on' ? true : (noVoiceInFrame ? true : saved !== 'off');
  const ccBtn = document.createElement('button');
  ccBtn.type = 'button';
  ccBtn.className = 'sp-btn sp-cc';
  ccBtn.innerHTML = CC_ICON;

  const applyCaptions = (on, persist = false) => {
    captionsOn = Boolean(on);
    host.classList.toggle('sp-cc-off', !captionsOn);
    ccBtn.classList.toggle('sp-active', captionsOn);
    ccBtn.setAttribute('aria-pressed', String(captionsOn));
    const label = captionsOn ? 'Hide captions' : 'Show captions';
    ccBtn.setAttribute('aria-label', label);
    ccBtn.title = label;
    if (persist) writeStorage(CC_KEY, captionsOn ? 'on' : 'off');
    pad.refit?.();
  };
  ccBtn.onclick = () => applyCaptions(!captionsOn, true);
  bar.append(ccBtn);
  applyCaptions(captionsOn, false);

  // --- 2. Export MP4 Button + Compact Popover ---
  let exportBtn = null;
  let pop = null;
  if (typeof options.exportMp4 === 'function') {
    exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'sp-btn sp-export';
    exportBtn.innerHTML = EXPORT_ICON;
    exportBtn.setAttribute('aria-label', 'Export MP4');
    exportBtn.title = 'Export MP4';
    bar.append(exportBtn);

    let aspect = '16:9';
    let abortCtrl = null;

    const closePop = () => {
      if (abortCtrl) return;
      pop?.remove();
      pop = null;
    };

    const openPop = () => {
      if (pop) { closePop(); return; }
      const hasAudio = pad.hasRecordedAudio?.() ?? false;
      const voiceEnabled = pad.isHeard?.() ?? true;
      const canExportAudio = typeof options.exportAudio === 'function';
      const curPref = options.voiceEngine?.getPreference?.() || { mode: 'auto', language: '' };
      const lessonLang = pad.getLessons?.()?.[0]?.language || 'en';
      pop = document.createElement('div');
      pop.className = 'sp-export-pop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Voice & Download');
      pop.innerHTML = `
        <div class="sp-export-head"><span>Voice &amp; Download</span><button type="button" class="sp-export-close" aria-label="Close">×</button></div>
        <div class="sp-voice-row">
          <label class="sp-voice-lbl" for="sp-voice-sel">Voice</label>
          <select id="sp-voice-sel" class="sp-voice-sel">
            <option value="auto|">Auto (${lessonLang.toUpperCase()})</option>
            <option value="neural|en">English (Neural)</option>
            <option value="neural|hi">हिन्दी Hindi (Neural)</option>
            <option value="neural|es">Español (Neural)</option>
            <option value="neural|ar">العربية Arabic (Neural)</option>
            <option value="neural|fr">Français (Neural)</option>
            <option value="neural|de">Deutsch (Neural)</option>
            <option value="neural|zh">中文 Chinese (Neural)</option>
            <option value="device|">Device Voice</option>
            <option value="silent|">Silent</option>
          </select>
        </div>
        <div class="sp-export-row">
          <button type="button" class="sp-aspect on" data-aspect="16:9">Landscape<small>16:9 · 1280×720</small></button>
          <button type="button" class="sp-aspect" data-aspect="9:16">Portrait<small>9:16 · 720×1280</small></button>
        </div>
        <label class="sp-export-opt"><input type="checkbox" class="sp-ex-cc" ${captionsOn ? 'checked' : ''}> Include captions</label>
        <label class="sp-export-opt"><input type="checkbox" class="sp-ex-voice" ${hasAudio || voiceEnabled ? 'checked' : ''}> Include voice audio</label>
        <div class="sp-export-actions">
          <button type="button" class="sp-export-go">Download MP4</button>
          ${canExportAudio ? `<button type="button" class="sp-export-audio"${voiceEnabled || hasAudio ? '' : ' hidden'}>Download Audio</button>` : ''}
        </div>
        <div class="sp-export-progress" hidden>
          <div class="sp-export-track"><div class="sp-export-fill"></div></div>
          <div class="sp-export-status"><span class="sp-export-msg">Preparing…</span><button type="button" class="sp-export-cancel">Cancel</button></div>
        </div>
      `;
      bar.append(pop);

      const voiceSel = pop.querySelector('.sp-voice-sel');
      if (voiceSel) {
        const curVal = `${curPref.mode || 'auto'}|${curPref.language || ''}`;
        if ([...voiceSel.options].some((o) => o.value === curVal)) voiceSel.value = curVal;
        voiceSel.onchange = () => {
          const [mode, lang] = voiceSel.value.split('|');
          options.voiceEngine?.setPreference?.({ mode, language: lang });
          if (mode === 'silent') pad.setHeard?.(false);
          else if (!pad.isHeard?.()) pad.setHeard?.(true);
        };
      }

      const aspectBtns = [...pop.querySelectorAll('.sp-aspect')];
      for (const b of aspectBtns) {
        b.classList.toggle('on', b.dataset.aspect === aspect);
        b.onclick = () => {
          aspect = b.dataset.aspect;
          for (const x of aspectBtns) x.classList.toggle('on', x === b);
        };
      }
      pop.querySelector('.sp-export-close').onclick = closePop;
      const goBtn = pop.querySelector('.sp-export-go');
      const audioBtn = pop.querySelector('.sp-export-audio');
      const voiceBox = pop.querySelector('.sp-ex-voice');
      const prog = pop.querySelector('.sp-export-progress');
      const fill = pop.querySelector('.sp-export-fill');
      const msg = pop.querySelector('.sp-export-msg');
      const cancelBtn = pop.querySelector('.sp-export-cancel');
      if (voiceBox && audioBtn) {
        voiceBox.onchange = () => { audioBtn.hidden = !voiceBox.checked; };
      }

      const triggerDownload = (blob, filename) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };

      cancelBtn.onclick = () => { abortCtrl?.abort(); };
      goBtn.onclick = async () => {
        if (abortCtrl) return;
        pad.pause?.();
        abortCtrl = new AbortController();
        goBtn.disabled = true;
        if (audioBtn) audioBtn.disabled = true;
        exportBtn.classList.add('sp-exporting');
        prog.hidden = false;
        fill.style.width = '0%';
        msg.textContent = 'Preparing…';
        try {
          const pref = options.voiceEngine?.getPreference?.() || {};
          const result = await options.exportMp4(
            pad,
            {
              aspect,
              fps: 30,
              captions: pop.querySelector('.sp-ex-cc').checked,
              voice: pop.querySelector('.sp-ex-voice').checked,
              language: pref.language || undefined,
              signal: abortCtrl.signal,
            },
            (p) => {
              const pct = Math.max(0, Math.min(100, Math.round(p.percent ?? 0)));
              fill.style.width = `${pct}%`;
              msg.textContent = p.label || `Exporting Scene ${p.sceneIndex + 1}/${p.totalScenes} — ${pct}%`;
            },
          );
          if (result?.blob) {
            triggerDownload(result.blob, result.filename || `pencil-lesson-${aspect.replace(':', 'x')}.mp4`);
            fill.style.width = '100%';
            msg.textContent = `Done (${(result.blob.size / 1024 / 1024).toFixed(1)} MB${result.hasAudio ? ' · voice' : ' · silent'})`;
          }
        } catch (err) {
          msg.textContent = err?.name === 'AbortError' ? 'Cancelled.' : `Export failed: ${err?.message || err}`;
        } finally {
          abortCtrl = null;
          goBtn.disabled = false;
          if (audioBtn) audioBtn.disabled = false;
          exportBtn.classList.remove('sp-exporting');
        }
      };

      if (audioBtn && canExportAudio) {
        audioBtn.onclick = async () => {
          if (abortCtrl) return;
          pad.pause?.();
          abortCtrl = new AbortController();
          goBtn.disabled = true;
          audioBtn.disabled = true;
          exportBtn.classList.add('sp-exporting');
          prog.hidden = false;
          fill.style.width = '0%';
          msg.textContent = 'Preparing audio…';
          try {
            const pref = options.voiceEngine?.getPreference?.() || {};
            const result = await options.exportAudio(
              pad,
              { format: 'auto', language: pref.language || undefined, signal: abortCtrl.signal },
              (p) => {
                const pct = Math.max(0, Math.min(100, Math.round(p.percent ?? 0)));
                fill.style.width = `${pct}%`;
                msg.textContent = p.label || `Exporting Audio — ${pct}%`;
              },
            );
            if (result?.blob) {
              triggerDownload(result.blob, result.filename || 'pencil-lesson-audio.wav');
              fill.style.width = '100%';
              msg.textContent = `Audio ready (${(result.blob.size / 1024).toFixed(0)} KB)`;
            }
          } catch (err) {
            msg.textContent = err?.name === 'AbortError' ? 'Cancelled.' : `Audio failed: ${err?.message || err}`;
          } finally {
            abortCtrl = null;
            goBtn.disabled = false;
            audioBtn.disabled = false;
            exportBtn.classList.remove('sp-exporting');
          }
        };
      }
    };

    exportBtn.onclick = openPop;
    document.addEventListener('pointerdown', (e) => {
      if (pop && !abortCtrl && !pop.contains(e.target) && !exportBtn.contains(e.target)) closePop();
    });
  }

  // --- 3. Multi-Chapter Jumper (strictly hidden unless >1 chapter loaded) ---
  let chapterNav = null;
  const refreshChapters = () => {
    const lessons = pad.getLessons?.() ?? [];
    if (lessons.length <= 1) {
      chapterNav?.remove();
      chapterNav = null;
      return;
    }
    if (!chapterNav) {
      chapterNav = document.createElement('div');
      chapterNav.className = 'sp-chapters';
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Jump to chapter');
      sel.onchange = () => {
        const idx = Number(sel.value);
        if (Number.isFinite(idx)) pad.go?.(idx);
      };
      chapterNav.append(sel);
      host.append(chapterNav);
    }
    const sel = chapterNav.querySelector('select');
    const sig = lessons.map((l) => `${l.firstLine}:${l.title}`).join('|');
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      sel.replaceChildren(...lessons.map((l, i) => {
        const opt = document.createElement('option');
        opt.value = String(l.firstLine);
        opt.textContent = `${i + 1}. ${l.title || `Chapter ${i + 1}`}`;
        return opt;
      }));
    }
    const cur = pad.state?.().at ?? 0;
    const activeLesson = [...lessons].reverse().find((l) => cur >= l.firstLine) ?? lessons[0];
    if (activeLesson) sel.value = String(activeLesson.firstLine);
  };

  // --- 3b. Sandboxed Iframe 1-Tap Full-Player Launch (Gemini Canvas / Claude Artifacts) ---
  // Strictly hidden on top-level pages and whenever embedded audio exists (0% visual drift).
  let launchPill = null;
  if (noVoiceInFrame && typeof options.buildExternalPlayUrl === 'function') {
    launchPill = document.createElement('a');
    launchPill.className = 'sp-open-full';
    launchPill.target = '_blank';
    launchPill.rel = 'noopener noreferrer';
    launchPill.textContent = 'Open with Voice & MP4 Export ↗';
    launchPill.href = 'https://kushagarwal2910-lang.github.io/pencil/play/#paste';
    options.buildExternalPlayUrl().then((url) => { if (url) launchPill.href = url; }).catch(() => {});
    host.append(launchPill);
  }

  // --- 4. Instant 2D Preview Frame (never show a blank cream card while paused or browsing beats/chapters) ---
  // Painting the paused preview leaves playback 100% intact because pressing Play sets playing=true
  // BEFORE calling enter(at) -> show(at, 0), drawing every stroke cleanly from the start of the sentence.
  const paintPausedPreview = (fullFirst = false) => {
    try {
      const st = pad.state?.();
      if (!st || st.playing || st.at < 0) return;
      const line = pad.getLines?.()?.[st.at];
      const part = line?.part;
      if (part?.kind === 'drawing' && part.svg && part.length > 0) {
        const targetT = fullFirst && st.at === 0 ? part.length + 0.01 : Math.min(part.length + 0.01, line.from + line.slot);
        pad.paintAt?.(part.svg, targetT);
        const pen = part.svg.querySelector?.('[data-pen]');
        if (pen) pen.style.opacity = '0';
      }
    } catch { /* ignore */ }
  };

  const onSentenceSync = () => {
    refreshChapters();
    paintPausedPreview(false);
  };
  paintPausedPreview(true);

  return {
    setCaptions: (on) => applyCaptions(on, false),
    isCaptionsOn: () => captionsOn,
    refreshChapters: onSentenceSync,
    openExport: () => exportBtn?.click(),
  };
}
