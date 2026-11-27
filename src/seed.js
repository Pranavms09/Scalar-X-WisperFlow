// Demo restaurant data. Single source of truth for the D1 seed and the parser tests.
export const RESTAURANT = { id: 1, name: 'Demo Dhaba', tables: 12 };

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
