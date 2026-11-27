# Otter · Project instructions

Otter (formerly "OrderBol", now renamed everywhere): voice-first order taking for small Indian restaurants. Waiter speaks, the rule parser matches the menu, waiter confirms once, kitchen and billing update live.

Start here: `MEMORY.md` (index), `progress.md` (status). Read `architecture.md` and `docs/*` only when the task needs them.

## Hackathon hard rules (Round 2, submit by Mon 30 Nov 2026, 11:59 pm IST)

1. Public GitHub repo.
2. `docker-compose.yml` at root; `docker compose up` starts the app on port `3000:3000`, and the page there is our app.
3. Starts with no secrets and no `.env`; features needing a key show "key not set" (auth off = open demo mode).
4. `.env.example` lists every variable with placeholders only.
5. About 300+ lines of our own code.
6. Demo video ≤ 3 min on YouTube (public or unlisted); pitch deck PDF covering problem/solution, users and how many, dependencies and what if they get costly or stop, launch plan.
7. One submission per team; do not submit early by accident.

## Stack (decided)

- Cloudflare Worker (Hono) serves API + static `public/`; D1 database; Durable Object `OrderHub` for WebSockets.
- Firebase Authentication (Google); Worker verifies ID tokens with `jose`; `ALLOWED_EMAILS` allowlist.
- Plain HTML/CSS/JS frontend, no build step; minimalist-ui style (warm monochrome, 1px borders).
- Docker runs `wrangler dev` on 3000 with local D1 in a volume.

## Commands

- `npm test`: parser fixtures (must stay 12/12).
- `npm run dev`: local Worker on 8787.
- `docker compose up --build`, then `BASE=http://localhost:3000 node tests/smoke.mjs`.
- `npm run deploy`: remote D1 migrations + `wrangler deploy`.
- `bash scripts/check-docs.sh`: doc word-count caps.

## Code rules

- Small files, one statement per line, short comments for the why.
- DOM only via `el()` / `textContent`; never `innerHTML`. No inline scripts or styles (CSP).
- SQL only with `prepare().bind()`. Every write is one D1 `batch` with an `order_events` row.
- Parser stays pure (no I/O); new words go in `src/parser/lexicon.js`, new dishes/aliases in `src/seed.js`.
- Never write a real key into any file.

## Cloudflare rules

- Backend: Hono, `/api/health` returns 200. `wrangler.jsonc` has `name`, `main`, `compatibility_date`, bindings; add `nodejs_compat` only if Node APIs are used.
- Scripts: `dev` = wrangler dev, `deploy` = wrangler deploy.
- Local values in `.env` (git-ignored; wrangler reads it); production via `wrangler secret put`, never in code or config.
- Limits: ~100k requests/day, ~10 to 30 ms CPU per request, no shared in-memory state, no heavy compute.
- Database: D1 (or Neon/Supabase over HTTP drivers). Never Render free Postgres.
- Frontend env must be public; never put secrets in the frontend. API is same-origin, so no CORS. If CORS is ever added, allow exact origins only, never `*` on authenticated routes.
- Don't log in, create accounts or enter credentials for the user. Tell them to run `wrangler login` and the deploy commands themselves.
- If a feature needs heavy CPU, long-running processes or in-memory socket state, say so before building and suggest an alternative.

## Documentation protocol

Follow the global Project Memory & Documentation Protection Protocol (`~/.claude/CLAUDE.md`). Caps (words): CLAUDE.md 800, MEMORY.md 400, architecture.md 1,200, progress.md 500, PRD/TRD 1,500, UI-UX/DESIGN 1,200, DB-SCHEMA/SECURITY 1,000, docs/README.md and DOCUMENTATION-CHECKLIST.md 300. Run `scripts/check-docs.sh` after editing docs. Update `progress.md` when state changes; keep `MEMORY.md` an index.
