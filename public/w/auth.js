// Waiter sign-in for /w/ only (Google or email/password, plus Forgot password).
// Same Firebase project and SDK version as the website, but a separately named Firebase app,
// so it never touches the website's own sign-in. No anonymous "demo" sign-in here:
// any signed-in account takes orders unless the server sets a WAITER_EMAILS list.
import { el, icon } from '/w/lib.js';
import { apiUrl } from '/w/config.js';

const FIREBASE = 'https://www.gstatic.com/firebasejs/13.4.0';
const APP_NAME = 'otter-waiter';

let lib = null;
let auth = null;
let user = null;

export const getToken = async () => (user ? user.getIdToken() : null);

const ERRORS = {
  'auth/invalid-credential': 'Wrong email or password',
  'auth/invalid-email': 'That email address is not valid',
  'auth/email-already-in-use': 'Account exists. Sign in instead',
  'auth/weak-password': 'Password needs at least 6 characters',
  'auth/popup-closed-by-user': 'Sign-in window was closed',
  'auth/too-many-requests': 'Too many attempts. Try again later',
  'auth/unauthorized-domain': `Sign-in is not enabled for ${location.hostname} yet`,
  'auth/network-request-failed': 'No connection. Check the internet and try again',
  'auth/user-disabled': 'This account is turned off. Ask the manager',
};
const errorText = (err) => ERRORS[err?.code] ?? `Sign-in failed (${err?.code ?? err?.message ?? 'unknown'})`;

// Popups can be blocked (some phones, some in-app browsers); fall back to a full-page redirect.
const POPUP_FALLBACK = new Set(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported']);

// Email/password accounts must verify their address; the server rejects them otherwise.
const needsVerification = (u) => u.providerData.some((p) => p.providerId === 'password') && !u.emailVerified;

const firstUser = () => new Promise((resolve) => {
  const stop = lib.onAuthStateChanged(auth, (u) => {
    stop();
    resolve(u);
  });
});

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

// Asks the server whether this account may take orders. A body with no transcript passes the
// waiter check and is then rejected with 400 before any database work, so no extra backend
// route is needed.
async function checkAccess() {
  const token = await getToken();
  const res = await fetch(apiUrl('/api/parse'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
    body: '{}',
  });
  if (res.status === 400) return { ok: true };
  const data = await res.json().catch(() => ({}));
  return { ok: false, status: res.status, message: data.error ?? `Request failed (${res.status})` };
}

function gateShell(cardContent) {
  return el('div', { class: 'gate-screen', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gate-title' },
    el('aside', { class: 'gate-photo' },
      el('img', { src: '/img/kitchen.jpg', alt: '', width: '896', height: '1200' }),
      el('div', { class: 'gate-brand' },
        el('span', { class: 'gate-mark' }, 'Otter'),
        el('p', { class: 'gate-quote' }, '"From table murmur to kitchen screen in one tap."'),
        el('p', { class: 'gate-tags' }, 'Hindi + English / Live kitchen + billing / Open source'))),
    el('section', { class: 'gate-panel' },
      el('div', { class: 'gate-card' }, ...cardContent),
      el('p', { class: 'gate-foot' }, 'Secured by Firebase Authentication.')));
}

function signInCard(initialError) {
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
    if (initialError) note(errorText(initialError), 'error');

    const buttons = () => [submit, googleBtn, switchMode, forgot, reveal];

    const attempt = async (signInFn) => {
      note('');
      buttons().forEach((b) => (b.disabled = true));
      try {
        const result = await signInFn();
        if (!result) return; // redirect started; the page will reload
        if (needsVerification(result.user)) {
          await lib.sendEmailVerification(result.user);
          await lib.signOut(auth);
          note(`We sent a link to ${result.user.email}. Open it, then sign in.`, 'info');
          return;
        }
        screen.remove();
        document.body.classList.remove('gate-open', 'gated');
        resolve(result.user);
      } catch (err) {
        note(errorText(err), 'error');
      } finally {
        buttons().forEach((b) => (b.disabled = false));
      }
    };

    const google = async () => {
      const provider = new lib.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        return await lib.signInWithPopup(auth, provider);
      } catch (err) {
        if (!POPUP_FALLBACK.has(err.code)) throw err;
        await lib.signInWithRedirect(auth, provider);
        return null;
      }
    };

    const googleBtn = el('button', {
      class: 'gate-btn google',
      type: 'button',
      onclick: () => attempt(google),
    }, googleMark(), 'Continue with Google');

    const forgot = el('button', {
      class: 'gate-link',
      type: 'button',
      onclick: async () => {
        const address = email.value.trim();
        if (!address || !email.checkValidity()) {
          note('Type your email first, then tap Forgot password.', 'error');
          return email.focus();
        }
        try {
          await lib.sendPasswordResetEmail(auth, address);
          note(`If ${address} has an account, a reset link is on its way.`, 'info');
        } catch (err) {
          note(errorText(err), 'error');
        }
      },
    }, 'Forgot password?');

    const reveal = el('button', {
      class: 'gate-reveal',
      type: 'button',
      'aria-label': 'Show password',
      onclick: () => {
        const isHidden = password.type === 'password';
        password.type = isHidden ? 'text' : 'password';
        reveal.textContent = isHidden ? 'Hide' : 'Show';
        reveal.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
      },
    }, 'Show');

    const switchMode = el('button', {
      class: 'gate-btn ghost',
      type: 'button',
      onclick: () => setMode(!creating),
    });

    const setMode = (create) => {
      creating = create;
      title.replaceChildren(create ? 'Create your ' : 'Welcome back to ', el('em', {}, create ? 'waiter account.' : 'service.'));
      sub.textContent = create ? 'Use your work email. We send a link to verify it.' : 'Sign in with Google or your email to take orders.';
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
        const action = creating ? lib.createUserWithEmailAndPassword : lib.signInWithEmailAndPassword;
        attempt(() => action(auth, email.value.trim(), password.value));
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

    const screen = gateShell([
      el('p', { class: 'gate-eyebrow' }, 'Waiter sign-in'),
      title,
      sub,
      googleBtn,
      el('div', { class: 'gate-or' }, 'or'),
      message,
      form,
      el('p', { class: 'gate-fine' }, 'New accounts must verify their email first.'),
    ]);

    setMode(false);
    document.body.classList.add('gate-open', 'gated');
    document.body.append(screen);
    googleBtn.focus();
  });
}

