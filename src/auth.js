// Firebase Authentication for the waiter app: the browser signs in with the Firebase SDK,
// the Worker verifies the ID token. Only waiter actions need it; kitchen and billing stay open.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { HttpError } from './orders.js';

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

// Placeholders copied from the example file count as "not set".
const isSet = (v) => typeof v === 'string' && v.trim() !== '' && !v.startsWith('your-');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);
export const isLocalHost = (hostname) => LOCAL_HOSTS.has(hostname) || String(hostname).endsWith('.localhost');

// Waiter sign-in is required on any public address, so a deploy without Firebase fails closed.
// Local runs (docker compose, wrangler dev) keep open demo mode, as the hackathon rules ask.
// REQUIRE_AUTH=true or false overrides the guess either way.
export function authRequired(env, hostname) {
  const flag = String(env.REQUIRE_AUTH ?? '').trim().toLowerCase();
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return !isLocalHost(hostname);
}

// Public web config only. The Firebase web API key is not a secret; it identifies the project.
export function authConfig(env, hostname) {
  const enabled = isSet(env.FIREBASE_PROJECT_ID) && isSet(env.FIREBASE_API_KEY) && isSet(env.FIREBASE_AUTH_DOMAIN);
  const required = authRequired(env, hostname);
  return enabled
    ? { enabled, required, apiKey: env.FIREBASE_API_KEY, authDomain: env.FIREBASE_AUTH_DOMAIN, projectId: env.FIREBASE_PROJECT_ID }
    : { enabled, required };
}

// Is this verified email allowed to use the waiter app?
// Empty list: nobody on a public deploy (fail closed); any account on a local run.
export function isAllowed(env, email, emailVerified, required) {
  const allowed = String(env.ALLOWED_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return !required;
  return Boolean(email && emailVerified && allowed.includes(email));
}

export async function verifyWaiter(env, token, hostname) {
  const config = authConfig(env, hostname);
  if (!config.enabled) {
    if (config.required) throw new HttpError(503, 'Sign-in is not set up on this server yet');
    return { uid: 'demo', email: null };
  }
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
  if (!isAllowed(env, email, payload.email_verified === true, config.required)) {
    throw new HttpError(403, 'This account is not on the waiter list. Ask the manager to add you');
  }
  return { uid: payload.sub, email };
}
