# Pencil Optional Edge-TTS Cloudflare Worker (Tier C Voice)

Deploy in 30 seconds on Cloudflare Workers' free tier (100,000 requests/day, zero API key):

```bash
cd workers/tts-proxy
npx wrangler deploy
```

Then enable it on `docs/play/index.html` by appending `?ttsProxy=https://<your-worker>.workers.dev` once (saved automatically) or setting `localStorage.setItem('pencil-tts-proxy', 'https://<your-worker>.workers.dev')`.
