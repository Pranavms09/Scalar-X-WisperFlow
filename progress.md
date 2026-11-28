# Otter · Progress

## Current objective
Working skeleton on Cloudflare stack with Firebase auth, ready for feature work and deploy.

## Done (verified 27 Nov 2026)
- Worker, D1, seed, WebSocket hub; rule parser 12/12; order service (create/append, changes, status, pay, idempotent); waiter, kitchen, billing screens.
- Firebase auth (`otter-7bb08`), Google + email/password live; `/api/*` and socket 401 without or with a bad token.
- `docker compose up --build` on port 3000 with no `.env`: health OK, `tests/smoke.mjs` passes (all 5 socket event types).
- Headless: typed order → choice → Send → kitchen ticket live; landing page at `/` clean at 1440/390 px.
- 28 Nov: deployed to https://otter.pranavms4848.workers.dev (Worker + static + Durable Object). Remote D1 `otter-db` (APAC), migration 0001 applied. Firebase secrets set; `/api/health` 200, `/api/menu` 401 without token. `ALLOWED_EMAILS` deliberately unset: prototype, any signed-in user (judges) gets in.
- 28 Nov: Stitch restyle, Sardarji Da Dhaba demo orders, role picker (saved per user/device); verified headless.
- 28 Nov: Gemini order check (`src/review.js`, `POST /api/review`, waiter records a clip with MediaRecorder alongside speech recognition). `npm test` 17/17 (5 new, Gemini mocked). Local: no key → `review:false` and "Gemini check: key not set"; 400 KB clip accepted on review, 413 on parse; smoke passes. Headless with mocked mismatch: Send disabled, "Use Gemini's items" applies and re-enables.
- 28 Nov: real Gemini calls pass locally (~1.5 s, `gemini-flash-lite-latest`; full Flash took 12 to 146 s): text match, wrong dish/qty caught, off-menu "pizza" flagged, WebM clip heard and corrected (4 roti + 2 jeera rice). With audio, transcript is withheld (Lite copied it). `GEMINI_API_KEY` secret set; deployed (version e202766c, migration 0002 applied remote); live `review: true`, `/api/review` 401 without token.

- 28 Nov: merged teammate waiter app `/w/`; fixed its socket to send the token as subprotocol (merge broke `?token=`). Flutter waiter app in `mobile/` (`flutter test` 7/7, arm64 APK builds); deployed 28 Nov (version 6bf2b0c3): `/w/` 200, assetlinks live.

## Not verified
- Flutter APK on a real phone (sign-in, mic, live socket).
- A successful sign-in end to end (needs a human: Google popup, or a real inbox for email verification).
- Sign-in on the live URL (needs `otter.pranavms4848.workers.dev` in Firebase authorized domains).
- Real microphone speech (headless test used typed input).
- Android Chrome running MediaRecorder and speech recognition at once.

## Blockers
None in code. Firebase authorized domain must be added by hand in the console.

## Next actions
0. `npx wrangler secret put WAITER_EMAILS`: until set, live voice orders and Gemini checks return 503.
1. Add `otter.pranavms4848.workers.dev` to Firebase authorized domains, then sign in on the live URL and place an order.
2. Enable Firebase Anonymous provider so the live "Try the demo, no sign-up" button works (deployed; currently shows "Demo login is not enabled yet").
3. After judging, set `ALLOWED_EMAILS` (`wrangler secret put ALLOWED_EMAILS`) to close open sign-up.
3. P1: offline queue, settings screen, spoken read-back toggle.
4. Optional Claude agent behind a Worker secret.
5. Fresh-clone Docker test, demo video, pitch deck.
