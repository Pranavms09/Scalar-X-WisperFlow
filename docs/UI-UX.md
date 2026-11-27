# Otter · UI and UX

Users: a waiter with one hand free in a noisy room, a cook glancing at a screen with wet hands, a manager at a counter.

## 1. Principles

1. One thumb, one tap: the waiter screen works with one large mic button.
2. Never guess silently: unsure items show choices; nothing reaches the kitchen without one confirmation.
3. Say it and show it: every spoken result is also visible text.
4. Glanceable from a metre: kitchen tickets use large type and few words.
5. Colour is never the only signal: every state also has a word.
6. Respect language: each role sees its own language; set `lang` on regional text.

## 2. Visual system (`public/css/app.css`)

Style: warm monochrome, flat, editorial (minimalist-ui skill). No web fonts or CDN fonts, no emojis, no gradients, no heavy shadows.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#F7F6F3` | Page |
| `--surface` | `#FFFFFF` | Cards |
| `--ink` / `--strong` | `#2F3437` / `#111111` | Text / primary buttons, mic |
| `--muted` | `#787774` | Secondary text |
| `--line` | `#EAEAEA` | All borders, 1px |
| `--brand` | `#C2410C` | Listening mic, focus ring |
| ok / warn / err / info | pale green, yellow, red, blue pastels with dark text | Status badges and chips |
| Kitchen | `#111827` background, `#F9FAFB` text | Dark high-contrast board |

Type: sans `"SF Pro Display", "Helvetica Neue", "Noto Sans", "Noto Sans Devanagari", system-ui`; serif headings `Newsreader, Iowan Old Style, Georgia` with tight tracking; mono for prices and meta. Body 18 px, kitchen lines 24 px, table number 40 px. Radius 12 px cards, 6 px buttons. Touch targets ≥ 48 px, mic 88 px. Motion: 12 px rise on new tickets and toasts; disabled under `prefers-reduced-motion`.

## 3. Screens

| ID | Screen | File |
|---|---|---|
| S0 | Landing page | `index.html` |
| S1 | Role chooser | `app.html` |
| S2/S3 | Waiter tables + order panel | `waiter.html` |
| S4 | Choice box (inline) | `waiter.html` |
| S5 | Kitchen board | `kitchen.html` |
| S6 | Billing | `billing.html` |
| S7 | Sign-in gate | any page, when Firebase is on |
| S8 | Demo sentences | select on `waiter.html` |
| S9 | Settings | not built |

S0 Landing (`css/landing.css`, Stitch "Saffron & Paper"): saffron only on main button and live dots; self-hosted fonts, photos; no JS. Mock data must match the real parser and menu; no testimonials or invented metrics.

S1 Role chooser: bento grid (Waiter large, Kitchen, Billing) and a status strip: server online, "Firebase auth on" or "auth: key not set", restaurant name.

S2/S3 Waiter: grid of 12 tables with status words (free, sent, cooking, ready, served). Tapping a table or saying "table five" selects it. The order panel shows the open order, the mic (press and hold), a typed box, speech language select and demo select. "Heard: …" appears in an `aria-live` region. The review card shows title by intent (New order, Add to table, Remove, Change quantity, Change request), each line with − / quantity / +, dish, modifier chips, price and a bin button, then the total and "Say "haan" or tap Send", with Send and Discard. Send is disabled while a choice is open, with no lines, or with no table. After sending: toast "Sent to kitchen", vibration, tables refresh.

S4 Choice box: amber box "Which one? (paneer)" with up to three dish buttons with prices and "None of these". Picking adds the line with the spoken quantity and modifiers.

S5 Kitchen: dark grid of tickets, oldest first. Ticket: large `T5`, minutes since sent and status; lines with bold quantity, dish in kitchen language (Hindi default, toggle English), modifier chips, CHANGED badge on lines altered after sending (cleared when the cook taps Start or Ready), cancelled lines struck through. Border turns amber after 10 min and red after 20 min (thicker, not colour only). Buttons: Start, Ready, Served. Sound toggle (browsers allow audio only after a tap); new ticket 880 Hz, change 520 Hz. "No orders yet" when empty.

S6 Billing: two columns on laptop, stacked on phone. Left: open tables with status and total. Right: bill lines (cancelled struck through), total, "Mark paid" asks "Table 5, ₹580, paid?".

S7 Sign-in: card "Sign in to Otter", "Sign in with Google" (popup), or email + password with Sign in / Create account; new email accounts get a verification email and must verify before entering. Plain error text ("Wrong email or password"). Header shows the email and Sign out. Without Firebase config the header says "demo mode, auth not set".

## 4. Voice states

Idle → Listening (hold mic; ring turns brand colour; "Listening…") → Processing (parse) → Review, or Choice when unsure, or a message when empty / not on the menu → Sent (toast) → Idle. "haan" while a draft is open sends it; "nahi" discards it. Mic blocked: message plus typed box. Speech unsupported: mic disabled with a tooltip, typed box works.

## 5. Microcopy

| Moment | English | Hindi |
|---|---|---|
| Mic | Hold and speak | दबाकर बोलिए |
| Listening | Listening… | सुन रहा हूँ… |
| Confirm | Say "haan" or tap Send | "हाँ" बोलिए या भेजें दबाइए |
| Sent | Sent to kitchen | रसोई में भेज दिया |
| Ready | Table 5 is ready | टेबल 5 तैयार है |
| Noise | Couldn't hear clearly. Please say it again | आवाज़ साफ़ नहीं आई, फिर से बोलिए |
| Choice | Which one? | कौन सा? |
| Not on menu | Not on the menu | मेन्यू में नहीं है |
| Paid | Table 5, ₹580, paid? | टेबल 5, ₹580, भुगतान हो गया? |

UI labels are English for now; Hindi strings are ready for an i18n file.

## 6. Error and empty states

| State | Shown | Action |
|---|---|---|
| Mic denied | Steps to allow mic | Type instead |
| Empty transcript | "Couldn't hear clearly" | Speak again |
| Server error | Red toast with the message; draft kept with the same id | Send again safely |
| WebSocket down | Badge "offline" | Auto-reconnect, snapshot reload |
| No kitchen orders | "No orders yet" | None |

## 7. Responsive and accessibility

Waiter first at 360 to 430 px portrait (verified at 400 px, no horizontal scroll). Kitchen landscape ≥ 1024 px, auto-fill columns ≥ 300 px. Billing stacked under 760 px. Contrast ≥ 4.5:1; visible focus ring; buttons have text or `aria-label`; mic works with Space/Enter hold; text usable at 200 percent zoom; icons are inline SVG.

## 8. Acceptance checklist

- [x] Order with mic or typing plus one confirm.
- [x] Ambiguous word opens the choice box and blocks Send.
- [x] Kitchen ticket appears live, Hindi names, CHANGED on edits.
- [x] Billing total matches after every change.
- [x] Demo mode works with no microphone.
- [ ] Offline badge and queued resend.
- [ ] Settings screen.
