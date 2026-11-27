# Otter

Voice-first order taking for small Indian restaurants. The waiter speaks the order once, in Hindi, English or a mix; Otter matches it to the menu, the waiter confirms once, and the kitchen and billing screens update at the same moment.

## Run (no keys needed)

```
docker compose up --build
```

Open http://localhost:3000 and pick Waiter, Kitchen or Billing (open Kitchen in a second window). No microphone? Use the demo sentences or type the order. Speech works best in Chrome.

Without Firebase config the app runs in open demo mode with an "auth: key not set" badge.

## Sign-in (optional)

1. Create a Firebase project, enable the Google sign-in provider, and add `localhost` and your deploy domain to authorized domains.
2. `cp .env.example .env` and fill in the web config values. Set `ALLOWED_EMAILS` for any public deploy.

## Develop

```
npm install
npm test                                   # parser fixtures
npm run dev                                # http://localhost:8787
BASE=http://localhost:8787 node tests/smoke.mjs
```

## Deploy to Cloudflare (free plan)

```
npx wrangler login
npx wrangler d1 create otter-db            # copy the id into wrangler.jsonc
npx wrangler secret put FIREBASE_API_KEY   # repeat for FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, ALLOWED_EMAILS
npm run deploy
```

## Privacy

Our server never receives or stores audio. Chrome's speech recognition sends audio to Google's speech service. We store orders and the staff email that made each change.

Docs: [docs/README.md](docs/README.md).
