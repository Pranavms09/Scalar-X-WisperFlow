// Waiter sign-in: when it is required, who is allowed, and which routes it guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { authRequired, authConfig, isAllowed } from '../src/auth.js';

// src/index.js imports the Durable Object, which needs the Workers runtime; stub that one module.
const hook = `export async function resolve(spec, ctx, next) {
  if (spec === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true };
  return next(spec, ctx);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
const { default: app } = await import('../src/index.js');

const FIREBASE = { FIREBASE_API_KEY: 'key', FIREBASE_AUTH_DOMAIN: 'otter.example.dev', FIREBASE_PROJECT_ID: 'proj' };
// Enough of D1 for the first-request seed check; real order queries are not reached in these tests.
const fakeDb = { prepare: () => ({ bind: () => ({ first: async () => ({ ok: 1 }) }) }) };
const call = (url, env, init = {}) => app.fetch(new Request(url, init), { DB: fakeDb, ...env });
const post = (url, env, body = {}) => call(url, env, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const PUBLIC = 'https://otter.myotter.workers.dev';
const LOCAL = 'http://localhost:3000';

test('sign-in is required on public hosts, not on local ones', () => {
  assert.equal(authRequired({}, 'otter.myotter.workers.dev'), true);
  assert.equal(authRequired({}, 'localhost'), false);
  assert.equal(authRequired({}, '127.0.0.1'), false);
  assert.equal(authRequired({ REQUIRE_AUTH: 'true' }, 'localhost'), true);
  assert.equal(authRequired({ REQUIRE_AUTH: 'false' }, 'otter.myotter.workers.dev'), false);
});

test('placeholder Firebase values count as not set', () => {
  assert.equal(authConfig({ ...FIREBASE, FIREBASE_API_KEY: 'your-firebase-web-api-key' }, 'localhost').enabled, false);
  assert.equal(authConfig(FIREBASE, 'localhost').enabled, true);
});

test('waiter list: fail closed in production, verified emails only', () => {
  assert.equal(isAllowed({}, 'a@x.com', true, true), false);
  assert.equal(isAllowed({}, 'a@x.com', true, false), true);
  const env = { ALLOWED_EMAILS: ' Asha@X.com , b@x.com' };
  assert.equal(isAllowed(env, 'asha@x.com', true, true), true);
  assert.equal(isAllowed(env, 'asha@x.com', false, true), false);
  assert.equal(isAllowed(env, 'c@x.com', true, true), false);
});

test('public deploy without Firebase: waiter actions refuse, config says so', async () => {
  const config = await (await call(`${PUBLIC}/api/config`, {})).json();
  assert.deepEqual(config.auth, { enabled: false, required: true });
  assert.equal((await post(`${PUBLIC}/api/parse`, {}, { transcript: 'ek roti' })).status, 503);
  assert.equal((await post(`${PUBLIC}/api/orders/confirm`, {})).status, 503);
  assert.equal((await post(`${PUBLIC}/api/orders/1/changes`, {})).status, 503);
  assert.equal((await call(`${PUBLIC}/api/me`, {})).status, 503);
});

test('public deploy with Firebase: waiter actions need a valid token', async () => {
  for (const path of ['/api/parse', '/api/orders/confirm', '/api/orders/1/changes']) {
    assert.equal((await post(`${PUBLIC}${path}`, FIREBASE)).status, 401, path);
  }
  const bad = await call(`${PUBLIC}/api/me`, FIREBASE, { headers: { Authorization: 'Bearer not-a-token' } });
  assert.equal(bad.status, 401);
});

test('kitchen and billing actions stay open (no sign-in check)', async () => {
  for (const [path, body] of [['/api/orders/1/status', { status: 'ready' }], ['/api/orders/1/pay', {}]]) {
    const res = await post(`${PUBLIC}${path}`, FIREBASE, body);
    assert.ok(![401, 403, 503].includes(res.status), `${path} answered ${res.status}`);
  }
});

test('local run keeps open demo mode for the waiter', async () => {
  const res = await call(`${LOCAL}/api/me`, {});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { email: null });
});

test('Firebase sign-in pages are forwarded from our own domain', async () => {
  const realFetch = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), host: init.headers.get('host') };
    return new Response('handler page');
  };
  try {
    const res = await call(`${PUBLIC}/__/auth/handler?apiKey=k`, FIREBASE);
    assert.equal(await res.text(), 'handler page');
    assert.equal(seen.url, 'https://proj.firebaseapp.com/__/auth/handler?apiKey=k');
    assert.equal(seen.host, null);
    assert.equal((await call(`${PUBLIC}/__/auth/handler`, {})).status, 404);
  } finally {
    globalThis.fetch = realFetch;
  }
});
