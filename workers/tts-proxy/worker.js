/**
 * Zero-Cost Cloudflare Worker Edge-TTS Proxy (Free Tier: 100,000 req/day, zero API key).
 * Implements Microsoft Edge Read Aloud Sec-MS-GEC v2 (CS64 + SHA-256) + MUID handshake
 * and returns crisp studio MP3 audio directly to docs/play/index.html (<400ms, 100+ languages).
 *
 * Deploy:
 *   npx wrangler deploy --config workers/tts-proxy/wrangler.toml
 */
const EDGE_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_URL = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TOKEN}`;
const CHROMIUM_FULL = '143.0.3650.75';
const CHROMIUM_MAJOR = CHROMIUM_FULL.split('.')[0];
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL}`;
const WIN_EPOCH = 11644473600;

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

// --- Sec-MS-GEC v2 (CS64 + SHA-256) matching upstream rany2/edge-tts 7.3+ ---
const SHA256_INIT = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19];
const SHA256_STATE = [0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2];
const SHA256_SCHED = [0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6, 0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564];
const SHA256_K = [
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
  0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
  0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
  0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
  0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];
const SHA256_ADJ = 0xC9DC06A7;
const SHA256_BLK_K = [...SHA256_K.slice(0, 14), SHA256_ADJ, ...SHA256_K.slice(15)];
const CS64_COEFF = [
  [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
];

const mul32 = (a, b) => Math.imul(a, b) >>> 0;
const rol16 = (v) => (((v << 16) | (v >>> 16)) >>> 0);
const rotr = (v, n) => (((v >>> n) | (v << (32 - n))) >>> 0);
const sigma0 = (v) => (rotr(v, 7) ^ rotr(v, 18) ^ (v >>> 3)) >>> 0;
const sigma1 = (v) => (rotr(v, 17) ^ rotr(v, 19) ^ (v >>> 10)) >>> 0;
const Sigma0 = (v) => (rotr(v, 2) ^ rotr(v, 13) ^ rotr(v, 22)) >>> 0;
const Sigma1 = (v) => (rotr(v, 6) ^ rotr(v, 11) ^ rotr(v, 25)) >>> 0;

function sha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const K = firstRound === 14 ? SHA256_BLK_K : SHA256_K;
  for (let i = firstRound; i < 64; i++) {
    const t1 = (h + Sigma1(e) + ((g ^ (e & (f ^ g))) >>> 0) + K[i] + words[i]) >>> 0;
    const t2 = (Sigma0(a) + (((a & b) | (c & (a | b))) >>> 0)) >>> 0;
    h = g; g = f; f = e; e = (d + t1) >>> 0;
    d = c; c = b; b = a; a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function expandSchedule(words, from = 16) {
  for (let i = from; i < 64; i++) {
    words[i] = (sigma1(words[i - 2]) + words[i - 7] + sigma0(words[i - 15]) + words[i - 16]) >>> 0;
  }
}

function sha256TokenDigest(data) {
  const words = new Array(64).fill(0);
  words[14] = ((data[0] << 16) | (data[1] << 8) | data[2]) >>> 0;
  words[15] = ((data[3] << 24) | (data[4] << 16) | (data[5] << 8) | data[6]) >>> 0;
  for (let i = 16; i < 30; i++) {
    let val = SHA256_SCHED[i - 16];
    if (i - 2 >= 14) val = (val + (i === 16 ? ((sigma1(words[i - 2]) ^ 0x000B92C0) >>> 0) : sigma1(words[i - 2]))) >>> 0;
    if (i - 7 >= 14) val = (val + words[i - 7]) >>> 0;
    if (i - 15 >= 14) val = (val + (i === 29 ? ((sigma0(words[i - 15]) ^ 0x059C0B80) >>> 0) : sigma0(words[i - 15]))) >>> 0;
    words[i] = val >>> 0;
  }
  words[30] = (sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14] + SHA256_ADJ - SHA256_K[14]) >>> 0;
  expandSchedule(words, 31);
  const w0 = sha256Rounds(SHA256_STATE, words, 14);
  let state = SHA256_INIT.map((x, i) => (x + w0[i]) >>> 0);

  const totalLen = 57 + data.length;
  const tail = data.subarray(7);
  const padZeros = ((55 - totalLen) % 64 + 64) % 64;
  const padded = new Uint8Array(tail.length + 1 + padZeros + 8);
  padded.set(tail, 0);
  padded[tail.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setBigUint64(padded.length - 8, BigInt(totalLen) * 8n, false);

  for (let off = 0; off < padded.length; off += 64) {
    const bw = new Array(64);
    for (let j = 0; j < 16; j++) bw[j] = dv.getUint32(off + j * 4, false);
    expandSchedule(bw, 16);
    const wrk = sha256Rounds(state, bw, 0);
    state = state.map((x, i) => (x + wrk[i]) >>> 0);
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, state[i], false);
  return out;
}

function cs64Digest(data, digest) {
  const ddv = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const keyA = (ddv.getUint32(0, true) | 1) >>> 0;
  const keyB = (ddv.getUint32(4, true) | 1) >>> 0;
  const facA = mul32(keyA, 0x82893933);
  const facB = mul32(keyB, 0x82893933);

  const terms = [];
  const offsets = [];
  for (let i = 0; i < CS64_COEFF.length; i++) {
    terms.push(mul32(CS64_COEFF[i][0], i % 2 === 0 ? facA : facB));
    offsets.push(CS64_COEFF[i][1] >>> 0);
  }

  const rawLen = data.length + 1;
  const padLen = rawLen + ((4 - (rawLen % 4)) % 4);
  let wordCount = padLen / 4;
  if (wordCount % 2 === 1) wordCount += 1;
  const buf = new Uint8Array(wordCount * 4);
  buf.set(data, 1);
  const bdv = new DataView(buf.buffer);
  for (let i = 0; i < wordCount; i++) {
    const word = bdv.getUint32(i * 4, true);
    let term = mul32(word, i % 2 === 0 ? keyA : keyB);
    let offset = mul32(rol16(word), i % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (i === 0) {
      term = (term + mul32(0xF2F90B1A, facA)) >>> 0;
      offset = (offset + 0x0B1A0000) >>> 0;
    }
    terms.push(term);
    offsets.push(offset);
  }

  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1];
    let t = rol16((offsets[i] + x) >>> 0);
    let q = mul32(t, 0x76F50F34);
    swapAcc = (swapAcc + ((mul32(rol16(q), 0xC3EFEA97) + q) >>> 0)) >>> 0;
    t = rol16((offsets[i + 1] + y) >>> 0);
    q = mul32(t, 0x1881CE3C);
    swapLast = (mul32(rol16(q), 0x35BD1EC9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (mul32(state, keyA) + x) >>> 0;
    state = mul32(rol16(state), 0xCF98B111);
    state = mul32(rol16(state), 0x87085B9F);
    state = mul32(rol16(state), 0x12CEB96D);
    state = mul32(rol16(state), 0x257E1D83);
    acc = (acc + state) >>> 0;
    t = (mul32(state, keyB) + y) >>> 0;
    t = mul32(rol16(t), 0xA27416F5);
    t = mul32(rol16(t), 0xD38396FF);
    state = mul32(rol16(mul32(rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = (acc + state) >>> 0;
  }

  const out = new Uint8Array(8);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, (swapLast ^ state) >>> 0, true);
  odv.setUint32(4, (swapAcc ^ acc) >>> 0, true);
  return out;
}

const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export function generateSecMsGecV2(unixSeconds = Date.now() / 1000) {
  let ticks = Math.floor(unixSeconds) + WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = BigInt(ticks) * 10000000n;
  const input = new TextEncoder().encode(`${ticks100ns}${EDGE_TOKEN}`);
  const digest = sha256TokenDigest(input);
  const cs64 = cs64Digest(input, digest);
  return `${toHex(cs64)}-${toHex(digest)}`;
}

// --- Edge Read Aloud WebSocket Synthesis ---
const escXml = (s) => String(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hexId = () => crypto.randomUUID().replace(/-/g, '');
const dateToString = () => new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');

function formatVoiceName(voice) {
  const m = /^([a-z]{2,})-([A-Z]{2,})-(.+Neural)$/.exec(String(voice || ''));
  if (!m) return voice;
  let [, lang, region, name] = m;
  if (name.includes('-')) {
    const parts = name.split('-');
    region += `-${parts[0]}`;
    name = parts[1];
  }
  return `Microsoft Server Speech Text to Speech Voice (${lang}-${region}, ${name})`;
}

async function openEdgeWebSocket(skewSec = 0) {
  const gec = generateSecMsGecV2(Date.now() / 1000 + skewSec);
  const muid = hexId().toUpperCase();
  const url = `${EDGE_URL}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${hexId()}`;
  return fetch(url, {
    headers: {
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`,
      Cookie: `muid=${muid};`,
    },
  });
}

async function synthesizeEdgeMp3(text, voice) {
  let wsResp = await openEdgeWebSocket(0);
  if (!wsResp.webSocket && wsResp.status === 403) {
    const serverDate = wsResp.headers.get('date');
    if (serverDate) {
      const skew = Math.round(Date.parse(serverDate) / 1000 - Date.now() / 1000);
      wsResp = await openEdgeWebSocket(skew);
    }
  }
  const ws = wsResp.webSocket;
  if (!ws) throw new Error(`Edge TTS WebSocket upgrade rejected (HTTP ${wsResp.status})`);
  ws.accept();

  const reqId = hexId();
  const ts = dateToString();
  const fullVoice = formatVoiceName(voice);
  const chunks = [];
  const audioDone = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('Edge TTS timed out')); }, 15000);
    ws.addEventListener('message', (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data.includes('Path:turn.end')) { clearTimeout(timer); try { ws.close(); } catch {} resolve(); }
      } else if (ev.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(ev.data);
        if (bytes.length > 2) {
          const hdrLen = (bytes[0] << 8) | bytes[1];
          if (hdrLen + 2 < bytes.length) chunks.push(bytes.subarray(hdrLen + 2));
        }
      }
    });
    ws.addEventListener('error', (e) => { clearTimeout(timer); reject(e); });
  });

  ws.send(
    `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
    `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`,
  );
  ws.send(
    `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n` +
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${fullVoice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>${escXml(text)}</prosody></voice></speak>`,
  );
  await audioDone;

  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  if (!total) throw new Error('Edge TTS returned empty audio');
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') return new Response('POST { text, language, voice? }', { status: 405, headers: CORS });
    try {
      const { text, language = 'en', voice = '' } = await request.json();
      const cleanText = String(text || '').trim();
      if (!cleanText || cleanText.length > 1200) return new Response('Invalid text', { status: 400, headers: CORS });
      const base = String(language).toLowerCase().split(/[-_]/)[0];
      const chosen = voice || VOICES[base] || VOICES.en;

      // Edge-cache synthesized MP3s globally at Cloudflare PoPs (<150ms on repeat hits!).
      const keyHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${chosen}|${cleanText}`))));
      const cacheKey = new Request(`https://pencil-tts-proxy.cache/${keyHash}.mp3`, { method: 'GET' });
      const cache = caches.default;
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        for (const [k, v] of Object.entries(CORS)) hitHeaders.set(k, v);
        hitHeaders.set('X-Pencil-Cache', 'HIT');
        return new Response(cached.body, { status: 200, headers: hitHeaders });
      }

      const mp3 = await synthesizeEdgeMp3(cleanText, chosen);
      const resp = new Response(mp3, {
        status: 200,
        headers: {
          ...CORS,
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'public, max-age=604800',
          'X-Pencil-Cache': 'MISS',
        },
      });
      ctx?.waitUntil?.(cache.put(cacheKey, resp.clone()).catch(() => {}));
      return resp;
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err?.message || err) }), { status: 502, headers: { ...CORS, 'Content-Type': 'application/json' } });
    }
  },
};
