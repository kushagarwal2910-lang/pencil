/**
 * Whatever a student hands over, turned into words and pictures any model can
 * take: PDF, photographs, PowerPoint, Word, Excel, e-books, web pages, plain
 * text and links to any of them. Nothing here calls a model.
 *
 * A PDF's words are read here; its pages are photographed in the headless
 * browser only when somebody has to see them (a scan, a figure, a page asked
 * for by number). Photographs go through the same browser, which turns them the
 * right way up and makes them small enough to send.
 */
import { lookup } from 'node:dns';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib';

export interface Picture { type: string; data: Buffer; where: string }
/** One page, slide, sheet or stretch of text. */
export interface Part { where: string; text: string; n: number }
export interface Material {
  name: string;
  kind: 'pdf' | 'slides' | 'document' | 'sheet' | 'book' | 'web page' | 'picture' | 'text';
  parts: Part[];
  pictures: Picture[];
  /** Photographs of the pages with these numbers. */
  photograph?: (pages: number[]) => Promise<Picture[]>;
}
export type Source = { name: string; data: Buffer } | { url: string } | { name?: string; text: string };
/** A page in the headless browser: what openInspector() returns as `page`. */
export type Browse = (html: string, size: { width?: number; height?: number }, use: (page: { run(js: string, ms?: number): Promise<any>; ready(js: string, ms?: number): Promise<void> }) => Promise<any>) => Promise<any>;
export interface ReadOptions { page: Browse; signal?: AbortSignal; /** Let links reach this computer and its own network. Never in an app that others use. */ privateLinks?: boolean }

/** Something the student can put right, in words to show them. */
export class CannotRead extends Error {}

const MOST = 40 * 1024 * 1024;
const LONGEST_SIDE = 1568;

export async function readSource(source: Source, options: ReadOptions): Promise<Material> {
  if ('text' in source) return { name: source.name ?? 'pasted text', kind: 'text', parts: cut(source.text), pictures: [] };
  if ('url' in source) {
    if (/(?:youtube\.com|youtu\.be)/i.test(source.url)) {
      try {
        const { ingestYoutube, formatTimestamp } = await import('../scripts/ingest.mjs');
        const yt = await ingestYoutube(source.url);
        return {
          name: yt.title,
          kind: 'text',
          parts: yt.segments.map((s: any, i: number) => ({ n: i + 1, where: formatTimestamp(s.startMs), text: s.text })),
          pictures: [],
        };
      } catch (err) {
        throw new CannotRead(err instanceof Error ? err.message : String(err));
      }
    }
    const got = await fetchLink(source.url, options);
    return readFile(got.name, got.data, options, got.type);
  }
  return readFile(source.name, source.data, options);
}

async function readFile(name: string, data: Buffer, options: ReadOptions, type = ''): Promise<Material> {
  if (!data.length) throw new CannotRead(`${name} is empty.`);
  if (data.length > MOST) throw new CannotRead(`${name} is over 40 MB. Send a smaller file, or only the pages you need.`);
  const start = data.subarray(0, 16), text = start.toString('latin1'), ext = /\.(\w+)$/.exec(name.toLowerCase())?.[1] ?? '';
  if (data.subarray(0, 1024).includes('%PDF-')) return readPdf(name, data, options);
  if (text.startsWith('PK\x03\x04')) return readOffice(name, data, options);
  if (text.startsWith('\xd0\xcf\x11\xe0')) throw new CannotRead(`${name} is in an old Office format. Save it as .pptx, .docx or .pdf and send that.`);
  if (/ftyp(hei|hev|mif1|msf1)/.test(text)) throw new CannotRead(`${name} is a HEIC photo. Save or send it as JPEG.`);
  if (text.startsWith('\xff\xd8') || text.startsWith('\x89PNG') || text.startsWith('GIF8') || text.startsWith('BM') || (text.startsWith('RIFF') && text.includes('WEBP')) || /ftypavif/.test(text)) return { name, kind: 'picture', parts: [], pictures: [await steady(data, name, options)] };
  if (/ftyp|^ID3|^OggS|^RIFF|^\x1aE\xdf\xa3|^\xff[\xfb\xf3\xf2]/.test(text) || /^(mp3|mp4|mov|m4a|wav|webm|avi|mkv)$/.test(ext)) throw new CannotRead(`${name} is sound or video, which cannot be read. Send its transcript as text.`);
  const words = decode(data, type);
  if (words === undefined) throw new CannotRead(`${name} is not a kind of file that can be read. Send a PDF, a picture, PowerPoint, Word, Excel or text.`);
  if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(words)) return { name, kind: 'picture', parts: [], pictures: [await steady(data, name, options, 'image/svg+xml')] };
  if (/html/.test(type) || /^(html?|xhtml)$/.test(ext) || /^\s*<(!doctype html|html)/i.test(words)) {
    const page = readHtml(words);
    if (page.text.length < 200) throw new CannotRead(`${name} shows almost no text without signing in or running its scripts. Copy the part you need and paste it, or send a screenshot.`);
    return { name: page.title || name, kind: 'web page', parts: cut(page.text), pictures: [] };
  }
  return { name, kind: 'text', parts: cut(words), pictures: [] };
}

