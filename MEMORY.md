# Otter · Memory index

## Purpose and state
- Voice-first restaurant ordering (waiter speaks, kitchen + billing update live). Hackathon Round 2, theme Livelihoods and small business.
- State: working skeleton (P0 flow) built and verified 27 Nov 2026. Status: `progress.md`.

## Key decisions
- Name is **Otter** (old docs said "OrderBol").
- All on Cloudflare: Worker (Hono) + static assets, D1, Durable Object `OrderHub` for WebSockets.
- Auth: Firebase project `otter-7bb08`, Google + email/password (email must be verified), verified in Worker with `jose`; `ALLOWED_EMAILS` allowlist; no config = open demo mode (hackathon "no keys" rule).
- Docker Compose runs `wrangler dev` on port 3000 (hackathon rule kept).
- Screens reload a snapshot on reconnect instead of event replay.
- Rule parser first; Claude agent and Wispr Flow are optional, not built.
- Waiter app lives at `/w/` (`public/w/`, PWA); the role chooser links there. Old `waiter.html` kept, unlinked.

## Constraints
- Hackathon rules: `CLAUDE.md`. Submit by 30 Nov 2026, 11:59 pm IST.
- Workers free plan: no shared memory, ~10 ms CPU.
- Doc word caps: `scripts/check-docs.sh`.

## Pitfalls
- Docker Desktop context may be down here; `docker --context default` works.
- Port 8787 may be busy locally; use `--port 8799`.
- `el()` flattens one array level; pass arrays inside `el()`, not straight to `replaceChildren`.
- `.order-panel` grid needs `minmax(0,1fr)` or long `<select>` options overflow on phones.
- Placeholders (`your-…`) count as unset; Firebase web config is public by design.
- curl in Git Bash mangles Devanagari request bodies; test Hindi parsing with Node `fetch`.
- Windows: killing a background `wrangler dev` can leave `node`/`workerd.exe` running (holds 8787, eats memory; next run moves to 8789). Stop all processes whose command line has this repo path.

## Docs
- Product `docs/PRD.md`, build `docs/TRD.md`, screens `docs/UI-UX.md`, data `docs/DB-SCHEMA.md`, security `docs/SECURITY.md`, rationale `docs/DESIGN.md`, components `architecture.md`, index `docs/README.md`.
