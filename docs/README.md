# Otter docs index

| File | Answers |
|---|---|
| `PRD.md` | What and why: users, stories, requirements, scope, metrics, launch |
| `TRD.md` | How: stack, layout, env, API, WebSocket, parser, tests |
| `UI-UX.md` | Screens, states, tokens, microcopy, accessibility |
| `DB-SCHEMA.md` | D1 tables, state machines, seed, queries, migrations |
| `SECURITY.md` | Secrets, Firebase auth, threats, headers, privacy |
| `DESIGN.md` | Decisions, consistency, error handling, demo and deck plan |
| `DOCUMENTATION-CHECKLIST.md` | Readiness checklist |
| `../architecture.md` | Components, boundaries, request flows |
| `../progress.md` | Current status and next steps |
| `../MEMORY.md` | Durable decisions and pitfalls |

Reading order for a new person: PRD, then architecture, then TRD. The rest is reference.

Sources of truth over prose: `migrations/0001_init.sql` (schema), `src/seed.js` (menu), `src/parser/lexicon.js` (words), `tests/parser.test.js` (fixtures).

Word caps are enforced by `../scripts/check-docs.sh`.
