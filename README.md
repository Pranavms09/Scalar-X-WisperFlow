# Otter

**Say the order. The kitchen hears it.**

Voice-first order taking for small Indian restaurants, dhabas and messes. The waiter speaks the order once, in Hindi, English or a mix. Otter matches it to the restaurant's own menu, the waiter confirms with one tap, and the kitchen and billing screens update at the same moment.

> "The waiter already says the order out loud. We just listen."

![Otter](public/img/hero.webp)

| | |
|---|---|
| Theme | Livelihoods and small business |
| Run it | `docker compose up --build`, then open http://localhost:3000 |
| Keys needed | None (open demo mode) |
| Demo video | _link to be added_ |
| Pitch deck | _link to be added_ |

---

## The problem

- Waiters handling 5 to 6 tables write orders in a diary or keep them in their head, then walk to the kitchen and shout them out.
- Details get lost: "kam teekha" (less spicy), "bina pyaaz" (no onion), "one by two" (half plate). Wrong dishes get cooked, food is wasted, bills are added up by hand.
- Tap-based POS apps cost money, need training and several taps per dish, so most small restaurants never adopt them.

## The solution

Otter turns the sentence the waiter already says into a structured order:

```
"table five, ek paneer tikka masala kam teekha, char roti, do dal khichdi bina pyaaz"
```

becomes

| Qty | Dish | Notes |
|---|---|---|
| 1 | Paneer Tikka Masala | less spicy |
| 4 | Tandoori Roti | |
| 2 | Dal Khichdi | no onion |

The waiter checks it once and sends. The kitchen ticket appears live, in Hindi or English. The bill for the table updates on every change.

## Features

- **Hold to talk**: live transcript while speaking, using the browser's speech recognition. Typed input and sample sentences work with no microphone.
- **Menu-only matching**: a rule parser with fuzzy matching against the restaurant's menu. It never invents a dish.
- **Asks when unsure**: below 0.8 confidence, or when several dishes match ("paneer", "dal"), the waiter sees the top 3 choices. Nothing is guessed silently.
- **Spoken corrections**: "roti cancel karo" removes, "dal do nahi, teen" sets 3, "table five, do roti aur" adds to the open order. The kitchen marks changed lines as CHANGED.
- **Modifiers**: less spicy, extra spicy, no onion, no garlic, Jain, half plate, less sugar, no sugar, parcel.
- **Live kitchen**: tickets arrive over WebSocket with a beep; the cook taps Start, Ready, Served. On Ready, the waiter's phone beeps and says "Table 5 is ready".
- **Live billing**: running bill per table in rupees; mark paid to free the table.
- **Safe resends**: client-generated order ids make retries idempotent; every change is stored as an event.
- **Sign-in (optional)**: Firebase Google or verified email/password, with an email allowlist.

## Quick start (judges)

Requirements: Docker. No `.env`, no keys.

```bash
git clone https://github.com/Pranavms09/Scalar-X-WisperFlow.git
cd Scalar-X-WisperFlow
docker compose up --build
```

1. Open http://localhost:3000 and choose **Try the live demo**.
2. Open **Kitchen** (and **Billing**) in a second window.
3. In **Waiter**, pick a table and hold the mic, type an order, or tap a demo sentence.
4. Confirm. The ticket appears in the kitchen and the bill updates.

Speech works best in Chrome. Without Firebase config the app runs in open demo mode and shows an "auth: key not set" badge.

Check it is up:

```bash
curl http://localhost:3000/api/health
BASE=http://localhost:3000 node tests/smoke.mjs
```

## Try these sentences

| Intent | Say |
|---|---|
| New order | "table five, ek paneer tikka masala kam teekha, char roti, do dal khichdi bina pyaaz" |
| Add more | "table five, do roti aur" |
| Remove | "roti cancel karo", "dal hata do" |
| Change quantity | "dal do nahi, teen", "roti char kar do" |
| Half plate | "table seven, ek veg biryani one by two" |
| Confirm / redo | "haan", "theek hai" / "nahi", "dobara" |

## How it works

```mermaid
flowchart LR
  W[Waiter phone<br/>Web Speech API] -- transcript --> P[Rule parser<br/>menu + open order]
  P -- review card --> W
  W -- confirm --> O[Order service<br/>D1 batch + event]
  O --> H[Durable Object<br/>OrderHub]
  H -- WebSocket --> K[Kitchen screen]
  H -- WebSocket --> B[Billing screen]
  H -- ready alert --> W
```

1. The browser turns speech into text. Our server never receives audio.
2. `POST /api/parse` finds the table, loads its open order, and returns the best match with alternatives.
3. `POST /api/orders/confirm` writes the order, items and an event in one D1 batch.
4. The Worker broadcasts to the `OrderHub` Durable Object, which pushes to every connected screen.
5. Screens reconnect with backoff and reload a snapshot.

Details: [architecture.md](architecture.md).

## Tech stack

