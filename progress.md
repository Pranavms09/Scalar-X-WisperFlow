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

## Not verified
- A successful sign-in end to end (needs a human: Google popup, or a real inbox for email verification).
- Cloudflare deploy (needs `wrangler login`).
- Real microphone speech (headless test used typed input).
- Waiter app on a real phone, audible alerts, HTTPS install.

## Blockers
None in code. Cloudflare deploy needs the team's account (`wrangler login`).

## Next actions
1. Sign in once locally (Google or email) and place an order; set `ALLOWED_EMAILS` before any public deploy.
2. `npx wrangler login`, `npx wrangler d1 create otter-db`, put id in `wrangler.jsonc`, `wrangler secret put` the 4 values, `npm run deploy`, add the `workers.dev` domain to Firebase authorized domains.
3. P1: offline queue, settings screen, spoken read-back toggle.
4. Optional Claude agent behind a Worker secret.
5. Fresh-clone Docker test, demo video, pitch deck.
