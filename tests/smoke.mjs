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

await call(`/api/orders/${order.id}/status`, { status: 'ready' });
const paid = await call(`/api/orders/${order.id}/pay`, {});
assert.equal(paid.status, 'paid');

await new Promise((r) => setTimeout(r, 500));
const types = events.map((e) => e.type);
for (const t of ['hello', 'order.created', 'order.updated', 'order.status', 'order.paid']) assert.ok(types.includes(t), `missing ${t} in ${types}`);
ws.close();
console.log('smoke ok:', types.join(', '));
