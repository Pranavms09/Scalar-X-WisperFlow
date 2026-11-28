# Otter · Progress

## Current objective
Working skeleton on Cloudflare stack with Firebase auth, ready for feature work and deploy.

## Done (verified 27 Nov 2026)
- Worker (Hono) + D1 schema + first-request seed + Durable Object WebSocket hub.
- Rule parser: `npm test` 12/12 fixtures pass.
- Order service: create/append, voice changes, status, pay, idempotent client ids, events.
- Frontend: role chooser, waiter (hold-to-talk, typed, demo, review, choice box), kitchen (live, Hindi/English, CHANGED, Start/Ready/Served), billing (bill, mark paid). Minimalist-ui style.
- Firebase auth wired to project `otter-7bb08` (`.env` from `firebase apps:sdkconfig`). Google and email/password providers confirmed live via Identity Toolkit. Gate verified in browser (wrong password message). `/api/*` and socket return 401 without or with a bad token.
- `docker compose up --build` on port 3000 with no `.env`: health OK, `tests/smoke.mjs` passes (all 5 socket event types).
- Headless browser: typed order → choice → Send → kitchen ticket live; 400 px layout fits.
- Docs rewritten to word caps; old `orderbol-docs/` removed.

## Done (verified 28 Nov 2026)
- Waiter app at `/w/` (`public/w/`, branch `waiter-app`): tables grid, hold-to-talk mic, typed and demo input, review card for all intents, choice box, voice haan / nahi, safe resend, live ready banner with chime and speech, offline strip, installable PWA. Role chooser's Waiter card opens it.
- Headless Chrome at 360 and 430 px: every state, no horizontal scroll; orders reach `/kitchen.html`; smoke test passes.
- Deployed (open demo mode, auth off) to https://otter.myotter.workers.dev; D1 `otter-db` (APAC) migrated; live smoke test passes.
- Android APK (TWA, `android/`) built for the live domain, signed with the key in `~/.otter/`; Google Digital Asset Links check: linked.

## Not verified
- A successful sign-in end to end (needs a human: Google popup, or a real inbox for email verification).
- Real microphone speech (headless test used typed input).
- Waiter app and APK on a real phone, audible alerts.

## Blockers
None. Live site runs open demo mode: anyone with the link can place orders.

## Next actions
1. Sign in once locally (Google or email) and place an order; set `ALLOWED_EMAILS` before any public deploy.
2. To require sign-in on the live site: `wrangler secret put` the Firebase values and `ALLOWED_EMAILS`, add `otter.myotter.workers.dev` to Firebase authorized domains, `npm run deploy`.
3. P1: offline queue, settings screen, spoken read-back toggle.
4. Optional Claude agent behind a Worker secret.
5. Fresh-clone Docker test, demo video, pitch deck.