// Resolves once a waiter may take orders. Never resolves while an access-denied screen is showing.
// Returns { demo: true } when the server has no Firebase config (local demo mode).
export async function signIn(_main, who) {
  const config = await fetch(apiUrl('/api/config')).then((r) => r.json());
  if (!config.auth.enabled) {
    who.textContent = 'demo mode, auth not set';
    return { demo: true };
  }
  const appLib = await import(`${FIREBASE}/firebase-app.js`);
  lib = await import(`${FIREBASE}/firebase-auth.js`);
  const app = appLib.getApps().find((a) => a.name === APP_NAME)
    ?? appLib.initializeApp({ apiKey: config.auth.apiKey, authDomain: config.auth.authDomain, projectId: config.auth.projectId }, APP_NAME);
  auth = lib.getAuth(app);

  // Finishes a Google redirect sign-in, if one was started; its error shows on the card.
  let redirectError = null;
  await lib.getRedirectResult(auth).catch((err) => (redirectError = err));
  user = await firstUser();
  if (user && needsVerification(user)) {
    await lib.signOut(auth);
    user = null;
  }
  if (!user) user = await signInCard(redirectError);

  const signOut = () => lib.signOut(auth).then(() => location.reload());
  const access = await checkAccess();
  if (!access.ok) {
    document.body.classList.add('gate-open', 'gated');
    document.body.append(gateShell([
      el('p', { class: 'gate-eyebrow' }, 'Waiter sign-in'),
      el('h1', { id: 'gate-title' }, access.status === 401 ? 'Please sign in ' : 'No ', el('em', {}, access.status === 401 ? 'again.' : 'access.')),
      el('p', { class: 'gate-sub' }, access.message),
      el('div', { class: 'gate-note error', role: 'alert' }, icon('alert'), el('span', {}, `Signed in as ${user.email ?? 'unknown'}.`)),
      el('button', { class: 'gate-btn primary', type: 'button', onclick: signOut }, 'Sign out'),
    ]));
    return new Promise(() => {});
  }

  document.body.classList.remove('gate-open', 'gated');
  who.replaceChildren(user.email ?? 'signed in', el('button', { class: 'btn small', type: 'button', onclick: signOut }, 'Sign out'));
  return { demo: false, email: user.email };
}
