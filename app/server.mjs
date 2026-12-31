// The sketchpad as an app on your own computer: fill in .env, then `npm start`.
// It shows how to put the skill behind a page. Before you open it to others, add sign-in and a limit on how much each may ask.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { openSketchpad } from '../src/explain.ts';
import { optionsFrom } from '../src/settings.ts';

const here = (p) => new URL(p, import.meta.url), env = resolve(import.meta.dirname, '../.env');
if (existsSync(env)) process.loadEnvFile(env);
let pad;
try { pad = await openSketchpad(optionsFrom(process.env)); } catch (err) { console.error(err.message); process.exit(1); }

const FILES = { '/': ['./index.html', 'text/html; charset=utf-8'], '/player/sketchpad.js': ['../player/sketchpad.js', 'text/javascript; charset=utf-8'], '/player/sketchpad.css': ['../player/sketchpad.css', 'text/css; charset=utf-8'], '/player/hand.woff2': ['../player/hand.woff2', 'font/woff2'] };
const MOST = 80 * 1024 * 1024;

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (req.method === 'GET' && FILES[path]) { res.writeHead(200, { 'content-type': FILES[path][1], 'cache-control': 'no-cache' }); return res.end(readFileSync(here(FILES[path][0]))); }
  if (req.method !== 'POST' || path !== '/explain') { res.writeHead(404); return res.end(); }
  // Only this page may ask: another website open in the same browser must not spend your key.
  const origin = req.headers.origin;
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '') || (origin && new URL(origin).host !== req.headers.host)) { res.writeHead(403); return res.end(); }
  const stop = new AbortController(); res.on('close', () => stop.abort());
  try {
    const bits = []; let size = 0;
    for await (const b of req) { size += b.length; if (size > MOST) { res.writeHead(413, { 'content-type': 'text/plain' }); return res.end('The files are too large together. Send less than 60 MB.'); } bits.push(b); }
    const asked = JSON.parse(Buffer.concat(bits).toString('utf8'));
    // One event a line, each sent as soon as it is ready.
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    await pad.explain({
      question: String(asked.question ?? '').slice(0, 8000), view: ['2d', '3d'].includes(asked.view) ? asked.view : 'auto', lessonSoFar: String(asked.lessonSoFar ?? '').slice(0, 2500) || undefined,
      files: (Array.isArray(asked.files) ? asked.files : []).slice(0, 8).map((f) => ({ name: String(f.name ?? 'file').slice(0, 200), data: Buffer.from(String(f.data ?? ''), 'base64') })), signal: stop.signal,
    }, (event) => res.write(`${JSON.stringify(event)}\n`));
    res.end();
  } catch (err) { if (!stop.signal.aborted) { console.error(err); if (!res.headersSent) res.writeHead(400); res.end(); } }
});
const port = Number(process.env.PORT) || 4321;
server.on('error', (err) => { console.error(err.code === 'EADDRINUSE' ? `Port ${port} is taken. Set PORT to another number.` : err.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}`));
for (const sign of ['SIGINT', 'SIGTERM']) process.on(sign, async () => { server.close(); server.closeAllConnections(); await pad.close(); process.exit(0); });
