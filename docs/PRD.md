# Otter · Product Requirements

Theme: Livelihoods and small business. Status: Round 2 prototype; Round 3 continues the same idea.

## 1. Summary

Small Indian restaurants, dhabas and messes take orders on paper or from memory. With Otter, the waiter speaks the order once, in any mix of Indian languages and English. Otter matches it to the restaurant's own menu, shows it back for one confirmation, and sends it to the kitchen and billing screens at the same moment. Corrections and additions are spoken too.

Pitch: "The waiter already says the order out loud. We just listen."

## 2. Problem

- Waiters handling 5 to 6 tables write in a diary or remember, then walk to the kitchen and call orders out.
- Quantities and requests get lost ("kam teekha", "bina pyaaz", "one by two"). Wrong dishes are made, food is wasted, bills are totalled by hand.
- Tap-based ordering apps cost money, need training and several taps per dish, so small restaurants do not adopt them.

## 3. Users

| Persona | Needs | Pain today |
|---|---|---|
| Waiter (primary) | One sentence per order, fix mistakes without rewriting, no new habit | Forgets items, hand-writes, walks to kitchen |
| Cook | Clear ticket in own language, modifiers and changes obvious | Misheard shouted orders |
| Manager / owner | Running bill per table, editable menu | Hand-totalled bills, disputes |
| Customer (indirect) | Right food, fast, correct bill | Re-ordering, waiting |

Languages: Hindi, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi, Odia, Assamese, Urdu, English, mixed within one sentence.

## 4. Goals and non-goals

Goals: G1 speak, confirm, kitchen and billing see it. G2 works with no paid API keys (browser speech + rule parser). G3 spoken corrections and additions. G4 kitchen ticket in the cook's language. G5 one-command start (`docker compose up`) and deploy to Cloudflare.

Non-goals (prototype): payments, GST, invoices, printers, delivery, reservations, loyalty, multi-restaurant accounts, staff roles, own speech model, perfect accuracy in every language.

## 5. Success metrics

Prototype: spoken order reaches the kitchen within 15 s of end of speech (rules) or 20 s (agent); all 12 parser fixtures pass (`tests/parser.test.js`); `docker compose up` works on a fresh machine.

Pilot targets: wrong or remade orders per 100 cut by half; ticket on screen within 15 s; at least 85 percent of orders confirmed with no manual edit; at least 8 in 10 waiters still using it in week two.

## 6. User stories

P0 must ship, P1 should, P2 if time remains. Status: ✅ built, ⏳ not yet.

| ID | Story and acceptance | Pri | Status |
|---|---|---|---|
| US-1 | Pick table, hold mic, speak. Live text while speaking; stops on release | P0 | ✅ |
| US-2 | Review card: quantity, dish, modifiers, price; lines editable and removable | P0 | ✅ |
| US-3 | Confirm once by "haan" or Send; table shows sent | P0 | ✅ |
| US-4 | Kitchen ticket within 2 s over WebSocket, with beep | P0 | ✅ |
| US-5 | Running bill per table in rupees, updated on every change | P0 | ✅ |
| US-6 | Fix by voice: "roti cancel karo" removes; "dal do nahi, teen" sets 3; kitchen marks CHANGED | P0 | ✅ |
| US-7 | "table five, do roti aur" appends to the open order | P0 | ✅ |
| US-8 | Unsure or ambiguous items show top 3 choices; nothing guessed silently | P0 | ✅ |
| US-9 | Kitchen dish names and modifiers in the cook's language | P1 | ✅ Hindi/English toggle |
| US-10 | Cook taps Ready; waiter phone beeps and says "table five ready" | P1 | ✅ |
| US-11 | Offline queue on the phone with badge, resend on reconnect | P1 | ⏳ (server idempotency done) |
| US-12 | Manager marks table paid; table freed | P1 | ✅ |
| US-13 | Owner marks dish unavailable; waiter warned | P2 | ⏳ |
| US-14 | Owner creates menu by speaking | P2 | ⏳ |
| US-15 | Demo mode: sample sentences through the same pipeline, no mic needed | P0 | ✅ |
| US-16 | Staff sign in with Firebase (Google or verified email/password); only allowed emails when `ALLOWED_EMAILS` set | P0 | ✅ |

