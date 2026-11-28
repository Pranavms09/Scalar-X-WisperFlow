// Waiter routes: real Firebase-style tokens, signed with a test key and verified by the server's
// own jose code against a stand-in for Google's key endpoint. Kitchen and billing must not change.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { SignJWT, generateKeyPair, exportJWK } from 'jose';
import { parseWaiterEmails } from '../src/auth.js';

// src/index.js imports the Durable Object, which needs the Workers runtime; stub that one module.
const hook = `export async function resolve(spec, ctx, next) {
  if (spec === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true };
  return next(spec, ctx);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
const { default: app } = await import('../src/index.js');

const PROJECT = 'otter-test';
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const FIREBASE = { FIREBASE_API_KEY: 'key', FIREBASE_AUTH_DOMAIN: 'otter-test.firebaseapp.com', FIREBASE_PROJECT_ID: PROJECT };
const WAITERS = { ...FIREBASE, WAITER_EMAILS: 'Asha@Example.com, ravi@example.com' };

let google; // the "real" signing key, published at KEYS_URL
let attacker; // a key Google never published
const realFetch = globalThis.fetch;

before(async () => {
  google = await generateKeyPair('RS256');
  attacker = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(google.publicKey)), kid: 'google-1', alg: 'RS256', use: 'sig' };
  globalThis.fetch = async (url, init) => {
    if (String(url) === KEYS_URL) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } });
    return realFetch(url, init);
  };
});
after(() => {
  globalThis.fetch = realFetch;
});

// A Firebase ID token. Override any claim, the key, or the key id.
async function token({ key, kid = 'google-1', ...claims } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = {
    email: 'asha@example.com',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...claims,
  };
  return new SignJWT(body)
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuer(claims.iss ?? `https://securetoken.google.com/${PROJECT}`)
    .setAudience(claims.aud ?? PROJECT)
    .setSubject('uid-123')
    .setIssuedAt(claims.iat ?? now - 60)
    .setExpirationTime(claims.exp ?? now + 3600)
    .sign((key ?? google).privateKey);
}

// Enough of D1 for the first-request seed checks; deeper queries are not needed here.
const stmt = { first: async () => ({ ok: 1 }) };
const fakeDb = { prepare: () => ({ ...stmt, bind: () => stmt }), batch: async () => [] };
const call = (path, env, { tok, body, method = body ? 'POST' : 'GET' } = {}) => app.fetch(new Request(`https://otter.example.dev${path}`, {
  method,
  headers: { 'content-type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}), { DB: fakeDb, ...env });

// Each waiter route with a body that passes the guard and then fails validation with 400,
// so 400 means "allowed through the waiter check" and nothing is written.
const WAITER_ROUTES = [
  ['/api/parse', {}], // same probe body the waiter app uses to check access
  ['/api/orders/confirm', {}],
  ['/api/orders/1/changes', {}],
];
const statuses = async (env, tok) => Promise.all(WAITER_ROUTES.map(async ([path, body]) => (await call(path, env, { tok, body })).status));

test('WAITER_EMAILS parsing fails closed on missing, placeholder or bad entries', () => {
  assert.equal(parseWaiterEmails(undefined), null);
  assert.equal(parseWaiterEmails(''), null);
  assert.equal(parseWaiterEmails('your-waiter-emails'), null);
  assert.equal(parseWaiterEmails('asha@example.com, not-an-email'), null);
  assert.equal(parseWaiterEmails('asha@example.com,ravi'), null);
  assert.deepEqual(parseWaiterEmails(' Asha@Example.com ,ravi@example.com,'), ['asha@example.com', 'ravi@example.com']);
});

test('listed, verified waiter passes all three waiter routes', async () => {
  assert.deepEqual(await statuses(WAITERS, await token()), [400, 400, 400]);
  // Case does not matter.
  assert.deepEqual(await statuses(WAITERS, await token({ email: 'RAVI@example.com' })), [400, 400, 400]);
});

test('bad or missing tokens are rejected (signature, expiry, project)', async () => {
  assert.deepEqual(await statuses(WAITERS, null), [401, 401, 401]);
  assert.deepEqual(await statuses(WAITERS, await token({ key: attacker })), [401, 401, 401]);
  assert.deepEqual(await statuses(WAITERS, await token({ key: attacker, kid: 'attacker-1' })), [401, 401, 401]);
  const now = Math.floor(Date.now() / 1000);
  assert.deepEqual(await statuses(WAITERS, await token({ iat: now - 7200, exp: now - 3600 })), [401, 401, 401]);
  assert.deepEqual(await statuses(WAITERS, await token({ aud: 'some-other-project' })), [401, 401, 401]);
  assert.deepEqual(await statuses(WAITERS, await token({ iss: 'https://securetoken.google.com/some-other-project' })), [401, 401, 401]);
  assert.deepEqual(await statuses(WAITERS, 'not-a-token'), [401, 401, 401]);
});

test('signed-in accounts that are not waiters are refused', async () => {
  assert.deepEqual(await statuses(WAITERS, await token({ email: 'cook@example.com' })), [403, 403, 403]);
  assert.deepEqual(await statuses(WAITERS, await token({ email_verified: false })), [403, 403, 403]);
  assert.deepEqual(await statuses(WAITERS, await token({ email: undefined, email_verified: false, firebase: { sign_in_provider: 'anonymous' } })), [403, 403, 403]);
  assert.deepEqual(await statuses(WAITERS, await token({ email_verified: false, firebase: { sign_in_provider: 'password' } })), [403, 403, 403]);
});

test('no WAITER_EMAILS: any signed-in user takes orders; a malformed list still blocks', async () => {
  const tok = await token({ email: 'judge@anywhere.com' });
  assert.deepEqual(await statuses(FIREBASE, tok), [400, 400, 400]);
  assert.deepEqual(await statuses({ ...FIREBASE, WAITER_EMAILS: '' }, tok), [400, 400, 400]);
  assert.deepEqual(await statuses({ ...FIREBASE, WAITER_EMAILS: 'asha@example.com,oops' }, tok), [503, 503, 503]);
  // Still needs a real sign-in.
  assert.deepEqual(await statuses(FIREBASE), [401, 401, 401]);
});

test('existing ALLOWED_EMAILS rule still applies on top', async () => {
  const env = { ...WAITERS, ALLOWED_EMAILS: 'manager@example.com' };
  assert.deepEqual(await statuses(env, await token()), [403, 403, 403]);
});

test('kitchen, billing and reads are unchanged: sign-in needed, no waiter list', async () => {
  const cook = await token({ email: 'cook@example.com' });
  for (const [path, body] of [['/api/orders/1/status', { status: 'ready' }], ['/api/orders/1/pay', {}], ['/api/tables'], ['/api/menu'], ['/api/orders']]) {
    // Without a token: the existing 401, exactly as before.
    assert.equal((await call(path, WAITERS, { body })).status, 401, `${path} without token`);
    // A signed-in non-waiter is not stopped by the waiter list (the fake DB then fails deeper).
    const res = await call(path, WAITERS, { tok: cook, body });
    assert.ok(![401, 403, 503].includes(res.status), `${path} answered ${res.status}`);
  }
});

test('local demo mode (no Firebase config) keeps working without a waiter list', async () => {
  assert.deepEqual(await statuses({}, null), [400, 400, 400]);
});
