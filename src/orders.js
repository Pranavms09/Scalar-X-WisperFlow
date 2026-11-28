// Order service on D1. Every write is one atomic D1 batch that also records an order_events row.
import { MODIFIERS } from './parser/lexicon.js';
import { RESTAURANT } from './seed.js';

export const RESTAURANT_ID = RESTAURANT.id; // shortcut: single restaurant; add per-user restaurant lookup for multi-tenant
const ALLOWED_MODS = new Set(Object.keys(MODIFIERS));
const OPEN = "status NOT IN ('paid','cancelled')";
// True only if this batch's guarded orders UPDATE (which sets updated_at = ts) won; params: order id, ts.
const FRESH = 'EXISTS (SELECT 1 FROM orders WHERE id = ? AND updated_at = ?)';
const NEXT_STATUS = {
  sent: ['preparing', 'ready', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: ['cancelled'],
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const now = () => new Date().toISOString();
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isClientId = (v) => typeof v === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(v);

export async function loadMenu(db) {
  const [items, aliases, names] = await db.batch([
    db.prepare('SELECT id, name, category, price_paise, is_veg, is_available FROM menu_items WHERE restaurant_id = ? ORDER BY id').bind(RESTAURANT_ID),
    db.prepare('SELECT a.menu_item_id, a.alias FROM menu_aliases a JOIN menu_items m ON m.id = a.menu_item_id WHERE m.restaurant_id = ?').bind(RESTAURANT_ID),
    db.prepare('SELECT t.menu_item_id, t.lang, t.name FROM menu_translations t JOIN menu_items m ON m.id = t.menu_item_id WHERE m.restaurant_id = ?').bind(RESTAURANT_ID),
  ]);
  const menu = items.results.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    pricePaise: r.price_paise,
    isVeg: r.is_veg === 1,
    isAvailable: r.is_available === 1,
    names: {},
    aliases: [],
  }));
  const byId = new Map(menu.map((m) => [m.id, m]));
  aliases.results.forEach((a) => byId.get(a.menu_item_id)?.aliases.push(a.alias));
  names.results.forEach((t) => {
    const item = byId.get(t.menu_item_id);
    if (item) item.names[t.lang] = t.name;
  });
  return menu;
}

export async function listTables(db) {
  const { results } = await db
    .prepare(`SELECT t.number, o.id AS order_id, o.status,
      (SELECT COALESCE(SUM(i.quantity * i.price_paise), 0) FROM order_items i WHERE i.order_id = o.id AND i.status = 'active') AS total_paise
      FROM dining_tables t
      LEFT JOIN orders o ON o.table_id = t.id AND o.${OPEN}
      WHERE t.restaurant_id = ? ORDER BY t.number`)
    .bind(RESTAURANT_ID)
    .all();
  return results.map((r) => ({ number: r.number, orderId: r.order_id, status: r.status ?? 'free', totalPaise: r.order_id ? r.total_paise : 0 }));
}

async function fetchOrders(db, where, params) {
  const { results: orders } = await db
    .prepare(`SELECT o.id, o.status, o.source, o.sent_at, o.ready_at, o.updated_at, t.number AS table_number
      FROM orders o JOIN dining_tables t ON t.id = o.table_id
      WHERE o.restaurant_id = ? AND ${where} ORDER BY o.sent_at`)
    .bind(RESTAURANT_ID, ...params)
    .all();
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const { results: items } = await db
    .prepare(`SELECT i.id, i.order_id, i.menu_item_id, i.quantity, i.modifiers, i.price_paise, i.status, i.changed_at, m.name
      FROM order_items i JOIN menu_items m ON m.id = i.menu_item_id
      WHERE i.order_id IN (${ids.map(() => '?').join(',')}) ORDER BY i.id`)
    .bind(...ids)
    .all();
  return orders.map((o) => {
    const lines = items
      .filter((i) => i.order_id === o.id)
      .map((i) => ({
        id: i.id,
        menuItemId: i.menu_item_id,
        name: i.name,
        quantity: i.quantity,
        modifiers: JSON.parse(i.modifiers),
        pricePaise: i.price_paise,
        status: i.status,
        changed: Boolean(i.changed_at),
      }));
    const totalPaise = lines.filter((l) => l.status === 'active').reduce((sum, l) => sum + l.quantity * l.pricePaise, 0);
    return {
      id: o.id,
      tableNumber: o.table_number,
      status: o.status,
      source: o.source,
      sentAt: o.sent_at,
      readyAt: o.ready_at,
      updatedAt: o.updated_at,
      lines,
      totalPaise,
    };
  });
}

