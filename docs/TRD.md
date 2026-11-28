# Otter · Technical Requirements

Read `PRD.md` first. Component map: `../architecture.md`.

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| Runtime / hosting | Cloudflare Workers (free plan) | No cold starts, HTTPS, one deploy for API and frontend |
| HTTP framework | Hono 4 | Small, Workers-native |
| Database | Cloudflare D1 (SQLite) | Real SQL, free tier, local copy in `wrangler dev` |
| Realtime | Durable Object `OrderHub` with WebSocket Hibernation | Workers have no shared memory; one object fans out events |
| Auth | Firebase Authentication (Google, verified email/password) + `jose` token verification | Free, no password storage on our side |
| Frontend | Plain HTML, CSS, ES modules in `public/`, served as Worker static assets | No build step, same origin as API (no CORS) |
| Speech to text | Browser Web Speech API | Needs no key |
| Local run | Docker Compose running `wrangler dev` on port 3000 | Hackathon rule; no Cloudflare account needed |
| Tests | `node --test` | No test framework |

Dependencies: `hono`, `jose`; dev: `wrangler`. Add more only with a reason.

## 2. Layout

```
wrangler.jsonc        Worker name, assets, D1 + Durable Object bindings, DO migration
migrations/0001_init.sql
src/index.js          Hono routes, auth middleware, first-request seed, broadcast
src/auth.js           Firebase config + ID-token verification, email allowlist
src/hub.js            OrderHub Durable Object
src/orders.js         Order service on D1 (validation, idempotency, events)
src/seed.js           Sardarji Da Dhaba: 12 tables, 25 dishes, aliases, Hindi names
src/parser/           lexicon.js, matcher.js (Levenshtein), index.js (parse)
public/               landing (index), app (role chooser), waiter, kitchen, billing; css/; js/*.js; img/; fonts/; _headers
tests/parser.test.js  12 fixtures; tests/smoke.mjs end-to-end against a running server
Dockerfile, docker-compose.yml, .env.example
```

## 3. Environment

| Variable | Meaning |
|---|---|
| `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID` | Firebase web config (public values). All three set = auth on |
| `ALLOWED_EMAILS` | Comma list of verified emails allowed. Empty = any signed-in account |
| `GEMINI_API_KEY` | Secret. Enables the Gemini order check. Empty = "key not set" |
| `GEMINI_MODEL` | Optional model id; default `gemini-flash-lite-latest` |

Values empty or starting with `your-` count as not set (`src/auth.js`). Local: `.env` (read by `wrangler dev` and Compose). Production: `wrangler secret put <NAME>`. Never commit `.env`.

## 4. Running

- Docker: `docker compose up --build`, open `http://localhost:3000`. Container applies D1 migrations to `/app/data` (named volume) then runs `wrangler dev --ip 0.0.0.0 --port 3000`. `CLOUDFLARE_INCLUDE_PROCESS_ENV=true` passes Compose env into the Worker.
- Local: `npm install`, `npm run dev` (port 8787).
- Deploy (user runs, needs `wrangler login`): `npx wrangler d1 create otter-db`, put the id in `wrangler.jsonc`, set secrets, `npm run deploy` (remote migrations + `wrangler deploy`).

## 5. REST API

JSON bodies, errors `{ "error": "message" }`, money in paise. All `/api/*` except `health` and `config` need `Authorization: Bearer <Firebase ID token>` when auth is on. Body limit 100 KB.

| Method and path | Purpose |
|---|---|
| `GET /api/health` | `{ ok, version }` |
| `GET /api/config` | `{ auth: { enabled, apiKey, authDomain, projectId }, restaurant }` |
| `GET /api/menu` | Items with `names.hi`, aliases, price, availability |
| `GET /api/tables` | `[{ number, orderId, status }]`, status `free` when no open order |
| `POST /api/parse` | `{ transcript, alternatives?, tableNumber? }` → `ParseResult` + `openOrderId` |
| `POST /api/review` | `{ transcript, intent, items[], audio?{ mimeType, data base64 } }` (1 MB cap) → `{ enabled:false }` or `{ enabled, matches, heard, issues[], items[] }` |
| `GET /api/orders` | Active orders with lines and `totalPaise` |
| `GET /api/orders/:id` | One order |
| `POST /api/orders/confirm` | `{ clientOrderId, tableNumber, source, lines[] }` creates or appends |
| `POST /api/orders/:id/changes` | `{ clientChangeId, ops[] }` |
| `POST /api/orders/:id/status` | `{ status: preparing|ready|served|cancelled }` |
| `POST /api/orders/:id/pay` | Mark paid, frees the table |
| `GET /api/ws` | WebSocket upgrade; token as subprotocol `otter, <token>` |

