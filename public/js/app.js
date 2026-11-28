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
    alert: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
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

// Stable id for per-user browser settings (saved role). 'guest' when auth is off.
export const userId = () => currentUser?.uid ?? 'guest';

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
  // Unverified email accounts, and guest sessions left over from before an allowlist was set, start over.
  if (currentUser && (needsVerification(currentUser) || (currentUser.isAnonymous && !config.auth.guests))) {
    await authLib.signOut(firebaseAuth);
    currentUser = null;
  }
  if (!currentUser) currentUser = await signInGate(authLib, config.auth.guests);
  setWho(currentUser.isAnonymous ? 'demo guest' : (currentUser.email ?? 'signed in'), () => authLib.signOut(firebaseAuth).then(() => location.reload()));
  return config;
}

const PASSWORD_ERRORS = {
  'auth/invalid-credential': 'Wrong email or password',
  'auth/invalid-email': 'That email address is not valid',
  'auth/email-already-in-use': 'Account exists. Sign in instead',
  'auth/weak-password': 'Password needs at least 6 characters',
  'auth/popup-closed-by-user': 'Sign-in window was closed',
  'auth/too-many-requests': 'Too many attempts. Try again later',
  'auth/missing-email': 'Type your email first',
  // This site's domain is missing from Firebase Authentication > Settings > Authorized domains.
  'auth/unauthorized-domain': `Sign-in is not enabled for ${location.hostname} yet`,
  // Anonymous provider switched off in the Firebase console.
  'auth/admin-restricted-operation': 'Demo login is not enabled yet',
  'auth/operation-not-allowed': 'Demo login is not enabled yet',
};

// Email/password accounts must verify their address; the server rejects them otherwise.
const needsVerification = (user) => user.providerData.some((p) => p.providerId === 'password') && !user.emailVerified;

const GOOGLE_G = [
  ['#EA4335', 'M9 3.48c1.69 0 2.83.73 3.48 1.34l2.54-2.48C13.46.89 11.43 0 9 0 5.48 0 2.44 2.02.96 4.96l2.91 2.26C4.6 5.05 6.62 3.48 9 3.48z'],
  ['#4285F4', 'M17.64 9.2c0-.74-.06-1.28-.19-1.84H9v3.34h4.96c-.1.83-.64 2.08-1.84 2.92l2.84 2.2c1.7-1.57 2.68-3.88 2.68-6.62z'],
  ['#FBBC05', 'M3.88 10.78A5.54 5.54 0 0 1 3.58 9c0-.62.11-1.22.29-1.78L.96 4.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l2.92-2.26z'],
  ['#34A853', 'M9 18c2.43 0 4.47-.8 5.96-2.18l-2.84-2.2c-.76.53-1.78.9-3.12.9-2.38 0-4.4-1.57-5.12-3.74L.97 13.04C2.45 15.98 5.48 18 9 18z'],
];

function googleMark() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 18 18');
  svg.setAttribute('class', 'g-mark');
  svg.setAttribute('aria-hidden', 'true');
  for (const [fill, d] of GOOGLE_G) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// Full-screen overlay, independent of each page's layout. Layout follows the Stitch "Sign in" screen.
