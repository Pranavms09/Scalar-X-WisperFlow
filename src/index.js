// Otter Worker: REST API under /api, WebSocket at /api/ws, static frontend from ./public (assets).
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { authConfig, verifyWaiter } from './auth.js';
import { parse, score } from './parser/index.js';
import { seedStatements, RESTAURANT } from './seed.js';
import * as orders from './orders.js';

export { OrderHub } from './hub.js';

const VERSION = '0.1.0';
const app = new Hono();
let seeded = false;

app.onError((err, c) => {
  if (err instanceof orders.HttpError) return c.json({ error: err.message }, err.status);
  console.error(JSON.stringify({ level: 'error', msg: err.message, method: c.req.method, path: c.req.path }));
  return c.json({ error: 'Something went wrong' }, 500);
});

const hostname = (c) => new URL(c.req.url).hostname;

app.get('/api/health', (c) => c.json({ ok: true, version: VERSION }));
app.get('/api/config', (c) => c.json({ auth: authConfig(c.env, hostname(c)), restaurant: RESTAURANT.name }));

// Firebase sign-in pages served from our own domain (authDomain = this host), so Google sign-in
// keeps working when browsers block third-party storage, including inside the Android app.
app.all('/__/auth/*', (c) => firebaseProxy(c));
app.all('/__/firebase/*', (c) => firebaseProxy(c));

async function firebaseProxy(c) {
  const project = c.env.FIREBASE_PROJECT_ID;
  if (!project || project.startsWith('your-')) return c.text('Sign-in is not set up', 404);
  const url = new URL(c.req.url);
  const target = `https://${project}.firebaseapp.com${url.pathname}${url.search}`;
  const headers = new Headers(c.req.raw.headers);
  headers.delete('host');
  const init = { method: c.req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(c.req.method)) init.body = await c.req.arrayBuffer();
  return fetch(target, init);
}

app.use('/api/*', bodyLimit({ maxSize: 100 * 1024, onError: (c) => c.json({ error: 'Request too large' }, 413) }));

// Seed the demo restaurant on the first API request.
app.use('/api/*', async (c, next) => {
  if (!seeded) {
    const exists = await c.env.DB.prepare('SELECT 1 FROM restaurants WHERE id = ?').bind(RESTAURANT.id).first();
    if (!exists) await c.env.DB.batch(seedStatements(c.env.DB));
    seeded = true;
  }
  await next();
});

// Waiter actions need a signed-in waiter (on public deploys); kitchen and billing stay open.
async function waiter(c, next) {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  c.set('user', await verifyWaiter(c.env, token, hostname(c)));
  await next();
}

const actor = (c) => c.get('user')?.email ?? c.get('user')?.uid ?? 'staff';
const hub = (env) => env.HUB.get(env.HUB.idFromName(`restaurant-${orders.RESTAURANT_ID}`));

async function publish(c, { type, order }) {
  try {
    await hub(c.env).fetch('https://hub/broadcast', { method: 'POST', body: JSON.stringify({ type, ts: new Date().toISOString(), data: order }) });
  } catch (err) {
    // The write is saved; screens catch up from a snapshot when they reconnect.
    console.error(JSON.stringify({ level: 'error', msg: 'broadcast failed', error: err.message }));
  }
  return c.json(order);
}

const idParam = (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id < 1) throw new orders.HttpError(400, 'Bad order id');
  return id;
};

app.get('/api/ws', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Expected WebSocket' }, 426);
  return hub(c.env).fetch(c.req.raw);
});

// Lets the waiter app check the account before showing the screen.
app.get('/api/me', waiter, (c) => c.json({ email: c.get('user').email }));

app.get('/api/menu', async (c) => c.json(await orders.loadMenu(c.env.DB)));
app.get('/api/tables', async (c) => c.json(await orders.listTables(c.env.DB)));
app.get('/api/orders', async (c) => c.json(await orders.activeOrders(c.env.DB)));
app.get('/api/orders/:id', async (c) => c.json(await orders.getOrder(c.env.DB, idParam(c))));

app.post('/api/parse', waiter, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const texts = [body.transcript, ...(Array.isArray(body.alternatives) ? body.alternatives : [])]
    .filter((t) => typeof t === 'string' && t.length <= 500)
    .slice(0, 3);
  if (!texts.length) throw new orders.HttpError(400, 'transcript is required');
  const menu = await orders.loadMenu(c.env.DB);
  const given = Number.isInteger(body.tableNumber) && body.tableNumber >= 1 && body.tableNumber <= 99 ? body.tableNumber : null;
  // The sentence may name the table, so find it first, then parse again with that table's open order.
  const tableNumber = parse(texts[0], { menu, tableNumber: given }).table;
  const open = tableNumber ? await orders.openOrderForTable(c.env.DB, tableNumber) : null;
  const ctx = { menu, tableNumber, openOrder: open && { id: open.id, lines: open.lines.filter((l) => l.status === 'active') } };
  const results = texts.map((t) => parse(t, ctx));
  const best = results.reduce((a, b) => (score(b) > score(a) ? b : a));
  return c.json({ ...best, openOrderId: open?.id ?? null });
});

app.post('/api/orders/confirm', waiter, async (c) => publish(c, await orders.confirmOrder(c.env.DB, await c.req.json(), actor(c))));

app.post('/api/orders/:id/changes', waiter, async (c) =>
  publish(c, await orders.applyChanges(c.env.DB, idParam(c), await c.req.json(), actor(c))));

app.post('/api/orders/:id/status', async (c) => {
  const { status } = await c.req.json();
  if (!['preparing', 'ready', 'served', 'cancelled'].includes(status)) throw new orders.HttpError(400, 'Bad status');
  return publish(c, await orders.setStatus(c.env.DB, idParam(c), status, actor(c)));
});

app.post('/api/orders/:id/pay', async (c) => publish(c, await orders.setStatus(c.env.DB, idParam(c), 'paid', actor(c))));

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

export default app;