`ParseResult`: `{ engine, table, intent, lines[{ menuItemId, quantity, modifiers, confidence, matchedText }], ops[], unclear[{ text, reason, options, quantity, modifiers }], transcript }`. Intents: `new_order, add_more, remove, set_qty, modifier, confirm, reject, table_only, unknown`. Ops: `add, remove, set_qty, set_modifiers`. Unclear reasons: `ambiguous, low_confidence`.

Idempotency: every confirm and change stores its client id in `order_events.client_change_id` (unique). A repeat returns the existing order.

## 6. WebSocket

Server messages: `{ type, ts, data }`. Types: `hello`, `order.created`, `order.updated`, `order.status`, `order.paid`; `data` is the full order. Clients reload a snapshot (`GET /api/orders`) on every (re)connect instead of replaying events, reconnect with backoff 1 s to 10 s, send `ping` every 30 s (auto-answered `pong`, no DO wake-up).

## 7. Parser (`src/parser/`)

Pure, deterministic, no I/O, under 50 ms. Pipeline in `index.js`:
1. Normalize: NFKC, lowercase, Devanagari digits to ASCII, strip punctuation (keep combining marks), spelling variants, drop fillers.
2. `table <number>` anywhere sets the table; else request `tableNumber`.
3. Modifier and command phrases, longest first, before numbers (so "one by two" is a modifier).
4. Number words and digits.
5. Exact alias matches, windows of 4 down to 1 token, no overlaps (longest alias wins).
6. Fuzzy matches on leftovers: score `1 - levenshtein / maxLen`; ≥ 0.8 accept, 0.6 to 0.8 `low_confidence`, top two items within 0.05 or one alias for several items = `ambiguous`.
7. Walk: quantity = number at most one token before the dish, else 1. Modifiers attach to the previous dish until the next number or dish, else to the next dish. Correction word followed by a number: if a dish follows, it replaces the previous same dish; otherwise it sets the previous dish's quantity.
8. Intent order: only confirm words, only reject words, remove verb, (open order and `kar do` or correction of an existing line) `set_qty`, (open order, only modifiers on ordered dishes) `modifier`, open order `add_more`, else `new_order`.
9. For remove, set_qty, modifier: candidates are narrowed to dishes on the open order.
10. Line confidence = match score, ×0.95 when no quantity was spoken.

Server parses up to 3 speech alternatives and keeps the best (fewest unclear, then highest minimum confidence). Lexicons: English, Hindi/Hinglish (Roman + Devanagari), basic Marathi; others via aliases or the future agent.

## 8. Optional upgrades (not built)

- Claude agent: only when rules are unsure; forced `submit_order` tool; output validated (menu ids exist, qty 1 to 50, allowed modifiers, table 1 to 99) else discarded; 8 s timeout; per-minute cap; key via `wrangler secret put ANTHROPIC_API_KEY`.
- Wispr Flow adapter: server-side proxy, key as a secret.
- Offline queue: `localStorage` queue keyed by client id, flush on `online`.

## 9. Testing

- `npm test`: 12 parser fixtures + 5 Gemini check tests (sanitize, prompt, no-key, mocked call).
- `BASE=http://localhost:3000 node tests/smoke.mjs`: health, page, parse, confirm, idempotent resend, voice remove, ready, pay, all WebSocket events (auth off).
- Before pushing: `docker compose up --build`, smoke test, `docker compose down`.
- Fresh-clone test by a teammate.

## 10. Limits and performance

Workers free plan: ~100k requests/day, ~10 ms CPU per request; parser fits. D1 free: 5 GB, 5M reads/day. Durable Objects (SQLite-backed) are on the free plan. Targets: parse < 50 ms, WebSocket delivery < 500 ms, container ready < 30 s.

## 11. Definition of done

- [x] `docker compose up --build` works with no `.env`; port 3000 shows the app.
- [x] `.env.example` has placeholders only, and placeholders count as not set.
- [x] Core flow works with no keys; `npm test` and smoke test pass.
- [ ] Real Firebase project tested end to end (needs the team's project).
- [ ] Cloudflare deploy done by the team.
- [ ] Demo video ≤ 3 min on YouTube; pitch deck PDF.

## 12. Known limitations

Browser speech accuracy varies and needs internet in Chrome. Rules are strong for English, Hindi, Hinglish, basic for others. Single restaurant (`RESTAURANT_ID = 1`). No payments, GST or printers.