/* ---- pictures ---- */

/** The right way up, no larger than a model looks at, and a kind every model takes. */
async function steady(data: Buffer, where: string, { page }: ReadOptions, type = ''): Promise<Picture> {
  try {
    const out: string = await page('<!doctype html><body></body>', { width: 400, height: 300 }, ({ run }) => run(`(async () => {
      const img = new Image(); img.src = 'data:${type || 'image/*'};base64,${data.toString('base64')}'; await img.decode();
      const w = img.naturalWidth || 1200, h = img.naturalHeight || 900, k = Math.min(1, ${LONGEST_SIDE} / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1]; })()`, 30000));
    return { type: 'image/jpeg', data: Buffer.from(out, 'base64'), where };
  } catch { throw new CannotRead(`${where} could not be opened as a picture. It may be damaged.`); }
}

/* ---- PDF ---- */

const need = createRequire(import.meta.url);
const pdfFolder = () => { try { return dirname(need.resolve('pdfjs-dist/package.json')); } catch { throw new CannotRead('PDF files need the package pdfjs-dist. Run "npm install" in the sketchpad folder once.'); } };

let reader: Promise<any> | undefined;
/** Only its words are read here, so what it lacks for drawing outside a browser is no loss, and its warnings about it are kept quiet. */
const pdfReader = (folder: string) => reader ??= (async () => {
  const { warn, log } = console, quiet = (say: typeof warn) => (...what: unknown[]) => { if (!/@napi-rs\/canvas|polyfill/.test(String(what[0]))) say(...what); };
  console.warn = quiet(warn); console.log = quiet(log);
  try { return await import(pathToFileURL(join(folder, 'legacy/build/pdf.mjs')).href); } finally { console.warn = warn; console.log = log; }
})();

