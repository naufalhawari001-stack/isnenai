# Cloudflare migration
This branch preserves the original Next.js source and Vercel routes but builds static frontend assets independently using `npm ci && npm run build:cloudflare`. The build copies the original app into a disposable `.cloudflare-build` directory and excludes only the dynamic Next.js API route, which is implemented in `cloudflare/worker.mjs`.
- Static asset root: `.cloudflare-build/out`
- Worker module: `cloudflare/worker.mjs` (ES module), compatibility date 2026-12-31.
- Asset binding: `ASSETS`, run_worker_first ['/api/*'], HTML handling auto-trailing-slash, not_found_handling 404-page.
- Worker secret: `GEMINI_API_KEY` (existing Google API key). Never insert this secret into frontend assets, repository, or build logs. Transfer via secure Cloudflare secret entry.
- Unit tests: `node --test cloudflare/worker.test.mjs`. They stub upstream calls; tests never request actual Gemini/image generation.
- Deployment route: `https://isnenai.naufalhawari001.workers.dev`. Original Vercel alias cannot be moved to Cloudflare because Vercel controls its DNS. Do not shut down original until verified.
- No storage/auth backend exists in source. Gemini and Pollinations remain the original external dependencies. No new provider is added. Google quota, billing and image provider availability are unchanged; this migration does not guarantee them.
- Cloudflare Direct Upload guide: https://developers.cloudflare.com/workers/static-assets/direct-upload/
