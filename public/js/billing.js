// Billing: running bill per table, mark paid.
import { boot, api, live, el, rupees, toast, $, MOD_LABELS, STATUS_LABEL } from './app.js';

await boot();
let orders = [];
let selected = null;

async function pay(o) {
  if (!confirm(`Table ${o.tableNumber}, ${rupees(o.totalPaise)}, paid?`)) return;
  try {
    await api(`/api/orders/${o.id}/pay`, {});
    toast(`Table ${o.tableNumber} paid`);
  } catch (err) {
    toast(err.message, true);
  }
}

function render() {
  const open = orders.filter((o) => !['paid', 'cancelled'].includes(o.status));
  $('#list').replaceChildren(
    ...(open.length
      ? open.map((o) =>
        el('li', {},
          el('button', { class: 'btn', 'aria-pressed': String(o.id === selected), onclick: () => { selected = o.id; render(); } },
            el('span', {}, `Table ${o.tableNumber} `, el('span', { class: `badge st-${o.status}` }, STATUS_LABEL[o.status])),
            el('span', { class: 'mono' }, rupees(o.totalPaise)),
          ),
        ))
      : [el('li', { class: 'muted' }, 'No open tables')]),
  );
  const o = open.find((x) => x.id === selected);
  if (!o) return $('#bill').replaceChildren(el('p', { class: 'muted' }, 'Select a table.'));
  $('#bill').replaceChildren(el('div', {},
    el('h2', {}, `Table ${o.tableNumber}`),
    o.lines.map((l) =>
      el('div', { class: `bill-line${l.status === 'cancelled' ? ' cancelled' : ''}` },
        el('span', { class: 'qty' }, l.quantity),
        el('div', { class: 'name' }, l.name,
          l.modifiers.length > 0 && el('div', { class: 'chips' }, l.modifiers.map((c) => el('span', { class: 'chip' }, MOD_LABELS[c]?.en ?? c)))),
        el('span', { class: 'mono' }, rupees(l.quantity * l.pricePaise)),
      ),
    ),
    el('div', { class: 'total' }, el('span', {}, 'Total'), el('span', { class: 'mono' }, rupees(o.totalPaise))),
    el('div', { class: 'actions' }, el('button', { class: 'btn primary', onclick: () => pay(o) }, 'Mark paid')),
  ));
}

live(async (event) => {
  if (event.type === 'snapshot') orders = await api('/api/orders');
  else if (event.data) orders = [...orders.filter((o) => o.id !== event.data.id), event.data];
  render();
});
