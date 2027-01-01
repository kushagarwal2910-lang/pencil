#!/usr/bin/env node
/**
 * Tier 1 CLI Deterministic MP4 Exporter.
 * Serves lesson.html over an ephemeral localhost HTTP server (so WebCodecs is
 * enabled in a Secure Context!) and drives window.__pencilExportMp4 deterministically.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PATHS = [
  process.env.CHROMIUM_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function runFfmpeg(args) {
  return new Promise((done, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (b) => { stderr += String(b); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? done() : reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-400)}`))));
  });
}

async function openSecurePage(html, width = 1280, height = 720) {
  const chrome = PATHS.find((p) => p && existsSync(p));
  if (!chrome) throw new Error('No Chrome/Edge found; set CHROMIUM_PATH');

  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(html);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  const pageUrl = `http://127.0.0.1:${port}/lesson.html`;

  const profile = mkdtempSync(join(tmpdir(), 'pencil-mp4-prof-'));
  const child = spawn(chrome, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--hide-scrollbars',
    '--mute-audio',
    '--ignore-gpu-blocklist',
    'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl;
  for (const end = Date.now() + 20000; !wsUrl && Date.now() < end; await wait(100)) {
    try {
      const [p, at] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/);
      wsUrl = `ws://127.0.0.1:${p}${at}`;
    } catch { /* wait */ }
  }
  if (!wsUrl) {
    child.kill();
    server.close();
    throw new Error('Headless browser did not start');
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
  };
  const send = (method, params = {}, sessionId, ms = 30000) => new Promise((ok, no) => {
    const k = ++id;
    const timer = setTimeout(() => { waiting.delete(k); no(new Error(`${method} timed out`)); }, ms);
    timer.unref?.();
    waiting.set(k, (m) => { clearTimeout(timer); if (m.error) no(new Error(m.error.message)); else ok(m.result); });
    ws.send(JSON.stringify({ id: k, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Page.navigate', { url: pageUrl }, sessionId);

  const run = async (expression, ms = 240000) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId, ms);
    if (r.exceptionDetails) {
      throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split('\n').slice(0, 4).join(' '));
    }
    return r.result.value;
  };
  const ready = async (expression, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(80)) {
      if (await run(expression, 5000).catch(() => false)) return;
    }
    throw new Error('Lesson page did not become ready');
  };
  const close = async () => {
    try { await Promise.race([send('Browser.close').catch(() => undefined), wait(1500)]); } catch { /* ignore */ }
    try { ws.close(); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
    try { server.close(); } catch { /* ignore */ }
    await wait(300);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 4 }); } catch { /* ignore */ }
  };

  return { run, ready, close };
}

export async function exportHtmlToMp4(htmlPath, outMp4, options = {}) {
  const aspect = options.aspect === '9:16' ? '9:16' : '16:9';
  const fps = Math.max(15, Math.min(60, Number(options.fps) || 30));
  const captions = options.captions !== false;
  const voice = options.voice !== false;
  const html = readFileSync(resolve(htmlPath), 'utf8');
  const target = resolve(outMp4);
  mkdirSync(dirname(target), { recursive: true });

  const page = await openSecurePage(html, aspect === '9:16' ? 720 : 1280, aspect === '9:16' ? 1280 : 720);
  try {
    await page.ready('Boolean(window.pad && typeof window.__pencilExportMp4 === "function")', 20000);
    const res = await page.run(`(async () => {
      const out = await window.__pencilExportMp4(window.pad, {
        aspect: ${JSON.stringify(aspect)},
        fps: ${fps},
        captions: ${JSON.stringify(captions)},
        voice: ${JSON.stringify(voice)},
      });
      const bytes = new Uint8Array(await out.blob.arrayBuffer());
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return { base64: btoa(bin), mime: out.mime, width: out.width, height: out.height, frames: out.frames, hasAudio: out.hasAudio, secure: window.isSecureContext, wc: typeof VideoEncoder === 'function' };
    })()`, 420000);

    const rawBuf = Buffer.from(res.base64, 'base64');
    if (res.mime.includes('mp4')) {
      writeFileSync(target, rawBuf);
    } else {
      const dir = mkdtempSync(join(tmpdir(), 'pencil-mp4-'));
      const tmpIn = join(dir, 'in.webm');
      writeFileSync(tmpIn, rawBuf);
      try {
        await runFfmpeg(['-y', '-loglevel', 'error', '-i', tmpIn, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', target]);
      } finally {
        try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    }
    if (!existsSync(target)) throw new Error('MP4 export wrote no output file');
    return { path: target, bytes: rawBuf.length, width: res.width, height: res.height, frames: res.frames, hasAudio: res.hasAudio, mime: res.mime, secure: res.secure, webcodecs: res.wc };
  } finally {
    await page.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inHtml, outMp4, ...flags] = process.argv.slice(2);
  if (!inHtml || !outMp4) {
    console.error('Usage: node scripts/cli-export-mp4.mjs <lesson.html> <out.mp4> [--aspect 16:9|9:16] [--fps 30] [--captions on|off] [--voice on|off]');
    process.exit(1);
  }
  const flag = (name, def) => {
    const i = flags.indexOf(name);
    return i >= 0 ? flags[i + 1] : def;
  };
  try {
    const info = await exportHtmlToMp4(inHtml, outMp4, {
      aspect: flag('--aspect', '16:9'),
      fps: Number(flag('--fps', '30')),
      captions: flag('--captions', 'on') !== 'off',
      voice: flag('--voice', 'on') !== 'off',
    });
    console.log('EXPORTED:', JSON.stringify(info));
    process.exit(0);
  } catch (err) {
    console.error('EXPORT FAILED:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
