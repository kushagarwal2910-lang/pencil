#!/usr/bin/env node
/**
 * Universal High-Fidelity Long-Form Ingestion (zero API keys, uncapped length).
 *
 * Handles:
 *   - YouTube 1-3+ hour videos (youtubei.js InnerTube -> watch-page captions XML -> Python youtube-transcript-api)
 *   - PDFs (100+ pages), PPTX (90+ slides), DOCX, XLSX, EPUB, HTML, Markdown, TXT, local folders
 *   - Host-LLM-authored multimodal briefs via --notes <brief.md>
 *   - Optional Python markitdown fallback for complex Office/HTML documents
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

export const YOUTUBE_RE = /(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;
export const isYoutubeUrl = (s) => YOUTUBE_RE.test(String(s || ''));
export const extractYoutubeId = (s) => YOUTUBE_RE.exec(String(s || ''))?.[1] ?? '';

export function formatTimestamp(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (x) => String(x).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function runPythonHelper(mode, arg, timeoutMs = 45000) {
  const helper = resolve(import.meta.dirname, 'ingest_helper.py');
  return new Promise((done) => {
    let settled = false;
    const finish = (val) => { if (!settled) { settled = true; done(val); } };
    const child = spawn('python', [helper, mode, arg], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } finish(null); }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', (b) => { stdout += String(b); });
    child.on('error', () => { clearTimeout(timer); finish(null); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout.trim());
        finish(parsed?.ok ? parsed : null);
      } catch {
        finish(null);
      }
    });
  });
}

const decodeXmlEntities = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/\s+/g, ' ').trim();

async function fetchYoutubeViaInnerTube(videoId) {
  const { Innertube } = await import('youtubei.js');
  const yt = await Innertube.create({ retrieve_player: false });
  const info = await yt.getInfo(videoId);
  const title = info?.basic_info?.title || `YouTube ${videoId}`;
  const durationSec = Number(info?.basic_info?.duration || 0);
  const chapters = (info?.player_overlays?.decorated_player_bar?.player_bar?.markers_map || [])
    .flatMap((m) => m?.value?.chapters || [])
    .map((c) => ({ title: String(c?.title?.toString?.() || c?.title || '').trim(), startMs: Number(c?.time_range_start_millis || 0) }))
    .filter((c) => c.title);

  const tr = await info.getTranscript();
  const rawSegs = tr?.transcript?.content?.body?.initial_segments || [];
  const segments = rawSegs
    .filter((s) => s?.snippet?.text)
    .map((s) => ({
      startMs: Number(s.start_ms || 0),
      durationMs: Math.max(0, Number(s.end_ms || s.start_ms || 0) - Number(s.start_ms || 0)),
      text: String(s.snippet.text).replace(/\s+/g, ' ').trim(),
    }))
    .filter((s) => s.text);
  if (!segments.length) throw new Error('InnerTube returned no transcript segments');
  return { videoId, title, durationSec, chapters, segments, source: 'youtubei.js' };
}

async function fetchYoutubeViaWatchPage(videoId) {
  const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; Pencil/2.0)', 'accept-language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  const html = await res.text();
  const title = decodeXmlEntities(/<title>([^<]+)<\/title>/i.exec(html)?.[1]?.replace(/\s*-\s*YouTube$/i, '') || `YouTube ${videoId}`);
  const marker = 'ytInitialPlayerResponse = ';
  const at = html.indexOf(marker);
  if (at < 0) throw new Error('No player response found');
  const end = html.indexOf(';</script>', at);
  const jsonText = html.slice(at + marker.length, end > at ? end : undefined);
  const pr = JSON.parse(jsonText.slice(0, jsonText.lastIndexOf('}') + 1));
  const tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  if (!tracks.length) throw new Error('No caption tracks available for this video');
  const chosen = tracks.find((t) => /^en/i.test(t.languageCode || '')) || tracks[0];
  const xmlRes = await fetch(chosen.baseUrl, { signal: AbortSignal.timeout(15000) });
  const xml = await xmlRes.text();
  const segments = [...xml.matchAll(/<text\b[^>]*start="([^"]+)"(?:\s+dur="([^"]+)")?[^>]*>([\s\S]*?)<\/text>/gi)]
    .map((m) => ({
      startMs: Math.round(parseFloat(m[1]) * 1000),
      durationMs: Math.round(parseFloat(m[2] || '0') * 1000),
      text: decodeXmlEntities(m[3]),
    }))
    .filter((s) => s.text);
  if (!segments.length) throw new Error('Empty caption XML');
  const durationSec = Number(pr?.videoDetails?.lengthSeconds || 0);
  return { videoId, title, durationSec, chapters: [], segments, source: 'watch-page-xml' };
}

/** Ingest any YouTube video transcript with timestamps (zero API key, zero headless browser). */
export async function ingestYoutube(urlOrId) {
  const videoId = extractYoutubeId(urlOrId);
  if (!videoId) throw new Error(`Not a valid YouTube URL or video ID: ${urlOrId}`);
  const errs = [];
  try { return await fetchYoutubeViaInnerTube(videoId); } catch (e) { errs.push(`youtubei.js: ${e.message}`); }
  try { return await fetchYoutubeViaWatchPage(videoId); } catch (e) { errs.push(`watch-page: ${e.message}`); }
  const py = await runPythonHelper('youtube', videoId);
  if (py?.segments?.length) {
    return { videoId, title: `YouTube ${videoId}`, durationSec: 0, chapters: [], segments: py.segments, source: 'python-youtube-transcript-api' };
  }
  throw new Error(`Could not fetch YouTube transcript (${errs.join('; ')}). Tip: if your host LLM can watch videos natively, analyze it directly and pass --notes brief.md.`);
}