async function readPdf(name: string, data: Buffer, options: ReadOptions): Promise<Material> {
  const folder = pdfFolder(), pdf = await pdfReader(folder);
  const at = (p: string) => `${join(folder, p).replace(/\\/g, '/')}/`;
  let doc: any;
  try { doc = await pdf.getDocument({ data: new Uint8Array(data), cMapUrl: at('cmaps'), cMapPacked: true, standardFontDataUrl: at('standard_fonts'), useSystemFonts: false, disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise; } catch (err) {
    throw new CannotRead((err as Error)?.name === 'PasswordException' ? `${name} is locked with a password. Send a copy without one.` : `${name} could not be opened. It may be damaged.`);
  }
  const parts: Part[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    options.signal?.throwIfAborted();
    const page = await doc.getPage(n), items = (await page.getTextContent()).items as Array<{ str: string; hasEOL: boolean }>;
    parts.push({ where: `page ${n}`, n, text: items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join('').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() });
    page.cleanup();
  }
  await doc.loadingTask.destroy();
  return { name, kind: 'pdf', parts, pictures: [], photograph: (pages) => photographPdf(name, data, pages, folder, options) };
}

async function photographPdf(name: string, data: Buffer, pages: number[], folder: string, { page }: ReadOptions): Promise<Picture[]> {
  if (!pages.length) return [];
  const code = (f: string) => readFileSync(join(folder, 'legacy/build', f)).toString('base64');
  const shots: string[] = await page('<!doctype html><body></body>', { width: 400, height: 300 }, async ({ run }) => {
    // Its worker is loaded as a plain module beside it: a page with no address cannot start one.
    await run(`(async () => { globalThis.pdfjsWorker = await import('data:text/javascript;base64,${code('pdf.worker.min.mjs')}'); globalThis.pdf = await import('data:text/javascript;base64,${code('pdf.min.mjs')}'); return 1; })()`, 30000);
    await run(`(async () => { const raw = atob('${data.toString('base64')}'), bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0)); globalThis.doc = await pdf.getDocument({ data: bytes, verbosity: 0, isEvalSupported: false }).promise; return 1; })()`, 60000);
    const out: string[] = [];
    for (const n of pages) out.push(await run(`(async () => { const p = await doc.getPage(${n}), one = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(3, ${LONGEST_SIDE} / Math.max(one.width, one.height)) }), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height); await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise; return c.toDataURL('image/jpeg', 0.85).split(',')[1]; })()`, 30000));
    return out;
  });
  return shots.map((s, i) => ({ type: 'image/jpeg', data: Buffer.from(s, 'base64'), where: `${name}, page ${pages[i]}` }));
}

/* ---- Office files and e-books: a zip of XML ---- */

function unzip(data: Buffer): { names: string[]; read: (name: string) => Buffer | undefined } {
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new CannotRead('The file is damaged.');
  const entries = new Map<string, { at: number; size: number; method: number }>();
  let left = 300 * 1024 * 1024;
  for (let k = data.readUInt16LE(end + 10), p = data.readUInt32LE(end + 16); k > 0 && data.readUInt32LE(p) === 0x02014b50; k--) {
    const n = data.readUInt16LE(p + 28);
    entries.set(data.toString('utf8', p + 46, p + 46 + n), { method: data.readUInt16LE(p + 10), size: data.readUInt32LE(p + 20), at: data.readUInt32LE(p + 42) });
    p += 46 + n + data.readUInt16LE(p + 30) + data.readUInt16LE(p + 32);
  }
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name.replace(/^\//, ''));
      if (!e) return undefined;
      const from = e.at + 30 + data.readUInt16LE(e.at + 26) + data.readUInt16LE(e.at + 28), raw = data.subarray(from, from + e.size);
      const out = e.method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, left) });
      left -= out.length;
      return out;
    },
  };
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', times: '×', deg: '°', middot: '·', bull: '•' };
const plain = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => { try { return e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NAMED[e.toLowerCase()] ?? all; } catch { return ''; } });
/** The paragraphs of a drawing or a document, its tables row by row, formulas as their letters. */
function paragraphs(xml: string): string {
  const line = (p: string) => plain([...p.matchAll(/<(?:a|w|m):t(?:\s[^>]*)?>([^<]*)<|<(?:a:br|w:br|w:tab)\b/g)].map((m) => m[1] ?? ' ').join('')).replace(/\s+/g, ' ').trim();
  const rows = xml.replace(/<(a|w):tr[\s>][\s\S]*?<\/\1:tr>/g, (row, ns: string) => `<${ns}:p><${ns}:t>${[...row.matchAll(new RegExp(`<${ns}:tc[\\s>][\\s\\S]*?</${ns}:tc>`, 'g'))].map((c) => line(c[0]).replace(/&/g, '&amp;').replace(/</g, '&lt;')).join(' | ')}</${ns}:t></${ns}:p>`);
  return [...rows.matchAll(/<(a|w):p(?:\s[^>]*)?>[\s\S]*?<\/\1:p>/g)].map((m) => line(m[0])).filter(Boolean).join('\n');
}
/** What a part points at: its pictures, its chart, its notes. */
function links(zip: ReturnType<typeof unzip>, part: string): Map<string, { kind: string; to: string }> {
  const cutAt = part.lastIndexOf('/'), folder = part.slice(0, cutAt), rels = zip.read(`${folder}/_rels/${part.slice(cutAt + 1)}.rels`)?.toString('utf8') ?? '', out = new Map<string, { kind: string; to: string }>();
  for (const [tag] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const get = (k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(tag)?.[1] ?? '', target = plain(get('Target'));
    if (get('TargetMode') === 'External') continue;
    const way = target.startsWith('/') ? [] : folder.split('/');
    for (const step of target.split('/')) if (step === '..') way.pop(); else if (step && step !== '.') way.push(step);
    out.set(get('Id'), { kind: get('Type').split('/').pop() ?? '', to: way.join('/') });
  }
  return out;
}
function chart(xml: string): string {
  const points = (s: string, tag: string) => [...(new RegExp(`<c:${tag}>[\\s\\S]*?</c:${tag}>`).exec(s)?.[0] ?? '').matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => plain(m[1]!));
  const series = [...xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map(([s]) => { const names = points(s, 'cat').length ? points(s, 'cat') : points(s, 'xVal'), values = points(s, 'val').length ? points(s, 'val') : points(s, 'yVal'); return `${points(s, 'tx')[0] ?? 'values'}: ${values.map((v, i) => (names[i] ? `${names[i]} = ${v}` : v)).join(', ')}`; });
  return series.length ? `[${/<c:(bar|line|pie|area|scatter|doughnut)Chart\b/.exec(xml)?.[1] ?? ''} chart] ${series.join('; ')}` : '';
}

async function readOffice(name: string, data: Buffer, options: ReadOptions): Promise<Material> {
  let zip: ReturnType<typeof unzip>;
  try { zip = unzip(data); } catch { throw new CannotRead(`${name} could not be opened. It may be damaged or not fully uploaded.`); }
  const read = (p: string) => zip.read(p)?.toString('utf8') ?? '';
  const pictures: Picture[] = [];
  /** Photographs and diagrams, not icons and logos; twelve at most. */
  const take = async (path: string, where: string) => {
    if (pictures.length >= 12 || !/\.(png|jpe?g|gif|webp|bmp)$/i.test(path)) return;
    const raw = zip.read(path);
    if (raw && raw.length > 6000) await steady(raw, where, options).then((p) => pictures.push(p), () => undefined);
  };

  if (zip.names.includes('ppt/presentation.xml')) {
    const parts: Part[] = [], deck = links(zip, 'ppt/presentation.xml');
    const slides = [...read('ppt/presentation.xml').matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => deck.get(m[1]!)?.to).filter((p): p is string => Boolean(p));
    for (const [i, path] of slides.entries()) {
      const more: string[] = [];
      for (const { kind, to } of links(zip, path).values()) {
        if (kind === 'notesSlide') { const said = paragraphs(read(to)).replace(/(^|\n)\d+$/, '').trim(); if (said) more.push(`Speaker notes: ${said}`); }
        else if (kind === 'chart') more.push(chart(read(to)));
        else if (kind === 'diagramData') more.push(`[diagram] ${paragraphs(read(to)).replace(/\n/g, ' / ')}`);
        else if (kind === 'image') await take(to, `${name}, slide ${i + 1}`);
      }
      parts.push({ where: `slide ${i + 1}`, n: i + 1, text: [paragraphs(read(path)), ...more].filter(Boolean).join('\n') });
    }
    return { name, kind: 'slides', parts, pictures };
  }
  if (zip.names.includes('word/document.xml')) {
    const parts = cut(paragraphs(read('word/document.xml')));
    for (const { kind, to } of links(zip, 'word/document.xml').values()) if (kind === 'image') await take(to, name);
    return { name, kind: 'document', parts, pictures };
  }
  if (zip.names.includes('xl/workbook.xml')) {
    const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plain([...m[1]!.matchAll(/<t(?:\s[^>]*)?>([^<]*)</g)].map((t) => t[1]).join('')));
    const book = links(zip, 'xl/workbook.xml');
    const parts = [...read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map(([tag], i): Part => {
      const rows = [...read(book.get(/r:id="([^"]+)"/.exec(tag)?.[1] ?? '')?.to ?? '').matchAll(/<row\b[\s\S]*?<\/row>/g)].slice(0, 400).map(([row]) => [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => { const v = /<v>([^<]*)<\/v>/.exec(c[2] ?? '')?.[1] ?? /<t[^>]*>([^<]*)</.exec(c[2] ?? '')?.[1] ?? ''; return /t="s"/.test(c[1]!) ? shared[+v] ?? '' : plain(v); }).join(' | '));
      return { where: `sheet ${plain(/name="([^"]*)"/.exec(tag)?.[1] ?? String(i + 1))}`, n: i + 1, text: rows.filter((r) => r.replace(/[ |]/g, '')).join('\n') };
    });
    return { name, kind: 'sheet', parts, pictures };
  }
  const chapters = zip.names.filter((n) => /\.x?html?$/i.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (zip.names.includes('META-INF/container.xml') && chapters.length) return { name, kind: 'book', parts: cut(chapters.map((c) => readHtml(read(c)).text).filter(Boolean).join('\n\n')), pictures };
  throw new CannotRead(`${name} is a zip or an unknown kind of file. Send the files inside it one by one.`);
}

/* ---- text and web pages ---- */

/** Stretches of about a page, cut where a paragraph ends. */
function cut(text: string): Part[] {
  const parts: string[] = [];
  let now = '';
  for (const p of text.replace(/\r\n?/g, '\n').split(/\n{2,}|\n(?=.{60})/)) {
    if (now && now.length + p.length > 1800) { parts.push(now); now = ''; }
    for (let rest = p; rest; rest = rest.slice(1800)) { if (rest.length > 1800) parts.push(rest.slice(0, 1800)); else now += (now ? '\n' : '') + rest; }
  }
  if (now.trim()) parts.push(now);
  return parts.map((t, i) => ({ where: `part ${i + 1}`, n: i + 1, text: t.trim() }));
}
function decode(data: Buffer, type: string): string | undefined {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  if (data.subarray(0, 4000).includes(0)) return undefined;
  const said = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(data.toString('latin1', 0, 2000))?.[1];
  try { return new TextDecoder(said ?? 'utf-8', { fatal: !said }).decode(data); } catch { return new TextDecoder('windows-1252').decode(data); }
}
function readHtml(html: string): { title: string; text: string } {
  const title = plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template|svg|nav|footer|form|aside|button|select)\b[\s\S]*?<\/\1>/gi, ' ')
    // The same page in other languages is not what it says.
    .replace(/<li\b[^>]*>\s*<a\b[^>]*\bhreflang=[^>]*>[\s\S]*?<\/li>/gi, ' ');
  const words = (s: string) => plain(s
    .replace(/<img\b[^>]*\balt="([^"]{4,})"[^>]*>/gi, ' [picture: $1] ')
    .replace(/<\/(td|th)>/gi, ' | ').replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<h[1-6]\b[^>]*>/gi, '\n\n## ').replace(/<(br|\/?p|\/?div|\/?tr|\/h[1-6]|\/?section|\/?article|\/?ul|\/?ol|\/?table)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // The article itself where the page marks one, unless that holds only a scrap of it.
  const whole = words(body), main = [...body.matchAll(/<(article|main)\b[\s\S]*?<\/\1>/gi)].map((m) => words(m[0])).sort((a, b) => b.length - a.length)[0] ?? '';
  return { title, text: main.length > whole.length * 0.25 ? main : whole };
}

/* ---- links ---- */

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');
const isPrivate = (ip: string): boolean => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]; return v4 ? isPrivate(v4) : PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4'); };

/**
 * A link a student pastes is fetched by your server, so it may not reach
 * inside your network. The address is judged at the moment of connecting,
 * and again after every redirect.
 */
async function fetchLink(link: string, options: ReadOptions, hops = 0): Promise<{ name: string; type: string; data: Buffer }> {
  let url: URL;
  try { url = new URL(/^\w+:\/\//.test(link) ? link : `https://${link}`); } catch { throw new CannotRead(`${link} is not a link.`); }
  if (!/^https?:$/.test(url.protocol)) throw new CannotRead(`${link} is not a web link.`);
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)$/.test(url.hostname)) throw new CannotRead('A video cannot be watched. Paste its transcript, or say what it is about.');
  const host = url.hostname.replace(/^\[|\]$/g, ''), closed = new CannotRead(`${url.hostname} is a private address, so its page cannot be opened.`);
  if (!options.privateLinks && isIP(host) && isPrivate(host)) throw closed;
  const answer = await new Promise<{ status: number; headers: http.IncomingHttpHeaders; data: Buffer }>((done, fail) => {
    const guarded: any = (name: string, how: any, tell: any) => lookup(name, { ...how, all: true as const }, (err, all: Array<{ address: string; family: number }>) => {
      if (err) return tell(err);
      const open = options.privateLinks ? all : all.filter((a) => !isPrivate(a.address));
      if (!open.length) return tell(closed);
      return how.all ? tell(null, open) : tell(null, open[0]!.address, open[0]!.family);
    });
    const ask = (url.protocol === 'https:' ? https : http).get(url, { lookup: guarded, timeout: 15000, signal: options.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; sketchpad/1.0)', accept: 'text/html,application/pdf,image/*,*/*;q=0.5', 'accept-encoding': 'gzip, deflate, br' } }, (res) => {
      const bits: Buffer[] = []; let size = 0;
      res.on('data', (b: Buffer) => { size += b.length; if (size > MOST) { ask.destroy(new CannotRead(`${url.hostname} sent more than 40 MB.`)); return; } bits.push(b); });
      res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, data: Buffer.concat(bits) }));
      res.on('error', fail);
    });
    ask.on('timeout', () => ask.destroy(new CannotRead(`${url.hostname} took too long to answer.`)));
    ask.on('error', (err) => fail(err instanceof CannotRead || options.signal?.aborted ? err : new CannotRead(`${url.hostname} could not be reached. Check the link.`)));
  });
  if (answer.status >= 300 && answer.status < 400 && answer.headers.location) {
    if (hops >= 5) throw new CannotRead(`${url.hostname} keeps sending the link elsewhere.`);
    return fetchLink(new URL(answer.headers.location, url).href, options, hops + 1);
  }
  if (answer.status === 401 || answer.status === 403) throw new CannotRead(`${url.hostname} does not let its page be read (it may need signing in). Copy the text and paste it, or send a screenshot.`);
  if (answer.status !== 200) throw new CannotRead(`${url.hostname} answered with error ${answer.status}. Check the link.`);
  const packed = answer.headers['content-encoding'], cap = { maxOutputLength: MOST };
  const data = packed === 'gzip' ? gunzipSync(answer.data, cap) : packed === 'br' ? brotliDecompressSync(answer.data, cap) : packed === 'deflate' ? inflateSync(answer.data, cap) : answer.data;
  return { name: decodeURIComponent(url.pathname.split('/').pop() || url.hostname), type: answer.headers['content-type'] ?? '', data };
}

