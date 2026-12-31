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

## Provider continuity (31 December 2026)
- Google explicitly routes retired Gemini 2.5 Flash to Gemini 3.5 Flash-Lite: https://aistudio.google.com/docs/deprecations#gemini-2.5-flash-models. The Worker now selects that model directly. The migration guide (https://aistudio.google.com/docs/whats-new-gemini-3.6#migrate-to-gemini-3-5-flash-lite) requires no custom sampling or prefilled model turns; the existing single user payload already meets that requirement, and the Worker displays only non-thought text. Model access, free tier eligibility and remaining Google quota still need account verification before enabling the secret. All model behavior tests are mocked.
- Pollinations documents the no-key, no-payment Free API Classic URL at https://gen.pollinations.ai/docs/tag/account (Image URL quickstart). The API returns its documented /prompt/ URL rather than undocumented /p/. Classic is limited to one image per 45 seconds per IP and a 768x768 bounding area. The client tries to load the 512x512 image from Classic directly; the API does not claim generation completed. Paid/keyed gen.pollinations.ai endpoint is not used, and migration tests do not request image generation.
- Frontend build output stays unchanged in this compatibility update; only Worker code and tests/docs are modified.
