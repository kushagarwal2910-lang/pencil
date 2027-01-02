# Pencil Edge-TTS Cloudflare Worker (Tier C Instant Neural Voice)

Live default proxy wired into `player/export-audio.js` (`DEFAULT_TTS_PROXY`):
- `https://pencil-tts-proxy.kush-pencil.workers.dev` (Sec-MS-GEC v2 + Cloudflare Edge Cache, 100+ studio neural voices, `< 150ms` cached).

To self-host your own zero-cost copy on Cloudflare Workers' free tier (100,000 requests/day, zero API key):

```bash
npx wrangler deploy --config workers/tts-proxy/wrangler.toml
```

Override on `docs/play/index.html` via `?ttsProxy=https://<your-worker>.workers.dev` (or `?ttsProxy=off` to disable and force offline Piper WASM / device voice).
