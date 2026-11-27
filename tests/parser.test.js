// The 12 fixture sentences from the spec. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parser/index.js';
import { MENU } from '../src/seed.js';

const menu = MENU;
const lines = (r) => r.lines.map((l) => [l.menuItemId, l.quantity, l.modifiers]);
const order = (...ids) => ({ id: 1, lines: ids.map((menuItemId) => ({ menuItemId, quantity: 2 })) });

test('1 full Hinglish order with modifiers', () => {
  const r = parse('table five ek paneer tikka masala kam teekha char roti do dal khichdi bina pyaaz', { menu });
  assert.equal(r.table, 5);
  assert.equal(r.intent, 'new_order');
  assert.deepEqual(lines(r), [[1, 1, ['LESS_SPICY']], [15, 4, []], [5, 2, ['NO_ONION']]]);
});

test('2 add more to open order', () => {
  const r = parse('table 5 do roti aur', { menu, openOrder: order(15) });
  assert.equal(r.intent, 'add_more');
  assert.deepEqual(r.ops, [{ op: 'add', menuItemId: 15, quantity: 2, modifiers: [] }]);
});

test('3 remove by voice', () => {
  const r = parse('roti cancel karo', { menu, openOrder: order(15) });
  assert.equal(r.intent, 'remove');
  assert.deepEqual(r.ops, [{ op: 'remove', menuItemId: 15 }]);
});

test('4 quantity correction uses open order context', () => {
  const r = parse('dal do nahi teen', { menu, openOrder: order(5) });
  assert.equal(r.intent, 'set_qty');
  assert.deepEqual(r.ops, [{ op: 'set_qty', menuItemId: 5, quantity: 3 }]);
});

test('5 Devanagari order', () => {
  const r = parse('टेबल पाँच एक पनीर टिक्का मसाला कम तीखा चार रोटी', { menu });
  assert.equal(r.table, 5);
  assert.deepEqual(lines(r), [[1, 1, ['LESS_SPICY']], [15, 4, []]]);
});

test('6 one by two is half plate, not a number', () => {
  const r = parse('table seven two chicken biryani one veg soup one by two', { menu });
  assert.equal(r.table, 7);
  assert.deepEqual(lines(r), [[14, 2, []], [22, 1, ['HALF_PLATE']]]);
});

test('7 ambiguous word asks', () => {
  const r = parse('table three paneer', { menu });
  assert.equal(r.lines.length, 0);
  assert.equal(r.unclear[0].reason, 'ambiguous');
  assert.deepEqual(r.unclear[0].options, [1, 2, 3]);
});

test('8 misheard dish asks between close matches', () => {
  const r = parse('table two dikka masala', { menu });
  assert.equal(r.table, 2);
  assert.ok(['ambiguous', 'low_confidence'].includes(r.unclear[0].reason));
  assert.deepEqual(r.unclear[0].options.slice(0, 2), [1, 10]);
});

test('9 last number wins in self-correction', () => {
  const r = parse('do roti nahi char roti', { menu });
  assert.deepEqual(lines(r), [[15, 4, []]]);
});

test('10 confirm word', () => {
  assert.equal(parse('haan', { menu }).intent, 'confirm');
});

test('11 empty transcript', () => {
  const r = parse('', { menu });
  assert.equal(r.intent, 'unknown');
  assert.equal(r.lines.length, 0);
});

test('12 longest alias wins', () => {
  const r = parse('ek butter roti do jeera rice', { menu });
  assert.deepEqual(lines(r), [[16, 1, []], [20, 2, []]]);
});
