# Otter · Design

Why the system is shaped this way. Components and request flows: `../architecture.md`. Build details: `TRD.md`.

## 1. Design goals (priority order)

1. Core flow works with no paid keys and no external service except browser speech (and Firebase when auth is on).
2. Never send a wrong order silently: one confirmation, visible choices.
3. Simple enough to build in three days and read in ten minutes.
4. Optional services (Claude agent, Wispr Flow) improve results but are never required.
5. Same code runs on a judge's laptop (Docker) and on Cloudflare.

## 2. Two-lane understanding

Lane 1, rules (built): fast, free, deterministic; strong for English, Hindi, Hinglish. Lane 2, agent (planned): only when lane 1 is unsure (any unclear item or a line below 0.9) and a key is set and under the rate limit; its output is validated against the menu and discarded if invalid. Most sentences never reach the agent, so cost stays low and an agent mistake cannot invent a dish.

## 3. State and consistency

- One open order per table (partial unique index).
- Client-made ids on every confirm and change; repeats return the stored result.
- Item-level merge: two waiters changing one table both succeed; each change is an event; last write to a line wins.
- Prices copied into `order_items` at order time.
- Status changes are compare-and-set; losers get 409.
- Screens never trust event order: on every reconnect they reload the active-order snapshot, then apply pushed full orders by id.

## 4. Error handling

| Failure | Behaviour |
|---|---|
| Speech unsupported or mic blocked | Typed box and demo mode |
| Empty or noisy transcript | Message, listen again |
| Parser unsure | Choice box; Send blocked until resolved |
| Dish not on menu | Message; nothing added |
| Network or server error on send | Toast; draft kept with the same client id; resend is safe |
| Broadcast to hub fails | Write still succeeds; logged; screens catch up on reconnect |
| WebSocket drops | Backoff reconnect (1 s to 10 s), snapshot reload |
| Invalid or missing token | 401, sign-in gate |
| Database error | HTTP 500 with a plain message, nothing partial (D1 batch) |

## 5. Decisions

| Decision | Alternatives | Why |
|---|---|---|
| Cloudflare Workers + D1 | Express + SQLite container, Render | Free, no cold starts, HTTPS, one deploy; D1 is still SQLite |
| Durable Object hub with hibernation | Polling, in-memory `ws` | Workers share no memory; idle sockets cost nothing; matches the WebSocket requirement |
| Snapshot on reconnect | Event replay by id | Less code, always correct |
| Frontend as Worker static assets | Separate Pages project | Same origin: no CORS, one deploy |
| Firebase Auth, verify in Worker with `jose` | Cloudflare Access, own passwords | Free Google sign-in, no password storage, standard JWT check |
| Open demo mode without config | Require auth always | Hackathon rule: must start with no keys |
| Docker runs `wrangler dev` | Separate Node server for Docker | One codebase, identical behaviour |
| Plain JS, no build | React/Vite | Readable code, nothing to compile |
| Browser speech first | Wispr first, server speech | Needs no key |
| Rules before agent | Agent for everything | Free, fast, deterministic, works offline from our side |
| Menu-only matching by id | Free-text dishes | No invented dishes, exact billing |
| Confirm always on | Auto-send when confident | A wrong ticket costs more than one tap |
| Press and hold to talk | Always listening | Avoids table talk and noise |

## 6. Scalability path (Round 3)

Multi-restaurant: `restaurant_users` table mapping Firebase uid to restaurant and role, one hub Durable Object per restaurant (already keyed by name), restaurant scoping on every query. Roles: waiter, cook, manager, owner. Wispr Flow or server speech for better multilingual accuracy behind the same interface. Kitchen printers, WhatsApp and phone-call orders. Owner analytics from `order_events`. Voice menu setup, stock and out-of-stock warnings. Per-language accuracy dashboard; waiter edits feed new aliases.

## 7. Observability

Workers observability enabled in `wrangler.jsonc`; JSON error logs (no tokens or bodies); `/api/health`; header badges for connection and auth.

## 8. Demo video (≤ 3 min)

| Time | Scene |
|---|---|
| 0:00 | Problem: diary, shouting, wrong order |
| 0:20 | Waiter selects table 5, speaks the Hinglish sentence, card, "haan" |
| 0:50 | Kitchen ticket in Hindi with beep; billing total updates |
| 1:20 | "roti cancel karo", "dal do nahi teen", "do roti aur"; CHANGED markers |
| 1:50 | Second language; kitchen in the cook's language |
| 2:15 | "paneer" → choice box; sign-in with Google |
| 2:35 | `docker compose up` with no keys; Cloudflare live link; Round 3 |

Record 1080p; never show keys or `.env`; upload public or unlisted.

## 9. Pitch deck (PDF, full sentences)

1. Title and one line. 2. Problem and solution (required). 3. Users and how many (required; NRAI numbers labelled as estimates). 4. How it works (flow, two lanes). 5. Dependencies and what happens if costly or down (required; PRD section 10). 6. Languages and honest accuracy. 7. Launch plan (required). 8. Risks. 9. Round 3. 10. Team.

## 10. Open questions

Which second language to demo and who checks its dish names; whether to request a Wispr key; whether to add the Claude agent before submission.