function signInGate(authLib, guests) {
  return new Promise((resolve) => {
    let creating = false;
    const title = el('h1', { id: 'gate-title' });
    const sub = el('p', { class: 'gate-sub' });
    const message = el('div', { class: 'gate-note', role: 'status', 'aria-live': 'polite' });
    const email = el('input', { id: 'gate-email', type: 'email', autocomplete: 'username', placeholder: 'ravi@demodhaba.in', required: true });
    const password = el('input', { id: 'gate-password', type: 'password', autocomplete: 'current-password', placeholder: 'At least 6 characters', required: true, minlength: '6' });
    const submit = el('button', { class: 'gate-btn primary', type: 'submit' });
    const note = (text, kind = '') => {
      message.className = `gate-note ${kind}`;
      message.replaceChildren(...(text ? [kind === 'error' ? icon('alert') : '', el('span', {}, text)] : []));
    };
    const buttons = () => [submit, google, demo, switchMode, forgot, reveal].filter(Boolean);
    const attempt = async (signIn) => {
      note('');
      buttons().forEach((b) => (b.disabled = true));
      try {
        const { user } = await signIn();
        if (needsVerification(user)) {
          await authLib.sendEmailVerification(user);
          await authLib.signOut(firebaseAuth);
          note(`We sent a link to ${user.email}. Open it, then sign in.`, 'info');
          return;
        }
        screen.remove();
        document.body.classList.remove('gate-open');
        resolve(user);
      } catch (err) {
        note(PASSWORD_ERRORS[err.code] ?? `Sign-in failed (${err.code ?? err.message})`, 'error');
      } finally {
        buttons().forEach((b) => (b.disabled = false));
      }
    };
    const google = el('button', {
      class: 'gate-btn google',
      type: 'button',
      onclick: () => attempt(() => authLib.signInWithPopup(firebaseAuth, new authLib.GoogleAuthProvider())),
    }, googleMark(), 'Continue with Google');
    // Firebase anonymous sign-in: judges get straight in, no account needed. Hidden once an email allowlist is set.
    const demo = guests && el('button', {
      class: 'gate-btn ghost',
      type: 'button',
      onclick: () => attempt(() => authLib.signInAnonymously(firebaseAuth)),
    }, 'Try the demo, no sign-up');
    const forgot = el('button', {
      class: 'gate-link',
      type: 'button',
      onclick: async () => {
        const address = email.value.trim();
        if (!address) {
          note('Type your email first, then tap Forgot password.', 'error');
          return email.focus();
        }
        try {
          await authLib.sendPasswordResetEmail(firebaseAuth, address);
          note(`If ${address} has an account, a reset link is on its way.`, 'info');
        } catch (err) {
          note(PASSWORD_ERRORS[err.code] ?? `Could not send reset link (${err.code ?? err.message})`, 'error');
        }
      },
    }, 'Forgot password?');
    const reveal = el('button', {
      class: 'gate-reveal',
      type: 'button',
      'aria-label': 'Show password',
      onclick: () => {
        const hidden = password.type === 'password';
        password.type = hidden ? 'text' : 'password';
        reveal.textContent = hidden ? 'Hide' : 'Show';
        reveal.setAttribute('aria-label', hidden ? 'Hide password' : 'Show password');
      },
    }, 'Show');
    const switchMode = el('button', { class: 'gate-btn ghost', type: 'button', onclick: () => setMode(!creating) });
    const setMode = (create) => {
      creating = create;
      title.replaceChildren(create ? 'Create your ' : 'Welcome back to ', el('em', {}, create ? 'staff account.' : 'service.'));
      sub.textContent = create ? 'Use your work email. We send a link to verify it.' : 'Use the account your manager added.';
      submit.textContent = create ? 'Create account' : 'Sign in';
      switchMode.textContent = create ? 'Back to sign in' : 'Create account';
      forgot.hidden = create;
      password.setAttribute('autocomplete', create ? 'new-password' : 'current-password');
      note('');
    };
    const form = el('form', {
      class: 'gate-form',
      onsubmit: (e) => {
        e.preventDefault();
        const action = creating ? authLib.createUserWithEmailAndPassword : authLib.signInWithEmailAndPassword;
        attempt(() => action(firebaseAuth, email.value.trim(), password.value));
      },
    },
    el('div', { class: 'gate-field' },
      el('label', { for: 'gate-email' }, 'Email'),
      email),
    el('div', { class: 'gate-field' },
      el('div', { class: 'gate-label-row' }, el('label', { for: 'gate-password' }, 'Password'), forgot),
      el('div', { class: 'gate-password' }, password, reveal)),
    submit,
    switchMode);
    const screen = el('div', { class: 'gate-screen', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gate-title' },
      el('aside', { class: 'gate-photo' },
        el('img', { src: '/img/kitchen.jpg', alt: '', width: '896', height: '1200' }),
        el('div', { class: 'gate-brand' },
          el('a', { class: 'gate-mark', href: '/' }, 'Otter'),
          el('p', { class: 'gate-quote' }, '"From table murmur to kitchen screen in one tap."'),
          el('p', { class: 'gate-tags' }, 'Hindi + English / Live kitchen + billing / Open source'),
        ),
      ),
      el('section', { class: 'gate-panel' },
        el('div', { class: 'gate-card' },
          el('p', { class: 'gate-eyebrow' }, 'Staff sign-in'),
          title,
          sub,
          google,
          demo,
          el('div', { class: 'gate-or' }, 'or'),
          message,
          form,
          el('p', { class: 'gate-fine' }, 'New accounts must verify their email first.'),
        ),
        el('p', { class: 'gate-foot' }, 'Secured by Firebase Authentication.'),
      ),
    );
    setMode(false);
    document.body.classList.add('gate-open');
    document.body.append(screen);
    google.focus();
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
    badge.textContent = online ? 'live' : 'offline';
    badge.className = `badge ${online ? 'ok' : 'err'}`;
  };
  async function connect() {
    const t = await token();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    // Token as a subprotocol, not in the URL, so it never lands in request logs.
    const ws = new WebSocket(`${proto}://${location.host}/api/ws`, t ? ['otter', t] : []);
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
