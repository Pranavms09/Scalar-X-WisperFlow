# Otter · Architecture

One Cloudflare Worker serves everything: static pages, REST API, and the WebSocket upgrade. Data lives in D1; live fan-out lives in one Durable Object per restaurant. Docker runs the same Worker with `wrangler dev`.

```mermaid
flowchart LR
  subgraph Browser
    W[w/ waiter app + Web Speech API]
    K[kitchen.js]
    B[billing.js]
    F[Firebase Auth SDK]
  end
  subgraph Cloudflare Worker "otter"
    A[Static assets public/]
    R[Hono routes src/index.js]
    V[verifyUser src/auth.js]
    P[Parser src/parser]
    O[Order service src/orders.js]
  end
  H[(Durable Object OrderHub src/hub.js)]
  D[(D1 otter-db)]
  G[Google JWKS]
  F -- ID token --> W & K & B
  W & K & B -- GET pages --> A
  W -- REST + Bearer token --> R
  K & B -- REST --> R
  R --> V --> G
  R --> P
  R --> O --> D
  R -- POST broadcast --> H
  W & K & B -- WebSocket /api/ws?token --> R --> H
  H -- order events --> W & K & B
```

## Components

| Component | Responsibility | Files |
|---|---|---|
| Static frontend | Role chooser, kitchen, billing pages; CSP headers | `public/` |
| Waiter app | Mobile PWA at `/w/`, opened from the role chooser; old `waiter.html` kept but unlinked | `public/w/` |
| Shared client | DOM builder (`textContent` only), Firebase sign-in gate, `api()`, `live()` socket with backoff, tones | `public/js/app.js` |
| Routes | Validation entry, auth middleware, first-request seed, broadcast after writes | `src/index.js` |
| Auth | Firebase config exposure, ID-token verification, verified-email rule for password accounts, email allowlist | `src/auth.js` |
| Parser | Transcript to `ParseResult` using menu + open order; pure | `src/parser/*` |
| Order service | Menu load, tables, create/append, changes, status, pay; idempotency and events | `src/orders.js` |
| Hub | Holds hibernating WebSockets; `POST` broadcasts to all | `src/hub.js` |
| Seed | Demo Dhaba data for D1 and tests | `src/seed.js` |
| Schema | D1 tables and indexes | `migrations/0001_init.sql` |

## Boundaries

- Trust boundary: every `/api/*` request except `health` and `config` passes `verifyUser` before any handler. Pages and assets are public (no data in them).
- Authorization: authenticated + optional `ALLOWED_EMAILS`. No roles yet; restaurant fixed to id 1.
- Same origin for pages, API and socket: no CORS.
- Secrets never reach the browser; Firebase web config is public by design.

## Key flows

New order: hold mic → speech text → `POST /api/parse` (server finds table, loads its open order, parses up to 3 alternatives, returns best) → review card, choice box if unclear → `POST /api/orders/confirm` with `clientOrderId` → D1 batch (order, items, event) → Worker posts full order to hub → hub sends `order.created` to every socket → kitchen and billing render.

Correction: "dal do nahi teen" → parse with open-order context → `set_qty` op → `POST /api/orders/:id/changes` → items updated with `changed_at` → `order.updated` → kitchen shows CHANGED.

Ready: kitchen `POST /status ready` → `order.status` → waiter toast, tone, spoken "Table 5 is ready".

Reconnect: socket closes → badge offline → reconnect with backoff → `GET /api/orders` snapshot.

## Runtime environments

| Env | How | Data |
|---|---|---|
| Docker (judges) | `docker compose up`; migrations then `wrangler dev` on 3000 | Volume `otter-data` (`/app/data`) |
| Local dev | `npm run dev` on 8787 | `.wrangler/state` |
| Production | `npm run deploy` | D1 `otter-db`, DO namespace `OrderHub` |

## Limits

Workers free plan: ~100k requests/day, ~10 ms CPU per request. No shared memory between requests; the parser rebuilds its alias index per request (25 dishes, cheap). Heavy CPU, long jobs or in-memory socket state would need a different design.