export async function getOrder(db, id) {
  const [order] = await fetchOrders(db, 'o.id = ?', [id]);
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

export const activeOrders = (db) => fetchOrders(db, `o.${OPEN}`, []);

export async function openOrderForTable(db, tableNumber) {
  const [order] = await fetchOrders(db, `t.number = ? AND o.${OPEN}`, [tableNumber]);
  return order ?? null;
}

async function eventOrderId(db, clientChangeId) {
  const row = await db.prepare('SELECT order_id FROM order_events WHERE client_change_id = ?').bind(clientChangeId).first();
  return row?.order_id ?? null;
}

async function checkedLines(db, lines) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 30) throw new HttpError(400, 'lines must have 1 to 30 items');
  const menu = new Map((await loadMenu(db)).map((m) => [m.id, m]));
  return lines.map((l) => {
    const item = menu.get(l?.menuItemId);
    if (!item || !item.isAvailable) throw new HttpError(400, 'Dish is not on the menu');
    if (!isInt(l.quantity, 1, 50)) throw new HttpError(400, 'quantity must be 1 to 50');
    const modifiers = l.modifiers ?? [];
    if (!Array.isArray(modifiers) || !modifiers.every((m) => ALLOWED_MODS.has(m))) throw new HttpError(400, 'Unknown modifier');
    return { menuItemId: item.id, quantity: l.quantity, modifiers: [...new Set(modifiers)], pricePaise: item.pricePaise };
  });
}

// fresh = [order id, ts]: insert only if the guarded orders UPDATE in the same batch won.
const insertItem = (db, orderSql, orderParam, l, changedAt, fresh = null) =>
  db
    .prepare(`INSERT INTO order_items (order_id, menu_item_id, quantity, modifiers, price_paise, changed_at) SELECT ${orderSql}, ?, ?, ?, ?, ?${fresh ? ` WHERE ${FRESH}` : ''}`)
    .bind(...orderParam, l.menuItemId, l.quantity, JSON.stringify(l.modifiers), l.pricePaise, changedAt, ...(fresh ?? []));

