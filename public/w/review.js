// Review card, choice box and open-order panel. Rendering only:
// state lives in app.js and every edit goes back through the callbacks in ctx.
import { el, icon, rupees, MOD_LABELS } from '/js/app.js';

export const TITLES = {
  new_order: 'New order',
  add_more: 'Add to table',
  remove: 'Remove',
  set_qty: 'Change quantity',
  modifier: 'Change request',
};

const MAX_QTY = 50;
const MAX_OPTIONS = 3;

const modWord = (code) => MOD_LABELS[code]?.en ?? code.toLowerCase().replaceAll('_', ' ');

function chips(modifiers) {
  if (!modifiers.length) return null;
  return el('span', { class: 'chips' }, modifiers.map((m) => el('span', { class: 'chip' }, modWord(m))));
}

// How many of this dish are already on the table's open order.
function onTable(open, menuItemId) {
  if (!open) return 0;
  return open.lines
    .filter((l) => l.status === 'active' && l.menuItemId === menuItemId)
    .reduce((sum, l) => sum + l.quantity, 0);
}

function stepper(item, name, ctx) {
  return el('span', { class: 'stepper', role: 'group', 'aria-label': `Quantity of ${name}` },
    el('button', {
      type: 'button',
      class: 'step',
      'aria-label': `One less ${name}`,
      disabled: item.quantity <= 1,
      onclick: () => ctx.bump(item, -1),
    }, icon('minus')),
    el('span', { class: 'qty', 'aria-live': 'polite' }, String(item.quantity)),
    el('button', {
      type: 'button',
      class: 'step',
      'aria-label': `One more ${name}`,
      disabled: item.quantity >= MAX_QTY,
      onclick: () => ctx.bump(item, 1),
    }, icon('plus')));
}

function bin(item, name, ctx) {
  return el('button', {
    type: 'button',
    class: 'bin',
    'aria-label': `Take ${name} off this list`,
    onclick: () => ctx.drop(item),
  }, icon('bin'));
}

function nowOnTable(count) {
  if (!count) return el('span', { class: 'was warn' }, 'not on this table');
  return el('span', { class: 'was' }, `now ${count} on table`);
}

function lineRow(d, item, ctx) {
  const m = ctx.menu.get(item.menuItemId);
  const name = m?.name ?? 'Unknown dish';
  const price = d.mode === 'confirm' && m ? el('span', { class: 'price' }, rupees(m.pricePaise * item.quantity)) : null;
  const top = el('div', { class: 'line-top' },
    el('span', { class: 'dish' }, d.op === 'remove' ? el('span', { class: 'verb' }, 'Remove') : null, name),
    price);
  const count = onTable(ctx.open, item.menuItemId);
  let bottom;
  if (d.op === 'remove') {
    bottom = [nowOnTable(count)];
  } else if (d.op === 'set_qty') {
    bottom = [el('span', { class: 'label' }, 'Set to'), stepper(item, name, ctx), nowOnTable(count)];
  } else if (d.op === 'set_modifiers') {
    bottom = [chips(item.modifiers)];
  } else {
    bottom = [stepper(item, name, ctx), chips(item.modifiers)];
  }
  return el('li', { class: 'line' }, top, el('div', { class: 'line-bottom' }, bottom, bin(item, name, ctx)));
}

function choiceBox(u, ctx, index) {
  const titleId = `choice-${index}`;
  const said = [`You said "${u.text}"`];
  if (u.quantity > 1) said.push(`${u.quantity} plates`);
  said.push(...u.modifiers.map(modWord));
  return el('div', { class: 'choice', role: 'group', 'aria-labelledby': titleId },
    el('h3', { id: titleId }, 'Which one?'),
    el('p', { class: 'choice-said' }, said.join(' · ')),
    el('div', { class: 'options' },
      u.options.slice(0, MAX_OPTIONS).map((id) => {
        const m = ctx.menu.get(id);
        if (!m) return null;
        return el('button', { type: 'button', class: 'option', onclick: () => ctx.pick(u, id) },
          el('span', {}, m.name),
          el('span', { class: 'price' }, rupees(m.pricePaise)));
      }),
      el('button', { type: 'button', class: 'none', onclick: () => ctx.pick(u, null) }, 'None of these')));
}

export function draftTotal(d, menu) {
  return d.items.reduce((sum, i) => sum + (menu.get(i.menuItemId)?.pricePaise ?? 0) * i.quantity, 0);
}

// ctx: { menu, table, open, bump(item, delta), drop(item), pick(unclear, menuItemId|null) }
export function reviewCard(d, ctx) {
  const table = d.mode === 'changes' ? d.table : ctx.table;
  const head = el('div', { class: 'card-head' },
    el('h2', {}, TITLES[d.intent] ?? 'Order'),
    el('span', { class: table ? 'card-table' : 'card-table missing' }, table ? `Table ${table}` : 'No table'));
  const lines = d.items.length ? el('ul', { class: 'lines' }, d.items.map((item) => lineRow(d, item, ctx))) : null;
  const choices = d.unclear.map((u, i) => choiceBox(u, ctx, i));
  const total = d.mode === 'confirm' && d.items.length
    ? el('div', { class: 'total' },
      el('span', {}, d.intent === 'add_more' ? 'Adds' : 'Total'),
      el('span', { class: 'total-amount' }, rupees(draftTotal(d, ctx.menu))))
    : null;
  return el('section', { class: 'card review', 'aria-label': 'Review before sending' }, head, lines, choices, total);
}

// What is already on the selected table, shown when no draft is open.
export function orderPanel(table, statusWord, open) {
  const head = el('div', { class: 'card-head' },
    el('h2', {}, `Table ${table}`),
    el('span', { class: 'card-status' }, statusWord));
  if (!open) {
    return el('section', { class: 'card order', 'aria-label': `Table ${table} order` },
      head,
      el('p', { class: 'empty' }, 'No open order. Hold the mic and say the order.'));
  }
  const active = open.lines.filter((l) => l.status === 'active');
  return el('section', { class: 'card order', 'aria-label': `Table ${table} order` },
    head,
    el('ul', { class: 'lines' }, active.map((l) => el('li', { class: 'line compact' },
      el('div', { class: 'line-top' },
        el('span', { class: 'dish' }, el('span', { class: 'qty-x' }, `${l.quantity} ×`), l.name),
        el('span', { class: 'price' }, rupees(l.pricePaise * l.quantity))),
      chips(l.modifiers)))),
    el('div', { class: 'total' },
      el('span', {}, 'On the bill'),
      el('span', { class: 'total-amount' }, rupees(open.totalPaise))));
}
