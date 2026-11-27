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
- 28 Nov: landing page at `/` built from the Stitch designs (role chooser moved to `/app.html`). Fonts and photos self-hosted. Headless check at 1440 px and 390 px: no console errors, no horizontal overflow, links work. Smoke test passes with auth off.

- 28 Nov: deployed to https://otter.pranavms4848.workers.dev (Worker + static + Durable Object). Remote D1 `otter-db` (APAC), migration 0001 applied. Firebase secrets set; `/api/health` 200, `/api/menu` 401 without token. `ALLOWED_EMAILS` deliberately unset: prototype, any signed-in user (judges) gets in.

## Not verified
- A successful sign-in end to end (needs a human: Google popup, or a real inbox for email verification).
- Sign-in on the live URL (needs `otter.pranavms4848.workers.dev` in Firebase authorized domains).
- Real microphone speech (headless test used typed input).

## Blockers
None in code. Firebase authorized domain must be added by hand in the console.

## Next actions
1. Add `otter.pranavms4848.workers.dev` to Firebase authorized domains, then sign in on the live URL and place an order.
2. After judging, set `ALLOWED_EMAILS` (`wrangler secret put ALLOWED_EMAILS`) to close open sign-up.
3. P1: offline queue, settings screen, spoken read-back toggle.
4. Optional Claude agent behind a Worker secret.
5. Fresh-clone Docker test, demo video, pitch deck.
