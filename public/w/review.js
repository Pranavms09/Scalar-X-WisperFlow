// Review card, choice box and open-order lines. Rendering only:
// state lives in main.js and every edit goes back through the callbacks in ctx.
import { el, icon, rupees, MOD_LABELS } from '/w/lib.js';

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
  return el('div', { class: 'chips' }, modifiers.map((m) => el('span', { class: 'chip' }, modWord(m))));
}

function onTable(open, menuItemId) {
  if (!open) return 0;
  return open.lines
    .filter((l) => l.status === 'active' && l.menuItemId === menuItemId)
    .reduce((sum, l) => sum + l.quantity, 0);
}

function lineRow(d, item, ctx) {
  const m = ctx.menu.get(item.menuItemId);
  const name = m?.name ?? 'Unknown dish';
  const showQty = d.op !== 'remove' && d.op !== 'set_modifiers';
  const count = onTable(ctx.open, item.menuItemId);
  // Remove and change-quantity lines still name the dish, so the waiter sees what they confirm.
  const action = d.op === 'remove'
    ? 'Remove from table'
    : d.op === 'set_qty'
      ? `Set quantity to ${item.quantity}`
      : null;
  const subtitle = name;
  const note = action
    ? el('span', { class: count ? 'was' : 'was warn' }, `${action} · ${count ? `now ${count} on table` : 'not on this table'}`)
    : null;

  return el('div', { class: 'review-line' },
    showQty && el('button', {
      type: 'button',
      class: 'btn icon-btn',
      'aria-label': `One less ${name}`,
      disabled: item.quantity <= 1,
      onclick: () => ctx.bump(item, -1),
    }, icon('minus')),
    showQty && el('span', { class: 'qty', 'aria-live': 'polite' }, String(item.quantity)),
    showQty && el('button', {
      type: 'button',
      class: 'btn icon-btn',
      'aria-label': `One more ${name}`,
      disabled: item.quantity >= MAX_QTY,
      onclick: () => ctx.bump(item, 1),
    }, icon('plus')),
    el('div', { class: 'name' }, subtitle, note, chips(item.modifiers)),
    d.mode === 'confirm' && m ? el('span', { class: 'mono' }, rupees(m.pricePaise * item.quantity)) : null,
    el('button', {
      type: 'button',
      class: 'btn icon-btn',
      'aria-label': `Drop ${name}`,
      onclick: () => ctx.drop(item),
    }, icon('bin')),
  );
}

function choiceBox(u, ctx, index) {
  const titleId = `choice-${index}`;
  const said = [`You said "${u.text}"`];
  if (u.quantity > 1) said.push(`${u.quantity} plates`);
  said.push(...u.modifiers.map(modWord));
  return el('div', { class: 'ask', role: 'group', 'aria-labelledby': titleId },
    el('strong', { id: titleId }, `Which one? (${u.text})`),
    el('p', { class: 'ask-said' }, said.join(' · ')),
    el('div', { class: 'options' },
      u.options.slice(0, MAX_OPTIONS).map((id) => {
        const m = ctx.menu.get(id);
        if (!m) return null;
        return el('button', { type: 'button', class: 'btn small', onclick: () => ctx.pick(u, id) },
          m.name,
          el('span', { class: 'mono' }, rupees(m.pricePaise)));
      }),
      el('button', { type: 'button', class: 'btn small', onclick: () => ctx.pick(u, null) }, 'None of these')));
}

export function draftTotal(d, menu) {
  return d.items.reduce((sum, i) => sum + (menu.get(i.menuItemId)?.pricePaise ?? 0) * i.quantity, 0);
}

// Sent lines already on the selected table, shown inside the order panel above the mic.
export function sentLines(open) {
  const active = open?.lines.filter((l) => l.status === 'active') ?? [];
  if (!active.length) return '';
  return el('div', { class: 'sent-lines', 'aria-label': 'Already sent to the kitchen' },
    active.map((l) => el('p', { class: 'leader' },
      `${l.quantity} ${l.name}`,
      l.modifiers?.length ? el('span', { class: 'sent-mods' }, l.modifiers.map(modWord).join(', ')) : null,
      el('i'),
      rupees(l.quantity * l.pricePaise))),
    el('p', { class: 'leader' }, el('b', {}, 'Sent so far'), el('i'), el('b', {}, rupees(open.totalPaise))));
}

// ctx: { menu, table, open, busy, blockReason, bump, drop, pick, send, discard }
export function reviewCard(d, ctx) {
  const table = d.mode === 'changes' ? d.table : ctx.table;
  const total = draftTotal(d, ctx.menu);
  const blocked = Boolean(ctx.blockReason);
  const hintText = !table
    ? 'Pick a table first'
    : d.unclear.length
      ? 'Pick one option above, then send'
      : 'Say "haan" or tap Send';

  return el('div', { class: 'review', 'aria-label': 'Review before sending' },
    el('div', { class: 'review-head' },
      el('h3', {}, TITLES[d.intent] ?? 'Order'),
      el('span', { class: table ? 'review-table' : 'review-table missing' }, table ? `Table ${table}` : 'No table')),
    d.items.map((i) => lineRow(d, i, ctx)),
    d.unclear.map((u, idx) => choiceBox(u, ctx, idx)),
    d.mode === 'confirm' && d.items.length
      ? el('div', { class: 'total' },
        el('span', {}, d.intent === 'add_more' ? 'Adds' : 'Total'),
        el('span', { class: 'mono' }, rupees(total)))
      : null,
    el('p', { class: 'hint' }, hintText),
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn primary', disabled: blocked, onclick: ctx.send },
        icon('check'),
        ctx.busy ? 'Sending…' : 'Send to kitchen'),
      el('button', { type: 'button', class: 'btn', disabled: ctx.busy, onclick: ctx.discard }, 'Discard')));
}