// Create the table's open order, or append to it. Same clientOrderId twice returns the same order.
export async function confirmOrder(db, body, actor) {
  const { clientOrderId, tableNumber } = body ?? {};
  const source = ['voice', 'typed', 'demo'].includes(body?.source) ? body.source : 'voice';
  if (!isClientId(clientOrderId)) throw new HttpError(400, 'clientOrderId is required');
  if (!isInt(tableNumber, 1, 99)) throw new HttpError(400, 'tableNumber must be 1 to 99');
  const done = await eventOrderId(db, clientOrderId);
  if (done) return { type: 'order.updated', order: await getOrder(db, done) };

  const lines = await checkedLines(db, body.lines);
  const table = await db.prepare('SELECT id FROM dining_tables WHERE restaurant_id = ? AND number = ?').bind(RESTAURANT_ID, tableNumber).first();
  if (!table) throw new HttpError(400, 'No such table');
  const open = await db.prepare(`SELECT id, status FROM orders WHERE table_id = ? AND ${OPEN}`).bind(table.id).first();
  const payload = JSON.stringify({ lines });
  const ts = now();

  try {
    if (!open) {
      const byClient = ['(SELECT id FROM orders WHERE client_order_id = ?)', [clientOrderId]];
      await db.batch([
        db.prepare('INSERT INTO orders (restaurant_id, table_id, client_order_id, source, created_by) VALUES (?, ?, ?, ?, ?)')
          .bind(RESTAURANT_ID, table.id, clientOrderId, source, actor),
        ...lines.map((l) => insertItem(db, byClient[0], byClient[1], l, null)),
        db.prepare(`INSERT INTO order_events (order_id, client_change_id, type, payload, actor) SELECT ${byClient[0]}, ?, 'created', ?, ?`)
          .bind(clientOrderId, clientOrderId, payload, actor),
      ]);
      const created = await db.prepare('SELECT id FROM orders WHERE client_order_id = ?').bind(clientOrderId).first();
      return { type: 'order.created', order: await getOrder(db, created.id) };
    }
    const reopen = ['ready', 'served'].includes(open.status);
    // Guarded on the status we read, so an order paid meanwhile is never reopened or appended to.
    const [update] = await db.batch([
      db.prepare(`UPDATE orders SET updated_at = ?${reopen ? ", status = 'sent', ready_at = NULL" : ''} WHERE id = ? AND status = ?`).bind(ts, open.id, open.status),
      ...lines.map((l) => insertItem(db, '?', [open.id], l, ts, [open.id, ts])),
      db.prepare(`INSERT INTO order_events (order_id, client_change_id, type, payload, actor) SELECT ?, ?, 'items_added', ?, ? WHERE ${FRESH}`)
        .bind(open.id, clientOrderId, payload, actor, open.id, ts),
    ]);
    if (!update.meta.changes) throw new HttpError(409, 'Table changed at the same time. Please send again');
    return { type: 'order.updated', order: await getOrder(db, open.id) };
  } catch (err) {
    // A concurrent request with the same id or for the same table won the race.
    const winner = await eventOrderId(db, clientOrderId);
    if (winner) return { type: 'order.updated', order: await getOrder(db, winner) };
    if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'Table changed at the same time. Please send again');
    throw err;
  }
}

