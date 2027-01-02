/**
 * Zero-LLM Deterministic Scene-by-Scene MP4 Exporter (2D & 3D, Voice/Silent, 16:9 & 9:16).
 *
 * - Primary muxer/encoder: Mediabunny (WebCodecs H.264 + AAC -> standard .mp4)
 * - Fallback: MediaRecorder (video/mp4 -> video/webm) when WebCodecs is unavailable
 * - Virtual clock: t = frameIndex / fps (zero dropped frames, works identically on mobile)
 * - 3D capture: offscreen iframe running the UNTOUCHED kits/3d/runtime/frame.html in MODE='export'
 */
const PAPER = '#fbf8ef';
const DOTS = '#d9d2bf';
const SENTENCE_PAUSE = 0.2;
const SCENE_PAUSE = 0.55;
const SAMPLE_RATE = 48000;

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const err = new Error('Export cancelled');
    err.name = 'AbortError';
    throw err;
  }
}

function getSvgInlineCss() {
  const parts = [];
  for (const sheet of document.querySelectorAll('style')) {
    const txt = sheet.textContent || '';
    for (const line of txt.split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith('@font-face') && t.includes('Kit Hand')) parts.push(t);
      else if (t.startsWith('.drawing svg')) parts.push(t.replace(/^\.drawing\s+/, ''));
    }
  }
  return parts.join('\n').replace(/var\(--paper,\s*#fbf8ef\)/g, PAPER);
}

function drawPaper(ctx, w, h) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = DOTS;
  const gap = Math.round(Math.min(w, h) * 0.026) || 22;
  for (let y = gap; y < h; y += gap) {
    for (let x = gap; x < w; x += gap) {
      ctx.beginPath();
      ctx.arc(x, y, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > maxWidth) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawCaption(ctx, text, w, h, portrait, darkBar = false) {
  if (!text) return;
  const fontSize = portrait ? 24 : 22;
  ctx.save();
  ctx.font = `500 ${fontSize}px system-ui, "Segoe UI", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const maxW = w - (portrait ? 72 : 120);
  const lines = wrapText(ctx, text, maxW).slice(0, 4);
  const lineH = fontSize * 1.32;
  const boxH = lines.length * lineH + 24;
  const boxW = Math.min(w - 36, Math.max(240, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 44));
  const x = (w - boxW) / 2;
  const y = h - boxH - (portrait ? 48 : 22);
  const r = 16;

  ctx.fillStyle = darkBar ? 'rgba(20, 22, 28, 0.86)' : 'rgba(255, 255, 255, 0.94)';
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, r);
  ctx.fill();
  ctx.strokeStyle = darkBar ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = darkBar ? '#e8eaed' : '#23262f';
  lines.forEach((line, i) => {
    ctx.fillText(line, w / 2, y + 12 + lineH * (i + 0.5));
  });
  ctx.restore();
}

function drawRoundCard(ctx, x, y, w, h, r) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.08)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#e6dfcd';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.stroke();
  ctx.restore();
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function decodeLineAudio(audioCtx, line) {
  if (!line?.sound?.data || !audioCtx) return null;
  try {
    return await audioCtx.decodeAudioData(base64ToArrayBuffer(line.sound.data));
  } catch {
    return null;
  }
}

async function buildTimeline(pad, { includeVoice, fps, signal }) {
  const allLines = pad.getLines();
  const parts = [];
  const seen = new Map();
  for (const l of allLines) {
    if (!seen.has(l.part)) {
      const entry = { part: l.part, row: l.part.row, lines: [] };
      seen.set(l.part, entry);
      parts.push(entry);
    }
    seen.get(l.part).lines.push(l);
  }

  let audioCtx = null;
  const wantAudio = includeVoice && allLines.some((l) => Boolean(l.sound?.data));
  if (wantAudio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC({ sampleRate: SAMPLE_RATE });
  }

  const decodedBuffers = [];
  let cursor = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const p = parts[pi];
    p.startSec = cursor;
    for (let li = 0; li < p.lines.length; li++) {
      throwIfAborted(signal);
      const l = p.lines[li];
      const buf = wantAudio ? await decodeLineAudio(audioCtx, l) : null;
      const pause = li === p.lines.length - 1 ? SCENE_PAUSE : SENTENCE_PAUSE;
      const speechDur = buf ? buf.duration : Math.max(1.2, l.sound?.durationMs ? l.sound.durationMs / 1000 : l.slot * 0.92);
      const totalDur = Math.max(1 / fps, speechDur + pause);
      const frames = Math.max(1, Math.round(totalDur * fps));
      const actualDur = frames / fps;
      l._exportStart = cursor;
      l._exportSpeechDur = speechDur;
      l._exportDur = actualDur;
      l._exportFrames = frames;
      if (buf) decodedBuffers.push({ buf, startSec: cursor });
      cursor += actualDur;
    }
    p.endSec = cursor;
    p.frames = p.lines.reduce((s, l) => s + l._exportFrames, 0);
  }

  const totalFrames = Math.max(1, parts.reduce((s, p) => s + p.frames, 0));
  const totalSec = totalFrames / fps;

  // Stitch exact frame-aligned master AudioBuffer via OfflineAudioContext.
  let masterAudio = null;
  if (wantAudio && decodedBuffers.length) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (OAC) {
      const length = Math.ceil(totalSec * SAMPLE_RATE);
      const offline = new OAC(2, Math.max(1, length), SAMPLE_RATE);
      for (const { buf, startSec } of decodedBuffers) {
        const src = offline.createBufferSource();
        src.buffer = buf;
        src.connect(offline.destination);
        src.start(startSec);
      }
      masterAudio = await offline.startRendering();
    }
  }
  try { await audioCtx?.close?.(); } catch { /* ignore */ }
  return { parts, totalFrames, totalSec, masterAudio };
}

function loadSvgImage(svgText) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e || new Error('SVG rasterize failed')); };
    img.src = url;
  });
}

function createExport3dIframe(pageHtml, w, h) {
  const exportHtml = String(pageHtml)
    .replace("var MODE = 'play'", "var MODE = 'export'")
    .replace('var MODE = "play"', "var MODE = 'export'");
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.title = '3D Export';
  iframe.style.cssText = `position:fixed;left:-12000px;top:0;width:${w}px;height:${h}px;border:0;opacity:0;pointer-events:none;`;
  iframe.srcdoc = exportHtml;
  document.body.append(iframe);
  return iframe;
}

function waitFor3dReady(iframe, signal) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('message', onMsg);
      signal?.removeEventListener?.('abort', onAbort);
      if (err) reject(err); else resolve();
    };
    const onMsg = (e) => {
      if (e.source !== iframe.contentWindow || !e.data) return;
      if (e.data.type === 'scene-ready') finish();
      if (e.data.type === 'scene-error') finish(new Error(e.data.message || '3D export error'));
    };
    const onAbort = () => { const err = new Error('Export cancelled'); err.name = 'AbortError'; finish(err); };
    const timer = setTimeout(() => finish(new Error('3D export iframe timed out')), 15000);
    addEventListener('message', onMsg);
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function request3dFrame(iframe, reqId, index, dt, snap, signal) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err, data) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('message', onMsg);
      signal?.removeEventListener?.('abort', onAbort);
      if (err) reject(err); else resolve(data);
    };
    const onMsg = (e) => {
      if (e.source !== iframe.contentWindow || !e.data) return;
      if (e.data.type === 'scene-export-bitmap' && e.data.requestId === reqId) {
        if (e.data.error) finish(new Error(e.data.error));
        else finish(null, e.data);
      }
    };
    const onAbort = () => { const err = new Error('Export cancelled'); err.name = 'AbortError'; finish(err); };
    const timer = setTimeout(() => finish(new Error('3D frame timed out')), 10000);
    addEventListener('message', onMsg);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    iframe.contentWindow.postMessage({ type: 'scene-export-frame', requestId: reqId, index, dt, snap }, '*');
  });
}

function slug(text) {
  return String(text || 'pencil-lesson').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'pencil-lesson';
}

export async function exportLessonToMp4(pad, config = {}, onProgress = () => {}) {
  const aspect = config.aspect === '9:16' ? '9:16' : '16:9';
  const portrait = aspect === '9:16';
  const w = config.width || (portrait ? 720 : 1280);
  const h = config.height || (portrait ? 1280 : 720);
  const fps = Math.max(15, Math.min(60, Number(config.fps) || 30));
  const includeCaptions = Boolean(config.captions);
  const includeVoice = Boolean(config.voice);
  const signal = config.signal;
  const mb = globalThis.__PencilMediabunny;

  onProgress({ sceneIndex: 0, totalScenes: 1, percent: 2, label: 'Preparing timeline…' });
  if (includeVoice && !pad.hasRecordedAudio?.() && typeof globalThis.__pencilEnsureVoiceAudio === 'function') {
    await globalThis.__pencilEnsureVoiceAudio(pad, {
      signal,
      piperUrl: config.piperUrl,
      piperVoice: config.piperVoice,
      onProgress: (p) => onProgress({ sceneIndex: 0, totalScenes: 1, percent: Math.min(25, Math.round((p.percent || 5) * 0.5)), label: p.label }),
    }).catch((err) => { if (err?.name === 'AbortError') throw err; });
  }
  const timeline = await buildTimeline(pad, { includeVoice, fps, signal });
  const totalScenes = timeline.parts.length;
  const svgCss = getSvgInlineCss();

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Decide WebCodecs (Mediabunny) vs MediaRecorder fallback.
  let canWebCodecs = Boolean(mb?.Output && mb?.Mp4OutputFormat && typeof VideoEncoder === 'function');
  if (canWebCodecs && typeof VideoEncoder.isConfigSupported === 'function') {
    canWebCodecs = false;
    for (const codec of ['avc1.4d0028', 'avc1.640028', 'avc1.420028', 'avc1.420020', 'avc1.42001f']) {
      try {
        const sup = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: 2_500_000, framerate: fps });
        if (sup?.supported) { canWebCodecs = true; break; }
      } catch { /* try next profile */ }
    }
  }

  let output = null;
  let videoSource = null;
  let audioSource = null;
  let recorder = null;
  let recordedChunks = [];
  let recorderStopPromise = null;
  let recorderMime = 'video/mp4';

  if (canWebCodecs) {
    output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new mb.BufferTarget(),
    });
    videoSource = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: mb.QUALITY_HIGH });
    output.addVideoTrack(videoSource, { frameRate: fps });
    if (timeline.masterAudio && typeof AudioEncoder === 'function') {
      const tryAudio = [];
      for (const [codec, mp4a] of [['aac', 'mp4a.40.2'], ['opus', 'opus']]) {
        try {
          const sup = await AudioEncoder.isConfigSupported({ codec: mp4a, sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128000 });
          if (sup?.supported) tryAudio.push(codec);
        } catch { /* skip */ }
      }
      if (!tryAudio.length) tryAudio.push('aac', 'opus');
      for (const codec of tryAudio) {
        try {
          audioSource = new mb.AudioBufferSource({ codec, bitrate: 128000 });
          output.addAudioTrack(audioSource);
          break;
        } catch { audioSource = null; }
      }
    }
    await output.start();
  } else if (typeof MediaRecorder === 'function') {
    const stream = canvas.captureStream(0);
    recorderMime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) || 'video/webm';
    recorder = new MediaRecorder(stream, { mimeType: recorderMime, videoBitsPerSecond: 2_800_000 });
    recorder.ondataavailable = (e) => { if (e.data?.size) recordedChunks.push(e.data); };
    recorderStopPromise = new Promise((res) => { recorder.onstop = res; });
    recorder.start();
  } else {
    throw new Error('This browser supports neither WebCodecs nor MediaRecorder MP4 export.');
  }

  const serializer = new XMLSerializer();
  const title = pad.getLessons?.()?.[0]?.title || document.title || 'pencil-lesson';
  let globalFrame = 0;

  try {
    for (let si = 0; si < totalScenes; si++) {
      throwIfAborted(signal);
      const partEntry = timeline.parts[si];
      const { part } = partEntry;

      if (part.kind === 'model') {
        const iframe = createExport3dIframe(part.page, w, h);
        try {
          await waitFor3dReady(iframe, signal);
          let reqId = 0;
          for (const line of partEntry.lines) {
            for (let f = 0; f < line._exportFrames; f++) {
              throwIfAborted(signal);
              const res = await request3dFrame(iframe, ++reqId, line.k, 1 / fps, f === 0, signal);
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
              if (res.bitmap) {
                ctx.drawImage(res.bitmap, 0, 0, w, h);
                try { res.bitmap.close(); } catch { /* ignore */ }
              } else if (res.dataUrl) {
                const img = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = res.dataUrl; });
                ctx.drawImage(img, 0, 0, w, h);
              }
              if (includeCaptions) drawCaption(ctx, line.say, w, h, portrait, true);
              if (canWebCodecs) await videoSource.add(globalFrame / fps, 1 / fps);
              else {
                const track = recorder.stream.getVideoTracks()[0];
                track?.requestFrame?.();
                await new Promise((r) => setTimeout(r, 4));
              }
              globalFrame++;
              if (globalFrame % 3 === 0 || globalFrame === timeline.totalFrames) {
                onProgress({ sceneIndex: si, totalScenes, percent: Math.min(96, (globalFrame / timeline.totalFrames) * 94 + 2) });
              }
            }
          }
        } finally {
          iframe.remove();
        }
      } else {
        // 2D SVG scene: mount detached offscreen clone so paintAt() gets valid DOM geometry.
        const holder = document.createElement('div');
        holder.style.cssText = 'position:fixed;left:-12000px;top:0;width:1600px;height:900px;pointer-events:none;';
        const svgClone = part.svg.cloneNode(true);
        svgClone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        svgClone.setAttribute('width', '1600');
        svgClone.setAttribute('height', '900');
        holder.append(svgClone);
        document.body.append(holder);
        try {
          const styleNode = document.createElementNS('http://www.w3.org/2000/svg', 'style');
          styleNode.textContent = svgCss;
          const defs = svgClone.querySelector('defs') || svgClone.insertBefore(document.createElementNS('http://www.w3.org/2000/svg', 'defs'), svgClone.firstChild);
          defs.prepend(styleNode);

          for (const line of partEntry.lines) {
            const speechFrames = Math.max(1, Math.round(line._exportSpeechDur * fps));
            for (let f = 0; f < line._exportFrames; f++) {
              throwIfAborted(signal);
              const frac = Math.min(1, f / speechFrames);
              const svgTime = line.from + frac * line.slot * 0.99;
              pad.paintAt(svgClone, svgTime);
              const xml = serializer.serializeToString(svgClone);
              const img = await loadSvgImage(xml);

              drawPaper(ctx, w, h);
              if (portrait) {
                const cardW = w - 40;
                const cardH = Math.round(cardW * 9 / 16);
                const cardX = 20;
                const cardY = Math.round((h - cardH) * 0.44);
                if (partEntry.row?.title) {
                  ctx.save();
                  ctx.fillStyle = '#23262f';
                  ctx.font = '400 36px "Kit Hand", "Segoe Print", cursive';
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'bottom';
                  const tLines = wrapText(ctx, partEntry.row.title, w - 72).slice(0, 2);
                  tLines.forEach((tl, idx) => ctx.fillText(tl, w / 2, cardY - 28 - (tLines.length - 1 - idx) * 42));
                  ctx.restore();
                }
                drawRoundCard(ctx, cardX, cardY, cardW, cardH, 18);
                ctx.save();
                ctx.beginPath();
                ctx.roundRect(cardX, cardY, cardW, cardH, 18);
                ctx.clip();
                ctx.drawImage(img, cardX, cardY, cardW, cardH);
                ctx.restore();
              } else {
                const padX = 16;
                const padY = includeCaptions ? 16 : 16;
                const maxW = w - padX * 2;
                const maxH = h - padY * 2;
                const scale = Math.min(maxW / 1600, maxH / 900);
                const dw = Math.round(1600 * scale);
                const dh = Math.round(900 * scale);
                const dx = Math.round((w - dw) / 2);
                const dy = Math.round((h - dh) / 2);
                drawRoundCard(ctx, dx, dy, dw, dh, 14);
                ctx.save();
                ctx.beginPath();
                ctx.roundRect(dx, dy, dw, dh, 14);
                ctx.clip();
                ctx.drawImage(img, dx, dy, dw, dh);
                ctx.restore();
              }
              if (includeCaptions) drawCaption(ctx, line.say, w, h, portrait, false);

              if (canWebCodecs) await videoSource.add(globalFrame / fps, 1 / fps);
              else {
                const track = recorder.stream.getVideoTracks()[0];
                track?.requestFrame?.();
                await new Promise((r) => setTimeout(r, 4));
              }
              globalFrame++;
              if (globalFrame % 3 === 0 || globalFrame === timeline.totalFrames) {
                onProgress({ sceneIndex: si, totalScenes, percent: Math.min(96, (globalFrame / timeline.totalFrames) * 94 + 2) });
              }
            }
          }
        } finally {
          holder.remove();
        }
      }
    }

    if (canWebCodecs) {
      if (audioSource && timeline.masterAudio) {
        onProgress({ sceneIndex: totalScenes - 1, totalScenes, percent: 97, label: 'Muxing audio track…' });
        await audioSource.add(timeline.masterAudio);
      }
      onProgress({ sceneIndex: totalScenes - 1, totalScenes, percent: 99, label: 'Finalizing MP4…' });
      await output.finalize();
      const buffer = output.target.buffer;
      const blob = new Blob([buffer], { type: 'video/mp4' });
      return { blob, filename: `${slug(title)}-${aspect.replace(':', 'x')}.mp4`, mime: 'video/mp4', width: w, height: h, frames: globalFrame, hasAudio: Boolean(audioSource && timeline.masterAudio) };
    }

    recorder.stop();
    await recorderStopPromise;
    const ext = recorderMime.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(recordedChunks, { type: recorderMime });
    return { blob, filename: `${slug(title)}-${aspect.replace(':', 'x')}.${ext}`, mime: recorderMime, width: w, height: h, frames: globalFrame, hasAudio: false };
  } catch (err) {
    if (canWebCodecs && output) { try { await output.cancel?.(); } catch { /* ignore */ } }
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* ignore */ } }
    throw err;
  }
}
