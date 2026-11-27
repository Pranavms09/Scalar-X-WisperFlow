# Documentation readiness checklist

Run `bash scripts/check-docs.sh` first; it must print no `OVER`.

## Every change
- [ ] `progress.md` reflects what is verified, not hoped.
- [ ] Durable decisions moved to `MEMORY.md` or `architecture.md`.
- [ ] Changed API, schema or env documented in `TRD.md` / `DB-SCHEMA.md`.
- [ ] Security-relevant change reflected in `SECURITY.md`.
- [ ] No contradictions between docs and code (code wins; fix the doc).

## Before submission
- [ ] README explains `docker compose up`, optional Firebase config, demo mode, privacy note on browser speech.
- [ ] `.env.example` lists every variable with placeholders only.
- [ ] No real key in docs, screenshots, video or deck.
- [ ] PRD story status column matches the app.
- [ ] TRD definition-of-done boxes ticked only when verified.
- [ ] Deck covers problem/solution, users, dependencies, launch plan.

## Current status (27 Nov 2026)
All docs within caps. Not yet verified: real Firebase sign-in, Cloudflare deploy, real microphone.
