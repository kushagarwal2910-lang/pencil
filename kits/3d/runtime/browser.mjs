/**
 * One headless browser, several pages at a time, no dependencies and no
 * network: enough to run every drawing and model in the test set at once.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATHS = [process.env.CHROMIUM_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openBrowser({ soft = false } = {}) {
  const path = PATHS.find((p) => p && existsSync(p));
  if (!path) throw new Error('no Chrome or Edge found; set CHROMIUM_PATH');
  const profile = mkdtempSync(join(tmpdir(), 'kit-test-'));
  const child = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-sync', '--hide-scrollbars', '--mute-audio', ...(soft ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : []), '--ignore-gpu-blocklist', '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'], { stdio: 'ignore' });
  let url;
  for (const end = Date.now() + 20000; !url && Date.now() < end; await wait(100)) try { const [port, at] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/); url = `ws://127.0.0.1:${port}${at}`; } catch { /* not yet */ }
  if (!url) { child.kill(); throw new Error('the browser did not start'); }
  const ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const waiting = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } };
  const send = (method, params = {}, sessionId, ms = 30000) => new Promise((ok, no) => { const k = ++id, timer = setTimeout(() => { waiting.delete(k); no(new Error(`${method} took too long`)); }, ms); timer.unref(); waiting.set(k, (m) => { clearTimeout(timer); if (m.error) no(new Error(m.error.message)); else ok(m.result); }); ws.send(JSON.stringify({ id: k, method, params, sessionId })); });
  return {
    /** Load a page from its text, hand it to `use`, close it again. */
    async page(html, { width = 1200, height = 675 }, use) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      try {
        await send('Page.enable', {}, sessionId);
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        const { frameTree } = await send('Page.getFrameTree', {}, sessionId);
        await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, sessionId);
        const run = async (expression, ms = 20000) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId, ms); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split('\n').slice(0, 2).join(' ')); return r.result.value; };
        const ready = async (expression, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await run(expression).catch(() => false)) return; throw new Error('the page never became ready'); };
        const shot = async (scale = 1, size) => Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 82, captureBeyondViewport: Boolean(size), clip: { x: 0, y: 0, width: size?.[0] ?? width, height: size?.[1] ?? height, scale } }, sessionId)).data, 'base64');
        return await use({ run, ready, shot });
      } finally { await send('Target.closeTarget', { targetId }).catch(() => undefined); }
    },
    async close() { await Promise.race([send('Browser.close').catch(() => undefined), wait(2000)]); try { ws.close(); } catch { /* closed */ } child.kill(); await wait(400); try { rmSync(profile, { recursive: true, force: true, maxRetries: 4 }); } catch { /* the system clears it */ } },
  };
}
/** Run `work` over a list, a few at a time. */
export async function pool(list, size, work) { const out = []; let next = 0; await Promise.all([...Array(Math.min(size, list.length))].map(async () => { while (next < list.length) { const i = next++; out[i] = await work(list[i], i); } })); return out; }
