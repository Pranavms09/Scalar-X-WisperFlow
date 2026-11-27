// Shared browser helpers: DOM builder, auth (Firebase), API calls, live WebSocket.
// All text goes through textContent, never innerHTML, so transcripts and dish names cannot inject markup.

const FIREBASE = 'https://www.gstatic.com/firebasejs/13.4.0';

export const MOD_LABELS = {
  LESS_SPICY: { en: 'less spicy', hi: 'कम तीखा' },
  EXTRA_SPICY: { en: 'extra spicy', hi: 'ज़्यादा तीखा' },
  NO_ONION: { en: 'no onion', hi: 'बिना प्याज़' },
  NO_GARLIC: { en: 'no garlic', hi: 'बिना लहसुन' },
  JAIN: { en: 'Jain', hi: 'जैन' },
  HALF_PLATE: { en: 'half plate', hi: 'आधा' },
  LESS_SUGAR: { en: 'less sugar', hi: 'कम चीनी' },
  NO_SUGAR: { en: 'no sugar', hi: 'बिना चीनी' },
  TAKEAWAY: { en: 'parcel', hi: 'पार्सल' },
};

export const STATUS_LABEL = { free: 'free', sent: 'sent', preparing: 'cooking', ready: 'ready', served: 'served', paid: 'paid', cancelled: 'cancelled' };

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function icon(name) {
  const paths = {
    mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
    check: 'M4 12l5 5L20 6',
    bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    minus: 'M5 12h14',
    plus: 'M12 5v14M5 12h14',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[name]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.25');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

export const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN')}`;
export const $ = (sel) => document.querySelector(sel);

export function toast(message, isError = false) {
  const node = el('div', { class: `toast${isError ? ' err' : ''}`, role: 'status' }, message);
  document.body.append(node);
  setTimeout(() => node.remove(), 3000);
}

let currentUser = null;
let firebaseAuth = null;

// Loads config; when Firebase is configured, blocks the page behind sign-in (Google or verified email).
export async function boot() {
  const config = await fetch('/api/config').then((r) => r.json());
  if (!config.auth.enabled) {
    setWho('demo mode, auth not set');
    return config;
  }
  const { initializeApp } = await import(`${FIREBASE}/firebase-app.js`);
  const authLib = await import(`${FIREBASE}/firebase-auth.js`);
  const fbApp = initializeApp({ apiKey: config.auth.apiKey, authDomain: config.auth.authDomain, projectId: config.auth.projectId });
  firebaseAuth = authLib.getAuth(fbApp);
  currentUser = await new Promise((resolve) => {
    const stop = authLib.onAuthStateChanged(firebaseAuth, (u) => {
      stop();
      resolve(u);
    });
  });
  if (currentUser && needsVerification(currentUser)) {
    await authLib.signOut(firebaseAuth);
    currentUser = null;
  }
  if (!currentUser) currentUser = await signInGate(authLib);
  setWho(currentUser.email ?? 'signed in', () => authLib.signOut(firebaseAuth).then(() => location.reload()));
  return config;
}

const PASSWORD_ERRORS = {
  'auth/invalid-credential': 'Wrong email or password',
  'auth/invalid-email': 'That email address is not valid',
  'auth/email-already-in-use': 'Account exists. Sign in instead',
  'auth/weak-password': 'Password needs at least 6 characters',
  'auth/popup-closed-by-user': 'Sign-in window was closed',
  'auth/too-many-requests': 'Too many attempts. Try again later',
};

// Email/password accounts must verify their address; the server rejects them otherwise.
const needsVerification = (user) => user.providerData.some((p) => p.providerId === 'password') && !user.emailVerified;

function signInGate(authLib) {
  const main = document.querySelector('main') ?? document.body;
  const saved = [...main.childNodes];
  return new Promise((resolve) => {
    const message = el('p', { class: 'muted', 'aria-live': 'polite' });
    const email = el('input', { type: 'email', autocomplete: 'username', placeholder: 'Email', 'aria-label': 'Email', required: true });
    const password = el('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Password, 6+ characters', 'aria-label': 'Password', required: true, minlength: '6' });
    const attempt = async (signIn) => {
      message.textContent = '';
      try {
        const { user } = await signIn();
        if (needsVerification(user)) {
          await authLib.sendEmailVerification(user);
          await authLib.signOut(firebaseAuth);
          message.textContent = `Verification email sent to ${user.email}. Open the link, then sign in.`;
          return;
        }
        main.replaceChildren(...saved);
        resolve(user);
      } catch (err) {
        message.textContent = PASSWORD_ERRORS[err.code] ?? `Sign-in failed (${err.code ?? err.message})`;
      }
    };
    const google = el('button', {
      type: 'button',
      class: 'btn primary',
      onclick: () => attempt(() => authLib.signInWithPopup(firebaseAuth, new authLib.GoogleAuthProvider())),
    }, 'Sign in with Google');
    const form = el('form', {
      class: 'gate-form',
      onsubmit: (e) => {
        e.preventDefault();
        attempt(() => authLib.signInWithEmailAndPassword(firebaseAuth, email.value, password.value));
      },
    },
    email,
    password,
    el('div', { class: 'actions' },
      el('button', { class: 'btn', type: 'submit' }, 'Sign in'),
      el('button', {
        class: 'btn',
        type: 'button',
        onclick: () => form.reportValidity() && attempt(() => authLib.createUserWithEmailAndPassword(firebaseAuth, email.value, password.value)),
      }, 'Create account'),
    ));
    main.replaceChildren(el('div', { class: 'gate card' },
      el('h2', {}, 'Sign in to Otter'),
      el('p', { class: 'muted' }, 'Staff accounts only.'),
      google,
      el('p', { class: 'muted' }, 'or with email'),
      form,
      message,
    ));
  });
}

function setWho(text, onSignOut) {
  const who = $('#who');
  if (!who) return;
  who.replaceChildren(text, onSignOut ? el('button', { class: 'btn small', onclick: onSignOut }, 'Sign out') : '');
}

async function token() {
  return currentUser ? currentUser.getIdToken() : null;
}

export async function api(path, body, method = body ? 'POST' : 'GET') {
  const headers = { 'content-type': 'application/json' };
  const t = await token();
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

// Live order events. On every (re)connect the page reloads a snapshot, so missed events never matter.
export function live(onEvent) {
  const badge = $('#conn');
  let delay = 1000;
  let ping;
  const setBadge = (online) => {
    if (!badge) return;
    badge.textContent = online ? 'online' : 'offline';
    badge.className = `badge ${online ? 'ok' : 'err'}`;
  };
  async function connect() {
    const t = await token();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/ws${t ? `?token=${encodeURIComponent(t)}` : ''}`);
    ws.onopen = () => {
      delay = 1000;
      setBadge(true);
      onEvent({ type: 'snapshot' });
      ping = setInterval(() => ws.send('ping'), 30000);
    };
    ws.onmessage = (m) => {
      if (m.data === 'pong') return;
      try {
        onEvent(JSON.parse(m.data));
      } catch {
        // Ignore malformed frames.
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      setBadge(false);
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10000);
    };
  }
  setBadge(false);
  connect();
}

// Short generated tones; browsers allow audio only after the first tap on the page.
let audio;
export function beep(freq = 880, ms = 150) {
  audio ??= new AudioContext();
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = freq;
  gain.gain.value = 0.15;
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + ms / 1000);
}