| Layer | Choice |
|---|---|
| Backend | Cloudflare Worker with [Hono](https://hono.dev) |
| Database | Cloudflare D1 (SQLite) |
| Realtime | Durable Object with hibernating WebSockets |
| Speech | Browser Web Speech API |
| Understanding | Pure JS rule parser with fuzzy matching (`src/parser/`) |
| Auth | Firebase Authentication, verified in the Worker with `jose` |
| Frontend | Plain HTML, CSS and JS, no build step, strict CSP |
| Local run | Docker running `wrangler dev` on port 3000 |

## Environment variables

All optional. Copy `.env.example` to `.env` only if you want sign-in.

| Variable | Purpose |
|---|---|
| `FIREBASE_API_KEY` | Firebase web API key (public by design) |
| `FIREBASE_AUTH_DOMAIN` | e.g. `your-project.firebaseapp.com` |
| `FIREBASE_PROJECT_ID` | Firebase project id |
| `ALLOWED_EMAILS` | Comma-separated allowlist; empty = any signed-in account |

Unset or placeholder values mean open demo mode.

### Enable sign-in

1. Create a Firebase project; enable the Google and Email/Password providers.
2. Add `localhost` and your deploy domain to authorized domains.
3. `cp .env.example .env`, fill in the values, then `docker compose up --build`.

## Develop

```bash
npm install
npm test                                   # parser fixtures (12/12)
npm run dev                                # http://localhost:8787
BASE=http://localhost:8787 node tests/smoke.mjs
bash scripts/check-docs.sh                 # doc word caps
```

## Deploy to Cloudflare (free plan)

```bash
npx wrangler login
npx wrangler d1 create otter-db            # copy the id into wrangler.jsonc
npx wrangler secret put FIREBASE_API_KEY   # repeat for FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, ALLOWED_EMAILS
npm run deploy
```

Then add the `workers.dev` domain to Firebase authorized domains.

## Project structure

```
src/
  index.js          Hono routes, auth middleware, broadcast
  auth.js           Firebase ID-token verification, allowlist
  orders.js         orders, changes, status, payment, events
  hub.js            Durable Object OrderHub (WebSockets)
  seed.js           Sardarji Da Dhaba menu + demo orders
  parser/           lexicon, matcher, parse()
public/
  index.html        landing page
  app.html          role chooser
  waiter.html, kitchen.html, billing.html
  js/, css/, img/, fonts/
migrations/         D1 schema
tests/              parser fixtures, end-to-end smoke test
docs/               PRD, TRD, UI-UX, DB schema, security, design
```

## Who it is for

| User | What Otter gives them |
|---|---|
| Waiter | One sentence per order, fix mistakes by voice, no new habit |
| Cook | Clear live ticket in their language, changes highlighted |
| Owner / manager | Running bill per table, fewer disputes and remakes |
| Customer | Right food, faster, correct bill |

**How many**: NRAI reports about 87,650 restaurants in Mumbai and 74,800 in Hyderabad, and the unorganised sector is over half of India's food service market. If 1 in 20 restaurants in just those two cities adopt Otter, that is about 8,000 restaurants and 24,000 waiters (our estimate).

## Dependencies and fallbacks

| Dependency | If it gets costly or stops |
|---|---|
| Browser Web Speech API (free) | Typed input and demo sentences still work; a Wispr Flow adapter is planned |
| Cloudflare Workers, D1, Durable Objects (free plan) | Same code runs anywhere via Docker; paid plan is $5/month |
| Firebase Authentication (free tier) | Unset config falls back to open demo mode; can switch to Cloudflare Access |
| Claude API, Wispr Flow (optional, not built yet) | The rule parser keeps the core flow working with no network AI |

## Launch plan

1. **Pilot**: 5 to 10 restaurants in one city through personal networks, free for two weeks.
2. **Measure**: remade orders per 100 cut by half, ticket on screen within 15 s, 85% of orders confirmed with no manual edit, 8 in 10 waiters still using it in week two.
3. **Grow**: word of mouth, a small monthly fee below the cost of a tablet POS, and one new language at a time where accuracy is highest.

## Roadmap

- Offline queue on the waiter's phone (server idempotency is done)
- Settings screen for languages and restaurant name
- Owner marks dish unavailable; menu creation by voice
- Optional Claude agent for hard sentences, validated against the menu
- More Indian languages on the kitchen ticket

## Privacy and security

- No audio reaches our server. Chrome's speech recognition sends audio to Google's speech service.
- We store orders and the staff email that made each change.
- Every `/api/*` route except `health` and `config` verifies a Firebase ID token when auth is configured.
- SQL uses bound parameters only; DOM is built with `textContent` only; strict CSP with no inline scripts.
- No secrets in the repo or the frontend.

More: [docs/SECURITY.md](docs/SECURITY.md).

## Documentation

[docs/README.md](docs/README.md) indexes the PRD, TRD, UI/UX, database schema, security and design docs.