## 7. Functional requirements

Voice: FR-1 Web Speech API in the waiter's language with typed fallback. FR-2 interim and final text shown. FR-3 optional Wispr Flow adapter behind a key (⏳).

Understanding: FR-4 rule parser extracts table, dishes, quantities, modifiers with no network. FR-5 menu-only matching; never invent a dish. FR-6 number words in supported languages and digits. FR-7 corrections ("nahi, char"), cancellations, quantity changes, "aur". FR-8 confidence below 0.8 or several close matches produce a choice prompt. FR-9 optional Claude agent for hard sentences, validated against the menu (⏳). FR-10 open order is context ("dal" resolves to the dal already ordered).

Orders: FR-11 one open order per table; new items append. FR-12 every change stored as an event and shown as changed. FR-13 client-generated ids make resends safe. FR-14 statuses sent, preparing, ready, served, paid, cancelled.

Screens: FR-15 waiter, kitchen, billing update live over WebSocket and reconnect automatically. FR-16 settings for languages and restaurant name (⏳). FR-17 spoken alerts with `speechSynthesis`.

Operations: FR-18 `GET /api/health`; "key not set" badge for missing optional services. FR-19 seed data loads automatically on first request. FR-20 the app starts with no secrets; missing Firebase config means open demo mode.

## 8. Voice commands

| Intent | Examples |
|---|---|
| New order | "table five, ek paneer tikka masala kam teekha, char roti, do dal khichdi bina pyaaz" |
| Add more | "table five, do roti aur" |
| Remove | "roti cancel karo", "dal hata do" |
| Set quantity | "dal do nahi, teen", "roti char kar do" |
| Confirm / reject | "haan", "हाँ", "theek hai" / "nahi", "dobara" |
| Table only | "table seven" |

Modifiers: less spicy, extra spicy, no onion, no garlic, Jain, half plate ("one by two", "aadha"), less sugar, no sugar, parcel. Word lists live in `src/parser/lexicon.js`.

## 9. Edge cases

1. Empty or noisy transcript: "Couldn't hear clearly", never send empty.
2. Misheard dish ("dikka masala"): fuzzy match, ask below 0.8.
3. Ambiguous word ("paneer", "dal"): list matching dishes.
4. Dish not on menu: say so, do not add.
5. "do roti, nahi, char roti": last number wins.
6. "one by two" is half plate, not 1 + 2.
7. Two waiters change one table: item-level merge, all events kept.
8. Browser without speech: typed input works.

## 10. Market, dependencies, launch (deck)

NRAI reports about 87,650 restaurants in Mumbai (2019 report) and 74,800 in Hyderabad; unorganised share is over half of India's food service market (NRAI 2024). Estimate, not fact: 1 in 20 adopting in those cities is about 8,000 restaurants and 24,000 waiters. Recheck before the deck.

| Dependency | If costly or down |
|---|---|
| Browser Web Speech API | Typed input and demo mode still work; Wispr adapter planned |
| Cloudflare Workers, D1, Durable Objects (free plan) | Same code runs in Docker via `wrangler dev`; paid plan is $5/month |
| Firebase Authentication (free tier) | Unset config falls back to open demo mode; swap to Cloudflare Access |
| Claude API, Wispr Flow (optional) | Rule parser keeps the core flow working |

Launch: pilot 5 to 10 restaurants in one city via personal networks, free for two weeks measuring the four pilot metrics; then word of mouth and a small monthly fee below tablet-system cost; add languages one at a time where measured accuracy is highest.

## 11. Risks

| Risk | Mitigation |
|---|---|
| Speech errors in loud rooms and accents | Mandatory confirm, menu-only matching, ask when unsure |
| Browser speech varies by browser and language | Chrome for demo, typed fallback, agent later |
| Phone mic needs HTTPS | Cloudflare deploy is HTTPS; localhost counts as secure |
| Three-day build | P0 first, feature freeze Sunday night |

Glossary: dhaba (roadside eatery), mess (canteen), kam teekha (less spicy), bina pyaaz (no onion), aur (more), nahi (no), haan (yes), aadha (half).
