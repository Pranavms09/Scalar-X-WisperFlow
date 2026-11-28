# Otter · Security and privacy

The repo is public and the app is hosted on a public Cloudflare URL. Read section 1 before the first commit.

## 1. Secrets

| File / place | Contains | Committed |
|---|---|---|
| `.env.example` | Variable names with placeholder values only | Yes |
| `.env` | Real local values | Never (`.gitignore`, `.dockerignore`) |
| `.wrangler/` | Local D1 data and state | Never |
| Cloudflare secrets (`wrangler secret put`) | Production values | Never in the repo |

Rules:
1. No real key in code, docs, screenshots, the demo video, the deck or commit messages.
2. The app starts with no keys. Empty values or values starting with `your-` count as not set.
3. The Firebase web config (`apiKey`, `authDomain`, `projectId`) is public by design and is served by `/api/config`. Security comes from token verification and Firebase settings, not from hiding it. Still keep it out of git so the repo works for anyone.
4. Paid keys (`GEMINI_API_KEY`; future Anthropic, Wispr) live only in Worker secrets, never in the frontend; set a spend limit on each. Gemini key goes in the `x-goog-api-key` header, never a URL. `/api/review` needs sign-in; open demo mode lets anyone spend the key.
5. Gemini replies are untrusted: `sanitize()` keeps only available menu ids, qty 1 to 50, known modifiers. Waiter still confirms. Voice clip goes to Google only with the key set; not stored.

Before every push:
```
git grep -nEi "sk-ant-|sk-[a-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}" -- . ":!docs" ":!.env.example"
git status   # .env and .wrangler must not appear
```
If a key leaks: revoke it at the provider first, create a new one, check usage, then clean history.

## 2. Authentication and authorization

- Firebase project `otter-7bb08` (`.firebaserc`, providers in `firebase.json`): Google and email/password sign-in in the browser; the Firebase JS SDK loads from `www.gstatic.com` only when auth is configured.
- Every `/api/*` route except `health` and `config` calls `verifyUser` (`src/auth.js`): RS256 signature against Google's published keys (`jose` remote JWKS, cached per isolate), `iss = https://securetoken.google.com/<projectId>`, `aud = <projectId>`, expiry checked. Failure → 401. Email/password tokens without a verified email → 403 (anyone could register someone else's address); the gate sends a verification email and signs the user out until verified.
- `ALLOWED_EMAILS` set: the token must carry a verified email in the list, else 403 (this also blocks demo guests). Empty: any signed-in user, so set it once judging ends.
- Demo login: "Try the demo" uses Firebase anonymous sign-in (provider enabled in the console). Guests get full staff access with no email; acceptable for the prototype's fake data only. `/api/config` sends `guests: false` once `ALLOWED_EMAILS` is set, and the gate hides the button and signs out old guest sessions.
- WebSocket: browsers cannot send headers, so the ID token goes as a subprotocol (`Sec-WebSocket-Protocol: otter, <token>`), never in the URL, which request logs record. The hub echoes `otter`.
- No Firebase config = open demo mode (anyone with the URL can write). Never deploy publicly without Firebase config.
- Every write records the actor email in `order_events.actor`.
- Firebase console: restrict authorized domains to the `workers.dev` URL, custom domain and `localhost`; enable only Google and email/password.
- Not yet: enforced roles and per-restaurant isolation; any allowed user can do every action. The role picker is a device preference, not access control.

## 3. Threats and mitigations

| Threat | Mitigation |
|---|---|
| Strangers using the hosted app | Firebase auth + `ALLOWED_EMAILS` |
| Forged or expired tokens | Signature, issuer, audience, expiry checks |
| XSS through transcripts or dish names | DOM built with `textContent` only (`el()` helper), never `innerHTML`; CSP without inline script or style |
| SQL injection | D1 prepared statements with `bind()` only; the only interpolated SQL is fixed fragments and `?` placeholder lists |
| Oversized or malformed input | 100 KB body limit; transcript ≤ 500 chars, ≤ 3 alternatives; table 1 to 99; quantity 1 to 50; 1 to 30 lines or ops; modifiers from the allowed list; menu ids must exist and be available; client ids `[A-Za-z0-9-]{8,64}` |
| Duplicate or replayed orders | Unique `client_order_id` and `client_change_id` |
| Concurrent status changes | Guarded update; 409 on a lost race |
| Prompt injection (future agent) | Agent may only call `submit_order`; output validated against menu and schema |
| Clickjacking | `frame-ancestors 'none'`, `X-Frame-Options: DENY` |
| Vulnerable dependencies | Two runtime deps, lockfile committed, `npm audit` before final push |

## 4. HTTP headers (`public/_headers`, static pages)

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://www.gstatic.com https://apis.google.com; style-src 'self'; img-src 'self' data: https://*.googleusercontent.com; connect-src 'self' ws: wss: https://*.googleapis.com https://apis.google.com; frame-src https://*.firebaseapp.com https://accounts.google.com; frame-ancestors 'none'
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: microphone=(self), camera=()
```
No inline scripts, styles or handlers; all JS lives in `public/js/`. Same-origin API, so no CORS is enabled.

## 5. Privacy

- Voice audio is never sent to or stored by our server. Chrome's Web Speech API sends audio to Google's speech service; the README and deck must say so.
- Stored: orders, dish lines and the staff email that made each change. No customer data.
- Round 3 personal data (customer names, phones, payments) needs consent, deletion and retention policies under India's DPDP Act, 2023 (general pointer, not legal advice).

## 6. Deployment hardening

- Docker: `node:22-slim`, non-root `node` user, `.env` never copied into the image (Compose passes env at run time), data on a named volume.
- Cloudflare: production values via `wrangler secret put`; HTTPS by default (also needed for phone microphones).
- Logs: method, path, status, error message only; never tokens, `Authorization` headers or request bodies.

## 7. Checklists

Before every push: grep in section 1 prints nothing; `git status` clean of `.env` and `.wrangler`; `.env.example` placeholders only.

Before submission: fresh clone runs `docker compose up` with no `.env`; `npm audit` reviewed; `git log -p | grep -Ei "sk-ant-|AIza"` empty; demo video and deck show no keys; deployed app has Firebase config and `ALLOWED_EMAILS` set.