/**
 * Ingest any mix of sources (YouTube URLs, PDFs, PPTX, DOCX, XLSX, HTML, MD, TXT, folders)
 * without truncating at 60k chars, saving any extracted diagrams/images to `assetsDir`.
 */
export async function ingestSources(inputs, { assetsDir, page } = {}) {
  const items = [];
  const expanded = [];
  for (const raw of inputs) {
    if (/^https?:\/\//i.test(raw)) { expanded.push(raw); continue; }
    const abs = resolve(raw);
    if (!existsSync(abs)) continue;
    if (statSync(abs).isDirectory()) {
      for (const entry of readdirSync(abs)) {
        const child = join(abs, entry);
        if (statSync(child).isFile() && /\.(pdf|pptx|docx|xlsx|epub|html?|md|txt|csv|png|jpe?g|webp)$/i.test(entry)) {
          expanded.push(child);
        }
      }
    } else {
      expanded.push(abs);
    }
  }

  for (const input of expanded) {
    if (isYoutubeUrl(input)) {
      const yt = await ingestYoutube(input);
      items.push({
        name: yt.title,
        kind: 'youtube',
        url: input,
        durationSec: yt.durationSec,
        chapters: yt.chapters,
        segments: yt.segments,
        parts: yt.segments.map((s, i) => ({
          n: i + 1,
          where: formatTimestamp(s.startMs),
          startMs: s.startMs,
          text: s.text,
        })),
        assets: [],
      });
      continue;
    }

    const isUrl = /^https?:\/\//i.test(input);
    const ext = isUrl ? '' : extname(input).toLowerCase();

    // Fast path for plain text / markdown / notes files (no Chromium needed).
    if (!isUrl && /\.(md|txt|csv|json|xml|rst)$/i.test(ext)) {
      const text = readFileSync(input, 'utf8');
      items.push({
        name: basename(input),
        kind: 'text',
        path: input,
        parts: splitTextSections(text),
        assets: [],
      });
      continue;
    }

    // Use existing readSource() from src/sources.ts for PDF/PPTX/DOCX/XLSX/EPUB/HTML/Web/Images.
    try {
      const { readSource } = await import('../src/sources.ts');
      const src = isUrl ? { url: input } : { name: basename(input), data: readFileSync(input) };
      const noopPage = async () => { throw new Error('no browser'); };
      const mat = await readSource(src, { page: page ?? noopPage });
      const savedAssets = [];
      if (assetsDir && mat.pictures?.length) {
        mkdirSync(assetsDir, { recursive: true });
        mat.pictures.forEach((pic, idx) => {
          const file = join(assetsDir, `${basename(input).replace(/[^\w.-]/g, '_')}-${idx + 1}.jpg`);
          writeFileSync(file, pic.data);
          savedAssets.push({ path: file, where: pic.where });
        });
      }
      items.push({
        name: mat.name,
        kind: mat.kind,
        path: isUrl ? undefined : input,
        url: isUrl ? input : undefined,
        parts: mat.parts,
        assets: savedAssets,
      });
    } catch (err) {
      // Optional Python markitdown fallback for office/PDF/HTML files.
      if (!isUrl) {
        const md = await runPythonHelper('markitdown', input);
        if (md?.text?.trim()) {
          items.push({
            name: md.title || basename(input),
            kind: 'document',
            path: input,
            parts: splitTextSections(md.text),
            assets: [],
          });
          continue;
        }
      }
      items.push({
        name: isUrl ? input : basename(input),
        kind: 'error',
        error: err instanceof Error ? err.message : String(err),
        parts: [],
        assets: [],
      });
    }
  }
  return items;
}

function splitTextSections(text) {
  const clean = String(text || '').replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  const parts = [];
  let heading = 'section 1';
  let buf = [];
  let n = 0;
  const flush = () => {
    const body = buf.join('\n').trim();
    if (!body) return;
    n++;
    parts.push({ n, where: heading, text: body });
    buf = [];
  };
  for (const line of lines) {
    const hm = /^#{1,3}\s+(.+)/.exec(line);
    if (hm) {
      if (buf.join('\n').trim().length > 0) flush();
      heading = hm[1].trim();
    } else if (buf.join('\n').length > 4000 && !line.trim()) {
      flush();
      heading = `section ${n + 1}`;
    }
    buf.push(line);
  }
  flush();
  return parts;
}
