// Kitchen board: live tickets in three columns, CHANGED markers, Start / Ready / Served.
import { boot, api, live, el, toast, beep, $, MOD_LABELS } from './app.js';

await boot();
const menu = new Map((await api('/api/menu')).map((m) => [m.id, m]));
let lang = localStorage.getItem('otter.kitchenLang') ?? 'hi';
let sound = false;
let orders = [];

const COLUMNS = [['sent', 'New', 'col-new'], ['preparing', 'Cooking', 'col-cooking'], ['ready', 'Ready', 'col-ready']];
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
  // Late only while still cooking; a ready plate is waiting on the floor, not the kitchen.
  const cooking = o.status !== 'ready';
  const late = cooking && mins >= 20 ? 'very-late' : cooking && mins >= 10 ? 'late' : o.status === 'sent' ? 'fresh' : '';
  const flag = late === 'very-late' ? `Very late · ${mins} min` : late === 'late' ? `Late · ${mins} min` : o.status === 'ready' ? 'Waiting for pickup' : '';
  return el('article', { class: `ticket ${late}`, 'aria-label': `Table ${o.tableNumber}, ${mins} minutes${flag ? `, ${flag}` : ''}` },
    el('header', {},
      el('span', { class: 'tno' }, `T${o.tableNumber}`),
      el('span', { class: 'meta' }, `${mins} min`, flag && el('span', { class: 'flag' }, flag)),
    ),
    o.lines.map((l) =>
      el('div', { class: `line${l.status === 'cancelled' ? ' cancelled' : ''}`, lang },
        el('b', {}, `${l.quantity} × `), dish(l),
        l.changed && l.status !== 'cancelled' && el('span', { class: 'changed', lang: 'en' }, 'CHANGED'),
        l.status === 'cancelled' && el('span', { class: 'cancel-word', lang: 'en' }, 'Cancelled'),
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
  for (const [status, label, headingId] of COLUMNS) {
    const list = board.filter((o) => o.status === status);
    $(`#${headingId}`).textContent = `${label} · ${list.length}`;
    $(`#list-${status}`).replaceChildren(...(list.length ? list.map(ticket) : [el('p', { class: 'none' }, 'Nothing here')]));
  }
  const late = board.filter((o) => o.status !== 'ready' && minutes(o.sentAt) >= 10).length;
  const oldest = board.length ? Math.max(...board.map((o) => minutes(o.sentAt))) : 0;
  $('#summary').textContent = board.length ? `${board.length} on the board · ${late} late · oldest ${oldest} min` : 'No orders yet. New tickets appear here the moment a waiter confirms.';
  $('#clock').textContent = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function setLang(next) {
  lang = next;
  localStorage.setItem('otter.kitchenLang', lang);
  $('#lang-hi').setAttribute('aria-pressed', String(lang === 'hi'));
  $('#lang-en').setAttribute('aria-pressed', String(lang === 'en'));
  render();
}
$('#lang-hi').addEventListener('click', () => setLang('hi'));
$('#lang-en').addEventListener('click', () => setLang('en'));
setLang(lang);

$('#sound').addEventListener('click', (e) => {
  sound = !sound;
  e.currentTarget.textContent = sound ? 'Sound on' : 'Sound off';
  e.currentTarget.setAttribute('aria-pressed', String(sound));
  if (sound) beep();
});

live(async (event) => {
  if (event.type === 'snapshot') orders = await api('/api/orders');
  else if (event.data) orders = [...orders.filter((o) => o.id !== event.data.id), event.data].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  if (sound && (event.type === 'order.created' || event.type === 'order.updated')) beep(event.type === 'order.created' ? 880 : 520);
  render();
});
setInterval(render, 30000);
