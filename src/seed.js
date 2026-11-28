// Demo restaurant data. Single source of truth for the D1 seed and the parser tests.
export const RESTAURANT = { id: 1, name: 'Sardarji Da Dhaba', tables: 12 };

// [id, name, category, veg, rupees, hindi name, extra aliases]
const ROWS = [
  [1, 'Paneer Tikka Masala', 'Paneer', 1, 220, 'पनीर टिक्का मसाला', ['paneer tikka', 'tikka masala', 'paneer']],
  [2, 'Paneer Butter Masala', 'Paneer', 1, 230, 'पनीर बटर मसाला', ['paneer butter', 'paneer']],
  [3, 'Palak Paneer', 'Paneer', 1, 210, 'पालक पनीर', ['paneer']],
  [4, 'Dal Tadka', 'Dal', 1, 140, 'दाल तड़का', ['dal fry', 'dal']],
  [5, 'Dal Khichdi', 'Dal', 1, 150, 'दाल खिचड़ी', ['khichdi', 'kichdi', 'खिचड़ी', 'dal']],
  [6, 'Rajma Chawal', 'Dal', 1, 150, 'राजमा चावल', ['rajma']],
  [7, 'Chole Bhature', 'Main', 1, 120, 'छोले भटूरे', ['chole']],
  [8, 'Aloo Gobi', 'Main', 1, 130, 'आलू गोभी', []],
  [9, 'Mix Veg', 'Main', 1, 150, 'मिक्स वेज', ['mixed veg']],
  [10, 'Chicken Tikka Masala', 'Non-veg', 0, 280, 'चिकन टिक्का मसाला', ['chicken tikka', 'tikka masala', 'chicken']],
  [11, 'Chicken Curry', 'Non-veg', 0, 260, 'चिकन करी', ['chicken']],
  [12, 'Egg Curry', 'Non-veg', 0, 170, 'अंडा करी', ['anda curry']],
  [13, 'Veg Biryani', 'Rice', 1, 180, 'वेज बिरयानी', ['biryani']],
  [14, 'Chicken Biryani', 'Rice', 0, 250, 'चिकन बिरयानी', ['biryani', 'chicken']],
  [15, 'Tandoori Roti', 'Bread', 1, 15, 'तंदूरी रोटी', ['roti', 'chapati', 'रोटी', 'ரொட்டி']],
  [16, 'Butter Roti', 'Bread', 1, 20, 'बटर रोटी', []],
  [17, 'Plain Naan', 'Bread', 1, 30, 'प्लेन नान', ['naan', 'नान']],
  [18, 'Butter Naan', 'Bread', 1, 40, 'बटर नान', ['naan', 'नान']],
  [19, 'Aloo Paratha', 'Bread', 1, 60, 'आलू पराठा', ['paratha']],
  [20, 'Jeera Rice', 'Rice', 1, 110, 'जीरा राइस', ['rice']],
  [21, 'Steamed Rice', 'Rice', 1, 90, 'सादा चावल', ['plain rice', 'sada chawal', 'rice']],
  [22, 'Veg Soup', 'Soup', 1, 90, 'वेज सूप', ['soup']],
  [23, 'Tomato Soup', 'Soup', 1, 90, 'टमाटर सूप', ['soup']],
  [24, 'Masala Chai', 'Drink', 1, 20, 'मसाला चाय', ['chai', 'चाय']],
  [25, 'Sweet Lassi', 'Drink', 1, 60, 'मीठी लस्सी', ['lassi', 'लस्सी']],
];

export const MENU = ROWS.map(([id, name, category, veg, rupees, hi, extra]) => ({
  id,
  name,
  category,
  isVeg: veg === 1,
  isAvailable: true,
  pricePaise: rupees * 100,
  names: { hi },
  aliases: [...new Set([name.toLowerCase(), hi, ...extra])],
}));

