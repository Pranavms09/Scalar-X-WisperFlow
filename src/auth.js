// Firebase Authentication: the browser signs in with the Firebase SDK, the Worker verifies the ID token.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { HttpError } from './orders.js';

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

// Placeholders copied from the example file count as "not set".
export const isSet = (v) => typeof v === 'string' && v.trim() !== '' && !v.startsWith('your-');

const allowedEmails = (env) => String(env.ALLOWED_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

// Public web config only. The Firebase web API key is not a secret; it identifies the project.
// guests: anonymous demo sign-in works only while no allowlist is set (guests have no email).
export function authConfig(env) {
  const enabled = isSet(env.FIREBASE_PROJECT_ID) && isSet(env.FIREBASE_API_KEY) && isSet(env.FIREBASE_AUTH_DOMAIN);
  return enabled
    ? { enabled, apiKey: env.FIREBASE_API_KEY, authDomain: env.FIREBASE_AUTH_DOMAIN, projectId: env.FIREBASE_PROJECT_ID, guests: !allowedEmails(env).length }
    : { enabled };
}

export async function verifyUser(env, token) {
  if (!authConfig(env).enabled) return { uid: 'demo', email: null };
  if (!token) throw new HttpError(401, 'Sign in required');
  const projectId = env.FIREBASE_PROJECT_ID;
  let payload;
  try {
    ({ payload } = await jwtVerify(token, GOOGLE_KEYS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    }));
  } catch {
    throw new HttpError(401, 'Sign in again');
  }
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
  // Anyone can register an email/password account with someone else's address, so require verification.
  if (payload.firebase?.sign_in_provider === 'password' && payload.email_verified !== true) {
    throw new HttpError(403, 'Verify your email first');
  }
  const allowed = allowedEmails(env);
  if (allowed.length && !(email && payload.email_verified === true && allowed.includes(email))) {
    throw new HttpError(403, 'This account is not allowed');
  }
  return { uid: payload.sub, email, emailVerified: payload.email_verified === true };
}

// Optional waiter list (WAITER_EMAILS, comma-separated). Checked only on the waiter routes.
// Unset = any signed-in user may take orders (judges and demo users need no allowlist).
const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

// The list, or null when it is missing or any entry is not an email.
export function parseWaiterEmails(value) {
  if (!isSet(value)) return null;
  const list = value.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.length && list.every((e) => EMAIL.test(e)) ? list : null;
}

// Runs after verifyUser. Local demo mode (no Firebase config) keeps working without a list.
export function checkWaiter(env, user) {
  if (!authConfig(env).enabled || !isSet(env.WAITER_EMAILS)) return;
  // Set but malformed: block rather than guess what the manager meant.
  const list = parseWaiterEmails(env.WAITER_EMAILS);
  if (!list) throw new HttpError(503, 'Waiter list is not set up. Ask the manager');
  if (!(user.email && user.emailVerified && list.includes(user.email))) {
    throw new HttpError(403, 'This account is not on the waiter list. Ask the manager');
  }
}
