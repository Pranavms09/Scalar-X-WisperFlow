// End-to-end smoke test against a running server (auth off). Usage: BASE=http://localhost:3000 node tests/smoke.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const call = async (path, body) => {
  const res = await fetch(BASE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  assert.ok(res.ok, `${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
};

assert.equal((await call('/api/health')).ok, true);
const page = await fetch(BASE + '/').then((r) => r.text());
assert.match(page, /Otter/);

const events = [];
const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/api/ws');
ws.onmessage = (m) => events.push(JSON.parse(m.data));
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

const table = 11;
const open = (await call('/api/tables')).find((t) => t.number === table);
if (open.orderId) await call(`/api/orders/${open.orderId}/pay`, {});

const parsed = await call('/api/parse', { transcript: `table ${table} ek paneer tikka masala kam teekha char roti` });
assert.equal(parsed.table, table);
assert.equal(parsed.lines.length, 2);

const clientOrderId = crypto.randomUUID();
const body = { clientOrderId, tableNumber: table, source: 'demo', lines: parsed.lines };
const order = await call('/api/orders/confirm', body);
assert.equal(order.totalPaise, 22000 + 4 * 1500);
const again = await call('/api/orders/confirm', body);
assert.equal(again.id, order.id, 'same clientOrderId must not duplicate');

const fix = await call('/api/parse', { transcript: 'roti cancel karo', tableNumber: table });
assert.equal(fix.intent, 'remove');
const changed = await call(`/api/orders/${order.id}/changes`, { clientChangeId: crypto.randomUUID(), ops: fix.ops });
assert.equal(changed.totalPaise, 22000);

// Each "add more" round is its own line; a spoken quantity sets the dish's total across all of them.
const roti = (n) => call('/api/orders/confirm', { clientOrderId: crypto.randomUUID(), tableNumber: table, source: 'demo', lines: [{ menuItemId: 15, quantity: n, modifiers: [] }] });
await roti(4);
await roti(2);
const qty = await call('/api/parse', { transcript: 'roti teen kar do', tableNumber: table });
assert.equal(qty.intent, 'set_qty');
const fixed = await call(`/api/orders/${order.id}/changes`, { clientChangeId: crypto.randomUUID(), ops: qty.ops });
const rotiQty = fixed.lines.filter((l) => l.menuItemId === 15 && l.status === 'active').reduce((n, l) => n + l.quantity, 0);
assert.equal(rotiQty, 3);
assert.equal(fixed.totalPaise, 22000 + 3 * 1500);

// A change for a dish not on the order must fail loudly, and a non-JSON body is a 400, not a 500.
const post = (path, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
const missing = await post(`/api/orders/${order.id}/changes`, JSON.stringify({ clientChangeId: crypto.randomUUID(), ops: [{ op: 'remove', menuItemId: 24 }] }));
assert.equal(missing.status, 409);
assert.equal((await post('/api/orders/confirm', 'not json')).status, 400);

await call(`/api/orders/${order.id}/status`, { status: 'ready' });
const paid = await call(`/api/orders/${order.id}/pay`, {});
assert.equal(paid.status, 'paid');

await new Promise((r) => setTimeout(r, 500));
const types = events.map((e) => e.type);
for (const t of ['hello', 'order.created', 'order.updated', 'order.status', 'order.paid']) assert.ok(types.includes(t), `missing ${t} in ${types}`);
ws.close();
console.log('smoke ok:', types.join(', '));
