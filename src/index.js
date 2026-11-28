// Otter Worker: REST API under /api, WebSocket at /api/ws, static frontend from ./public (assets).
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { authConfig, verifyUser, checkWaiter } from './auth.js';
import { parse, score } from './parser/index.js';
import { seedStatements, demoOrderStatements, RESTAURANT } from './seed.js';
import * as orders from './orders.js';
import { review, reviewEnabled } from './review.js';

export { OrderHub } from './hub.js';

const VERSION = '0.1.0';
const app = new Hono();
let seeded = false;

app.onError((err, c) => {
  if (err instanceof orders.HttpError) return c.json({ error: err.message }, err.status);
  // c.req.json() on a body that is not JSON.
  if (err instanceof SyntaxError) return c.json({ error: 'Body must be JSON' }, 400);
  console.error(JSON.stringify({ level: 'error', msg: err.message, method: c.req.method, path: c.req.path }));
  return c.json({ error: 'Something went wrong' }, 500);
});

app.get('/api/health', (c) => c.json({ ok: true, version: VERSION }));
app.get('/api/config', (c) => c.json({ auth: authConfig(c.env), restaurant: RESTAURANT.name, review: reviewEnabled(c.env) }));

const tooLarge = (c) => c.json({ error: 'Request too large' }, 413);
const smallBody = bodyLimit({ maxSize: 100 * 1024, onError: tooLarge });
// The Gemini check carries a short voice clip, so it gets a larger cap.
const reviewBody = bodyLimit({ maxSize: 1024 * 1024, onError: tooLarge });
app.use('/api/*', (c, next) => (c.req.path === '/api/review' ? reviewBody : smallBody)(c, next));

// Everything below needs a signed-in user when Firebase is configured.
app.use('/api/*', async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  // Browsers cannot set headers on a WebSocket; the socket sends the token as a subprotocol: "otter, <token>".
  // Not in the URL, because request URLs end up in logs.
  const [proto, wsToken] = (c.req.header('Sec-WebSocket-Protocol') ?? '').split(',').map((p) => p.trim());
  const token = header.startsWith('Bearer ') ? header.slice(7) : proto === 'otter' ? wsToken : undefined;
  c.set('user', await verifyUser(c.env, token));
  if (!seeded) {
    const exists = await c.env.DB.prepare('SELECT 1 FROM restaurants WHERE id = ?').bind(RESTAURANT.id).first();
    if (!exists) await c.env.DB.batch(seedStatements(c.env.DB));
    // Idempotent per seed key, so it is safe on a database that already has orders.
    await c.env.DB.batch(demoOrderStatements(c.env.DB));
    seeded = true;
  }
  await next();
});

// Waiter actions also need the signed-in account on WAITER_EMAILS when that list is set. Other routes are unchanged.
const waiterOnly = async (c, next) => {
  checkWaiter(c.env, c.get('user'));
  await next();
};

const actor = (c) => c.get('user').email ?? c.get('user').uid;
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

app.get('/api/menu', async (c) => c.json(await orders.loadMenu(c.env.DB)));
app.get('/api/tables', async (c) => c.json(await orders.listTables(c.env.DB)));
app.get('/api/orders', async (c) => c.json(await orders.activeOrders(c.env.DB)));
app.get('/api/orders/:id', async (c) => c.json(await orders.getOrder(c.env.DB, idParam(c))));

app.post('/api/parse', waiterOnly, async (c) => {
  const body = (await c.req.json().catch(() => null)) ?? {};
  const texts = [body.transcript, ...(Array.isArray(body.alternatives) ? body.alternatives : [])]
    .filter((t) => typeof t === 'string' && t.length <= 500)
    .slice(0, 3);
  if (!texts.length) throw new orders.HttpError(400, 'transcript is required');
  const menu = await orders.loadMenu(c.env.DB);
  const given = Number.isInteger(body.tableNumber) && body.tableNumber >= 1 && body.tableNumber <= 99 ? body.tableNumber : null;
  // The sentence may name the table, so find it first, then parse again with that table's open order.
  // Empty menu: the table step needs no dishes, and this skips the costly fuzzy dish search.
  const tableNumber = parse(texts[0], { menu: [], tableNumber: given }).table;
  const open = tableNumber ? await orders.openOrderForTable(c.env.DB, tableNumber) : null;
  const ctx = { menu, tableNumber, openOrder: open && { id: open.id, lines: open.lines.filter((l) => l.status === 'active') } };
  const results = texts.map((t) => parse(t, ctx));
  const best = results.reduce((a, b) => (score(b) > score(a) ? b : a));
  return c.json({ ...best, openOrderId: open?.id ?? null });
});

app.post('/api/review', waiterOnly, async (c) => c.json(await review(c.env, await orders.loadMenu(c.env.DB), await c.req.json())));

app.post('/api/orders/confirm', waiterOnly, async (c) => publish(c, await orders.confirmOrder(c.env.DB, await c.req.json(), actor(c))));

app.post('/api/orders/:id/changes', waiterOnly, async (c) =>
  publish(c, await orders.applyChanges(c.env.DB, idParam(c), await c.req.json(), actor(c))));

app.post('/api/orders/:id/status', async (c) => {
  const { status } = (await c.req.json()) ?? {};
  if (!['preparing', 'ready', 'served', 'cancelled'].includes(status)) throw new orders.HttpError(400, 'Bad status');
  return publish(c, await orders.setStatus(c.env.DB, idParam(c), status, actor(c)));
});

app.post('/api/orders/:id/pay', async (c) => publish(c, await orders.setStatus(c.env.DB, idParam(c), 'paid', actor(c))));

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

export default app;
