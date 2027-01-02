/**
 * Optional Zero-Cost Cloudflare Worker Edge-TTS Proxy (Free Tier: 100,000 req/day, zero API key).
 * Forwards text + language/voice to Microsoft Edge Read Aloud with the required Edge headers
 * and returns crisp studio MP3 audio directly to docs/play/index.html (<300ms, 100+ languages).
 *
 * Deploy:
 *   cd workers/tts-proxy && npx wrangler deploy
 * Then pass ?ttsProxy=https://<your-worker>.workers.dev to docs/play/index.html
 * (or set window.__PENCIL_TTS_PROXY__ / localStorage['pencil-tts-proxy']).
 */
const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_URL = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TOKEN}`;
const VOICES = {
  en: 'en-US-AriaNeural',
  hi: 'hi-IN-SwaraNeural',
  es: 'es-ES-ElviraNeural',
  ar: 'ar-SA-ZariyahNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  ja: 'ja-JP-NanamiNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  pt: 'pt-BR-FranciscaNeural',
  ru: 'ru-RU-SvetlanaNeural',
  ko: 'ko-KR-SunHiNeural',
  it: 'it-IT-ElsaNeural',
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const escXml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hexId = () => crypto.randomUUID().replace(/-/g, '');

async function secMsGec() {
  const winTicks = BigInt(Math.floor(Date.now() / 1000) + 11644473600) * 10000000n;
  const rounded = winTicks - (winTicks % 3000000000n);
  const data = new TextEncoder().encode(`${rounded}${EDGE_TOKEN}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function synthesizeEdgeMp3(text, voice) {
  const gec = await secMsGec();
  const wsResp = await fetch(`${EDGE_URL}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=1-130.0.2849.68`, {
    headers: {
      Upgrade: 'websocket',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
    },
  });
  const ws = wsResp.webSocket;
  if (!ws) throw new Error('Edge TTS WebSocket upgrade rejected');
  ws.accept();

  const reqId = hexId();
  const chunks = [];
  const audioDone = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('Edge TTS timed out')); }, 15000);
    ws.addEventListener('message', (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data.includes('Path:turn.end')) { clearTimeout(timer); try { ws.close(); } catch {} resolve(); }
      } else if (ev.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(ev.data);
        const hdrLen = (bytes[0] << 8) | bytes[1];
        if (hdrLen + 2 < bytes.length) chunks.push(bytes.subarray(hdrLen + 2));
      }
    });
    ws.addEventListener('error', (e) => { clearTimeout(timer); reject(e); });
  });

  ws.send(`Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`);
  ws.send(`X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n<speak version='1.0' xml:lang='en-US'><voice name='${voice}'><prosody rate='+0%' pitch='+0Hz'>${escXml(text)}</prosody></voice></speak>`);
  await audioDone;

  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') return new Response('POST { text, language, voice? }', { status: 405, headers: CORS });
    try {
      const { text, language = 'en', voice = '' } = await request.json();
      if (!text || String(text).length > 1200) return new Response('Invalid text', { status: 400, headers: CORS });
      const base = String(language).toLowerCase().split(/[-_]/)[0];
      const chosen = voice || VOICES[base] || VOICES.en;
      const mp3 = await synthesizeEdgeMp3(String(text), chosen);
      return new Response(mp3, { status: 200, headers: { ...CORS, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400' } });
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err?.message || err) }), { status: 502, headers: { ...CORS, 'Content-Type': 'application/json' } });
    }
  },
};