/* ---- what the model is given ---- */

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? [];

/**
 * As much of the material as there is room for, and the pages worth seeing.
 * All of it when it fits. Otherwise the pages asked for by number, those that
 * speak of what was asked, and a spread of the rest, in their own order.
 */
export async function choose(materials: Material[], question: string, { room = 60000, pictures = 6 } = {}): Promise<{ text: string; pictures: Picture[]; left: string[] }> {
  const asked = new Set(words(question)), named = new Set([...question.matchAll(/(?:pages?|slides?|pg\.?|p\.|sheet|पृष्ठ|पेज|स्लाइड|página|seite)\s*(?:no\.?\s*|number\s*|#)?(\d{1,4})(?:\s*(?:-|–|to|and|&|,)\s*(\d{1,4}))?/gi)].flatMap((m) => { const a = +m[1]!, b = m[2] ? +m[2] : a; return b > a && b - a < 12 ? [...Array(b - a + 1)].map((_, i) => a + i) : [a, b]; }));
  const all = materials.flatMap((m) => m.parts.map((p) => ({ m, p, bag: words(p.text), score: 0 }))), seenIn = new Map<string, number>();
  for (const a of all) for (const w of new Set(a.bag)) if (asked.has(w)) seenIn.set(w, (seenIn.get(w) ?? 0) + 1);
  for (const a of all) {
    const count = new Map<string, number>(); for (const w of a.bag) if (asked.has(w)) count.set(w, (count.get(w) ?? 0) + 1);
    for (const [w, c] of count) a.score += Math.log(1 + all.length / seenIn.get(w)!) * (c / (c + 1.2));
    if (named.has(a.p.n) && /page|slide|sheet/.test(a.p.where)) a.score += 1000;
  }
  const size = (a: (typeof all)[number]) => a.p.text.length + 40, kept = new Set<(typeof all)[number]>();
  let used = 0;
  const keep = (a: (typeof all)[number] | undefined, limit: number) => { if (a && !kept.has(a) && used + size(a) <= limit) { kept.add(a); used += size(a); } };
  if (all.reduce((sum, a) => sum + size(a), 0) <= room) all.forEach((a) => kept.add(a));
  else {
    const best = all.filter((a) => a.score > 0).sort((a, b) => b.score - a.score);
    // The one that matters most is there even when it alone fills the room.
    if (best[0] && size(best[0]) > room) best[0].p = { ...best[0].p, text: best[0].p.text.slice(0, Math.max(200, room - 40)) };
    for (const a of best) keep(a, a === best[0] || a.score >= 1000 ? room : room * 0.75);
    for (const m of materials) keep(all.find((a) => a.m === m), room);
    for (let step = Math.max(1, Math.floor(all.length / 24)); step >= 1; step = step > 1 ? Math.floor(step / 2) : 0) for (let i = 0; i < all.length; i += step) keep(all[i], room);
  }
  const text = materials.map((m) => { const mine = all.filter((a) => a.m === m && kept.has(a) && a.p.text); return mine.length ? `### ${m.name} (${m.kind})\n${mine.map((a) => `[${a.p.where}]\n${a.p.text}`).join('\n\n')}` : m.pictures.length || m.photograph ? `### ${m.name} (${m.kind}): shown as pictures` : ''; }).filter(Boolean).join('\n\n');
  const left = materials.flatMap((m) => { const mine = all.filter((a) => a.m === m), has = mine.filter((a) => kept.has(a)).length; return mine.length > has ? [`${m.name}: read ${has} of ${mine.length} ${/page|slide|sheet/.exec(mine[0]!.p.where)?.[0] ?? 'part'}s, the ones closest to the question`] : []; });

  const seen: Picture[] = materials.filter((m) => m.kind === 'picture').flatMap((m) => m.pictures);
  for (const m of materials) if (m.photograph) {
    // A page asked for by number, a scan with no words of its own, a short paper whole, else the pages closest to the question.
    const mine = all.filter((a) => a.m === m), byNumber = mine.filter((a) => a.score >= 1000), scans = mine.filter((a) => a.p.text.length < 40), near = mine.filter((a) => a.score > 0).sort((a, b) => b.score - a.score).slice(0, 2);
    const want = [...new Set([...byNumber, ...(mine.length <= 3 ? mine : []), ...scans, ...near].map((a) => a.p.n))].slice(0, Math.max(0, pictures - seen.length)).sort((a, b) => a - b);
    seen.push(...await m.photograph(want));
    if (scans.length > want.length) left.push(`${m.name}: ${scans.length} pages are scans; only pages ${want.join(', ')} were looked at. Ask about a page by its number to have it read.`);
  }
  const inside = materials.filter((m) => m.kind !== 'picture').flatMap((m) => m.pictures.map((p) => ({ p, score: all.find((a) => a.m === m && p.where.endsWith(`, ${a.p.where}`))?.score ?? 0 }))).sort((a, b) => b.score - a.score).map((x) => x.p);
  return { text, pictures: [...seen, ...inside].slice(0, pictures), left };
}