// Spoken corrections: remove, set_qty, set_modifiers, add.
export async function applyChanges(db, orderId, body, actor) {
  const { clientChangeId, ops } = body ?? {};
  if (!isClientId(clientChangeId)) throw new HttpError(400, 'clientChangeId is required');
  if (!Array.isArray(ops) || ops.length < 1 || ops.length > 30) throw new HttpError(400, 'ops must have 1 to 30 items');
  const done = await eventOrderId(db, clientChangeId);
  if (done) return { type: 'order.updated', order: await getOrder(db, done) };

  const order = await getOrder(db, orderId);
  if (['paid', 'cancelled'].includes(order.status)) throw new HttpError(409, 'Order is closed');
  const ts = now();
  const firstActive = '(SELECT id FROM order_items WHERE order_id = ? AND menu_item_id = ? AND status = \'active\' ORDER BY id LIMIT 1)';
  const fresh = [order.id, ts];
  const onOrder = new Set(order.lines.filter((l) => l.status === 'active').map((l) => l.menuItemId));
  // One menu check for all added dishes, not one per dish.
  const adds = ops.filter((op) => op?.op === 'add');
  const addLines = adds.length ? await checkedLines(db, adds) : [];
  const stmts = [];
  for (const op of ops) {
    if (op?.op !== 'add' && Number.isInteger(op?.menuItemId) && !onOrder.has(op.menuItemId)) {
      throw new HttpError(409, 'That dish is not on this order');
    }
    if (op?.op === 'add') {
      stmts.push(insertItem(db, '?', [order.id], addLines[adds.indexOf(op)], ts, fresh));
    } else if (op?.op === 'remove' && Number.isInteger(op.menuItemId)) {
      stmts.push(db.prepare(`UPDATE order_items SET status = 'cancelled', changed_at = ? WHERE order_id = ? AND menu_item_id = ? AND status = 'active' AND ${FRESH}`)
        .bind(ts, order.id, op.menuItemId, ...fresh));
    } else if (op?.op === 'set_qty' && Number.isInteger(op.menuItemId) && isInt(op.quantity, 1, 50)) {
      stmts.push(
        db.prepare(`UPDATE order_items SET quantity = ?, changed_at = ? WHERE id = ${firstActive} AND ${FRESH}`).bind(op.quantity, ts, order.id, op.menuItemId, ...fresh),
        // "Add more" rounds are separate lines; the spoken quantity is the dish's new total.
        db.prepare(`UPDATE order_items SET status = 'cancelled', changed_at = ? WHERE order_id = ? AND menu_item_id = ? AND status = 'active' AND id <> ${firstActive} AND ${FRESH}`)
          .bind(ts, order.id, op.menuItemId, order.id, op.menuItemId, ...fresh),
      );
    } else if (op?.op === 'set_modifiers' && Number.isInteger(op.menuItemId) && Array.isArray(op.modifiers) && op.modifiers.every((m) => ALLOWED_MODS.has(m))) {
      stmts.push(db.prepare(`UPDATE order_items SET modifiers = ?, changed_at = ? WHERE id = ${firstActive} AND ${FRESH}`)
        .bind(JSON.stringify([...new Set(op.modifiers)]), ts, order.id, op.menuItemId, ...fresh));
    } else {
      throw new HttpError(400, 'Invalid change');
    }
  }
  const reopen = adds.length > 0 && ['ready', 'served'].includes(order.status);
  // Guarded on the status we read, so a change racing with payment writes nothing.
  stmts.unshift(db.prepare(`UPDATE orders SET updated_at = ?${reopen ? ", status = 'sent', ready_at = NULL" : ''} WHERE id = ? AND status = ?`).bind(ts, order.id, order.status));
  stmts.push(
    db.prepare(`INSERT INTO order_events (order_id, client_change_id, type, payload, actor) SELECT ?, ?, 'changed', ?, ? WHERE ${FRESH}`)
      .bind(order.id, clientChangeId, JSON.stringify({ ops }), actor, ...fresh),
  );
  let update;
  try {
    [update] = await db.batch(stmts);
  } catch (err) {
    if (await eventOrderId(db, clientChangeId)) return { type: 'order.updated', order: await getOrder(db, order.id) };
    throw err;
  }
  if (!update.meta.changes) throw new HttpError(409, 'Order changed at the same time. Refresh and try again');
  return { type: 'order.updated', order: await getOrder(db, order.id) };
}

export async function setStatus(db, orderId, status, actor) {
  const order = await getOrder(db, orderId);
  const pay = status === 'paid';
  if (pay ? ['paid', 'cancelled'].includes(order.status) : !NEXT_STATUS[order.status]?.includes(status)) {
    throw new HttpError(409, `Cannot change ${order.status} to ${status}`);
  }
  const ts = now();
  const extra = status === 'ready' ? ', ready_at = ?' : pay ? ', paid_at = ?' : '';
  const stmts = [
    db.prepare(`UPDATE orders SET status = ?, updated_at = ?${extra} WHERE id = ? AND status = ?`)
      .bind(status, ts, ...(extra ? [ts] : []), order.id, order.status),
    // Logged only if the guarded UPDATE above won.
    db.prepare('INSERT INTO order_events (order_id, type, payload, actor) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = ? AND updated_at = ?)')
      .bind(order.id, pay ? 'paid' : 'status', JSON.stringify({ status }), actor, order.id, status, ts),
  ];
  // The cook has seen the changes once they start or finish the order.
  if (['preparing', 'ready'].includes(status)) stmts.push(db.prepare('UPDATE order_items SET changed_at = NULL WHERE order_id = ?').bind(order.id));
  const [update] = await db.batch(stmts);
  if (!update.meta.changes) throw new HttpError(409, 'Order changed at the same time. Refresh and try again');
  return { type: pay ? 'order.paid' : 'order.status', order: await getOrder(db, order.id) };
}
