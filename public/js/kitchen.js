// Kitchen board: live tickets, CHANGED markers, Start / Ready.
import { boot, api, live, el, toast, beep, $, MOD_LABELS } from './app.js';

await boot();
const menu = new Map((await api('/api/menu')).map((m) => [m.id, m]));
let lang = localStorage.getItem('otter.kitchenLang') ?? 'hi';
let sound = false;
let orders = [];

const dish = (line) => (lang === 'hi' ? menu.get(line.menuItemId)?.names.hi : null) ?? line.name;
const minutes = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));

async function setStatus(order, status) {
  try {
    await api(`/api/orders/${order.id}/status`, { status });
  } catch (err) {
    toast(err.message, true);
  }
}

function ticket(o) {
  const mins = minutes(o.sentAt);
  const late = mins >= 20 ? ' very-late' : mins >= 10 ? ' late' : '';
  return el('article', { class: `ticket${late}`, 'aria-label': `Table ${o.tableNumber}` },
    el('header', {},
      el('span', { class: 'tno' }, `T${o.tableNumber}`),
      el('span', { class: 'mono' }, `${mins} min · ${o.status === 'preparing' ? 'cooking' : o.status}`),
    ),
    o.lines.map((l) =>
      el('div', { class: `line${l.status === 'cancelled' ? ' cancelled' : ''}`, lang },
        el('b', {}, `${l.quantity} × `), dish(l), ' ',
        l.changed && el('span', { class: 'changed', lang: 'en' }, 'CHANGED'),
        l.modifiers.length > 0 && el('div', { class: 'chips' }, l.modifiers.map((c) => el('span', { class: 'chip' }, MOD_LABELS[c]?.[lang] ?? c))),
      ),
    ),
    el('div', { class: 'actions' },
      o.status === 'sent' && el('button', { class: 'btn', onclick: () => setStatus(o, 'preparing') }, 'Start'),
      o.status !== 'ready' && el('button', { class: 'btn primary', onclick: () => setStatus(o, 'ready') }, 'Ready'),
      o.status === 'ready' && el('button', { class: 'btn', onclick: () => setStatus(o, 'served') }, 'Served'),
    ),
  );
}

function render() {
  const board = orders.filter((o) => ['sent', 'preparing', 'ready'].includes(o.status));
  $('#board').replaceChildren(...(board.length ? board.map(ticket) : [el('p', { class: 'empty' }, 'No orders yet')]));
}

$('#lang-toggle').addEventListener('click', (e) => {
  lang = lang === 'hi' ? 'en' : 'hi';
  localStorage.setItem('otter.kitchenLang', lang);
  e.target.textContent = lang === 'hi' ? 'English' : 'हिन्दी';
  render();
});
$('#lang-toggle').textContent = lang === 'hi' ? 'English' : 'हिन्दी';
$('#sound').addEventListener('click', (e) => {
  sound = !sound;
  e.target.textContent = sound ? 'Sound on' : 'Sound off';
  if (sound) beep();
});

live(async (event) => {
  if (event.type === 'snapshot') orders = await api('/api/orders');
  else if (event.data) orders = [...orders.filter((o) => o.id !== event.data.id), event.data].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  if (sound && (event.type === 'order.created' || event.type === 'order.updated')) beep(event.type === 'order.created' ? 880 : 520);
  render();
});
setInterval(render, 30000);