// Idempotent: fixed ids plus INSERT OR IGNORE, so concurrent first requests cannot duplicate rows.
export function seedStatements(db) {
  const r = RESTAURANT;
  const stmts = [db.prepare('INSERT OR IGNORE INTO restaurants (id, name) VALUES (?, ?)').bind(r.id, r.name)];
  for (let n = 1; n <= r.tables; n++) {
    stmts.push(db.prepare('INSERT OR IGNORE INTO dining_tables (id, restaurant_id, number) VALUES (?, ?, ?)').bind(n, r.id, n));
  }
  for (const m of MENU) {
    stmts.push(db.prepare('INSERT OR IGNORE INTO menu_items (id, restaurant_id, name, category, price_paise, is_veg) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(m.id, r.id, m.name, m.category, m.pricePaise, m.isVeg ? 1 : 0));
    stmts.push(db.prepare('INSERT OR IGNORE INTO menu_translations (menu_item_id, lang, name) VALUES (?, ?, ?)').bind(m.id, 'hi', m.names.hi));
    for (const a of m.aliases) {
      stmts.push(db.prepare('INSERT OR IGNORE INTO menu_aliases (menu_item_id, alias) VALUES (?, ?)').bind(m.id, a));
    }
  }
  return stmts;
}

// Sample service so every screen has something to show on a fresh database.
// [table, status, minutes ago, lines: [menu id, qty, modifiers, 'cancelled' | 'changed']]
const DEMO_ORDERS = [
  [2, 'served', 38, [[7, 2, []], [24, 2, []]]],
  [3, 'preparing', 4, [[4, 1, []], [15, 3, []], [20, 1, []]]],
  [4, 'served', 52, [[14, 2, []], [2, 1, []], [18, 4, []], [4, 1, []], [25, 2, []], [24, 1, [], 'cancelled']]],
  [5, 'sent', 1, [[10, 1, ['EXTRA_SPICY']], [18, 3, []], [21, 1, []]]],
  [6, 'sent', 2, [[2, 1, []], [15, 2, [], 'changed']]],
  [7, 'preparing', 9, [[18, 2, []], [1, 1, ['LESS_SPICY']]]],
  [8, 'preparing', 12, [[11, 2, []], [16, 4, []], [23, 2, []]]],
  [9, 'ready', 14, [[13, 1, []], [9, 1, []], [17, 2, []]]],
  [10, 'sent', 3, [[19, 2, []], [12, 1, []], [24, 3, []]]],
  [11, 'ready', 8, [[14, 1, []], [25, 2, []]]],
  [12, 'preparing', 23, [[13, 2, []], [25, 1, ['LESS_SUGAR']], [24, 1, [], 'cancelled']]],
];

// shortcut: demo orders top up any table without an open order; drop this for a real restaurant.
// INSERT OR IGNORE also skips a table that already has an open order (one-open-per-table index).
// Each order is guarded by its seed event, so a second run (concurrent first requests) adds nothing.
export function demoOrderStatements(db) {
  const price = new Map(MENU.map((m) => [m.id, m.pricePaise]));
  const ts = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)";
  const stmts = [];
  for (const [table, status, ago, lines] of DEMO_ORDERS) {
    const key = `demo-seed-${table}`;
    const when = `-${ago} minutes`;
    const readyAt = status === 'ready' || status === 'served' ? `-${Math.max(ago - 6, 1)} minutes` : null;
    stmts.push(db.prepare(`INSERT OR IGNORE INTO orders (restaurant_id, table_id, client_order_id, status, source, created_by, sent_at, updated_at, ready_at)
      VALUES (?, ?, ?, ?, 'demo', 'demo', ${ts}, ${ts}, CASE WHEN ? IS NULL THEN NULL ELSE ${ts} END)`)
      .bind(RESTAURANT.id, table, key, status, when, when, readyAt, readyAt));
    for (const [menuId, qty, mods, flag] of lines) {
      stmts.push(db.prepare(`INSERT INTO order_items (order_id, menu_item_id, quantity, modifiers, price_paise, status, changed_at)
        SELECT id, ?, ?, ?, ?, ?, CASE WHEN ? THEN ${ts} END FROM orders
        WHERE client_order_id = ? AND NOT EXISTS (SELECT 1 FROM order_events WHERE client_change_id = ?)`)
        .bind(menuId, qty, JSON.stringify(mods), price.get(menuId), flag === 'cancelled' ? 'cancelled' : 'active', flag === 'changed' ? 1 : 0, '-1 minutes', key, key));
    }
    stmts.push(db.prepare(`INSERT OR IGNORE INTO order_events (order_id, client_change_id, type, payload, actor)
      SELECT id, ?, 'created', '{"seed":true}', 'demo' FROM orders WHERE client_order_id = ?`).bind(key, key));
  }
  return stmts;
}
