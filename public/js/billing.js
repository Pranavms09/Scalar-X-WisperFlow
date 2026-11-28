// Billing: running bill per table, receipt view, mark paid.
import { boot, api, live, el, rupees, toast, $, MOD_LABELS, STATUS_LABEL } from './app.js';

await boot();
let orders = [];
let selected = null;
let confirming = false;
// shortcut: payment method only shapes the confirm text and toast; store it on the order if reports need it.
let method = 'UPI';

const open = () => orders.filter((o) => !['paid', 'cancelled'].includes(o.status)).sort((a, b) => a.tableNumber - b.tableNumber);
const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
const itemCount = (o) => o.lines.filter((l) => l.status === 'active').reduce((n, l) => n + l.quantity, 0);

async function pay(o) {
  try {
    await api(`/api/orders/${o.id}/pay`, {});
    toast(`Table ${o.tableNumber} paid by ${method}`);
    confirming = false;
    selected = null;
  } catch (err) {
    toast(err.message, true);
  }
}

function renderStats(list) {
  const total = list.reduce((s, o) => s + o.totalPaise, 0);
  const stat = (label, value) => el('div', {}, el('dt', {}, label), el('dd', {}, value));
  $('#stats').replaceChildren(
    stat('Open bills', String(list.length)),
    stat('On the floor', rupees(total)),
    stat('Average bill', rupees(list.length ? Math.round(total / list.length / 100) * 100 : 0)),
  );
}

function renderList(list) {
  const q = $('#find').value.replace(/\D/g, '');
  const shown = q ? list.filter((o) => String(o.tableNumber).startsWith(q)) : list;
  $('#list').replaceChildren(
    ...(shown.length
      ? shown.map((o) =>
        el('button', { class: 'bill-row', 'aria-current': String(o.id === selected), onclick: () => { selected = o.id; confirming = false; render(); } },
          el('b', {}, `T${o.tableNumber}`),
          el('span', { class: `st st-${o.status}` }, STATUS_LABEL[o.status]),
          el('span', { class: 'count' }, `${itemCount(o)} items`),
          el('span', { class: 'mono' }, rupees(o.totalPaise)),
        ))
      : [el('p', { class: 'empty-state' }, q ? `No open bill for table ${q}` : 'No open tables')]),
  );
}

function renderBill(o) {
  if (!o) {
    return $('#bill').replaceChildren(el('div', { class: 'empty-state' }, el('h2', {}, 'All settled.'), el('p', {}, 'New bills appear here as soon as a waiter sends an order.')));
  }
  const methods = el('fieldset', { class: 'pay-methods' },
    el('legend', {}, 'Paid by'),
    ['Cash', 'UPI', 'Card'].map((m) =>
      el('label', {},
        el('input', { type: 'radio', name: 'method', value: m, checked: m === method, onchange: () => { method = m; render(); } }),
        el('span', {}, m))),
  );
  const ask = `Table ${o.tableNumber}, ${rupees(o.totalPaise)}, paid by ${method}?`;
  $('#bill').replaceChildren(
    el('h2', {}, `Table ${o.tableNumber}`),
    el('p', { class: 'meta' }, `Opened ${time(o.sentAt)} · Order #${o.id} · ${STATUS_LABEL[o.status]}`),
    el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Qty'), el('th', { scope: 'col' }, 'Item'), el('th', { scope: 'col', class: 'num' }, 'Rate'), el('th', { scope: 'col', class: 'num' }, 'Amount'))),
      el('tbody', {},
        o.lines.map((l) =>
          el('tr', { class: l.status === 'cancelled' ? 'cancelled' : '' },
            el('td', { class: 'mono' }, l.quantity),
            el('td', {}, l.name,
              l.status === 'cancelled' && el('span', { class: 'cancel-word' }, 'Cancelled'),
              l.modifiers.length > 0 && el('div', { class: 'chips' }, l.modifiers.map((c) => el('span', { class: 'chip' }, MOD_LABELS[c]?.en ?? c)))),
            el('td', { class: 'num' }, rupees(l.pricePaise)),
            el('td', { class: 'num' }, rupees(l.quantity * l.pricePaise)),
          )),
      ),
      el('tfoot', {},
        el('tr', { class: 'grand' }, el('td', { colspan: '3' }, 'Total'), el('td', { class: 'num' }, rupees(o.totalPaise)))),
    ),
    methods,
    el('div', { class: 'actions' },
      el('button', { class: 'btn primary', onclick: () => { confirming = true; render(); $('#confirm-yes')?.focus(); } }, `Mark paid · ${rupees(o.totalPaise)}`),
      el('button', { class: 'btn', onclick: () => print() }, 'Print bill'),
    ),
    // replaceChildren would print `false`, so pass an empty string when closed.
    !confirming ? '' : el('div', { class: 'confirm', role: 'alertdialog', 'aria-labelledby': 'confirm-text' },
      el('p', { id: 'confirm-text' }, ask),
      el('div', { class: 'actions' },
        el('button', { class: 'btn primary', id: 'confirm-yes', onclick: () => pay(o) }, 'Yes, paid'),
        el('button', { class: 'btn', onclick: () => { confirming = false; render(); } }, 'Cancel'),
      ),
    ),
  );
}

function render() {
  const list = open();
  // Never show an empty receipt while bills exist: fall back to the first open table.
  if (!list.some((o) => o.id === selected)) {
    selected = list[0]?.id ?? null;
    confirming = false;
  }
  renderStats(list);
  renderList(list);
  renderBill(list.find((o) => o.id === selected));
}

$('#find').addEventListener('input', render);

live(async (event) => {
  if (event.type === 'snapshot') orders = await api('/api/orders');
  else if (event.data) orders = [...orders.filter((o) => o.id !== event.data.id), event.data];
  render();
});
