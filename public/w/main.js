// Waiter app main module: pick a table, speak or type, review once, send.
// Loaded by app.js; see there for the service worker and the offline fallback.
// Self-contained: sign-in, API and socket live in /w/ (auth.js, net.js); no website code is imported.
import { el, rupees, STATUS_LABEL } from '/w/lib.js';
import { api, live } from '/w/net.js';
import { signIn } from '/w/auth.js';
import { setupMic, MIC_MSG } from '/w/mic.js';
import { reviewCard, sentLines, draftTotal } from '/w/review.js';
import { setupSound, setupReadyBanner, watchConnection } from '/w/alerts.js';

// Same sentences as the parser tests, so the flow works with no microphone.
const DEMO = [
  'table five ek paneer tikka masala kam teekha char roti do dal khichdi bina pyaaz',
  'table 5 do roti aur',
  'roti cancel karo',
  'dal do nahi teen',
  'dal khichdi kam teekha',
  'टेबल पाँच एक पनीर टिक्का मसाला कम तीखा चार रोटी',
  'table seven two chicken biryani one veg soup one by two',
  'table three paneer',
  'table two dikka masala',
  'ek butter roti do jeera rice',
  'haan',
  'हाँ',
  'theek hai',
  'nahi',
  'dobara',
];

const FILTERS = [
  ['all', 'All'],
  ['free', 'Free'],
  ['sent', 'Sent'],
  ['preparing', 'Cooking'],
  ['ready', 'Ready'],
  ['served', 'Served'],
];

// Intents that edit an open order go to /changes with this op; the rest go to /confirm.
const CHANGE_OP = { remove: 'remove', set_qty: 'set_qty', modifier: 'set_modifiers' };

const MIC_WORD = {
  idle: 'Hold and speak',
  listening: 'Listening…',
  processing: 'Working…',
  off: 'Voice off',
};

const MSG = {
  processing: 'Got it. Matching the menu…',
  notMenu: 'Not on the menu. Try again or type it.',
  offline: "Can't reach the server. Check the connection and try again.",
  confirmHint: 'Say "haan" or tap Send.',
  finishFirst: 'Finish this one first: say "haan" to send or "nahi" to discard.',
  nothingToSend: 'Nothing to send yet. Say the order first.',
  nothingToDiscard: 'Nothing to discard.',
  discarded: 'Discarded. Nothing was sent.',
  empty: 'List is empty, so it was closed.',
};

const MAX_QTY = 50;
const TOAST_MS = 2600;

const byId = (id) => document.getElementById(id);
const ui = {
  main: byId('main'),
  floorCount: byId('floor-count'),
  filters: byId('filters'),
  tables: byId('tables'),
  orderPanel: document.querySelector('.order-panel'),
  panelEyebrow: byId('panel-eyebrow'),
  panelTitle: byId('panel-title'),
  openOrder: byId('open-order'),
  review: byId('review'),
  status: byId('status'),
  heard: byId('heard'),
  mic: byId('mic'),
  micCaption: byId('mic-caption'),
  typed: byId('typed'),
  typedInput: byId('typed-input'),
  lang: byId('lang'),
  demo: byId('demo'),
  toast: byId('toast'),
};

const state = {
  menu: new Map(),
  tables: [],
  table: null,
  open: null,
  draft: null,
  filter: 'all',
  busy: false,
};

const newId = () => crypto.randomUUID?.()
  ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

// ---- messages ----

function say(text = '', tone = '') {
  ui.status.textContent = text;
  ui.status.dataset.tone = tone;
}

function heard(text) {
  ui.heard.textContent = text ? `Heard: "${text}"` : '';
}

function setMic(mode) {
  ui.mic.dataset.state = mode;
  ui.micCaption.textContent = MIC_WORD[mode];
  ui.mic.setAttribute('aria-label', mode === 'idle' ? 'Hold and speak' : MIC_WORD[mode]);
}

let toastTimer;
function toast(text, isError = false) {
  clearTimeout(toastTimer);
  ui.toast.textContent = text;
  ui.toast.className = isError ? 'toast err' : 'toast';
  ui.toast.hidden = false;
  toastTimer = setTimeout(() => (ui.toast.hidden = true), TOAST_MS);
}

const showPanel = () => {
  if (matchMedia('(max-width: 899px)').matches) {
    ui.orderPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

// ---- tables and open order ----

const tableInfo = (n) => state.tables.find((t) => t.number === n);

async function refreshTables() {
  state.tables = await api('/api/tables');
}

async function loadOpen() {
  const t = tableInfo(state.table);
  state.open = t?.orderId ? await api(`/api/orders/${t.orderId}`) : null;
}

async function selectTable(n) {
  state.table = n;
  await loadOpen();
}

async function tapTable(n) {
  await selectTable(n);
  if (state.draft) hint();
  else say('');
  render();
  showPanel();
}

function tableButton(t) {
  const statusLabel = STATUS_LABEL[t.status] ?? t.status;
  return el('button', {
    type: 'button',
    class: 'table-btn',
    'aria-pressed': String(t.number === state.table),
    'aria-label': `Table ${t.number}, ${statusLabel}${t.orderId ? `, ${rupees(t.totalPaise)}` : ''}`,
    onclick: () => tapTable(t.number),
  },
  el('b', {}, `T${t.number}`),
  el('span', { class: `st st-${t.status}` }, statusLabel),
  t.status === 'ready' && el('span', { class: 'pickup' }, el('span', { class: 'dot' }), 'pick up'),
  t.orderId && el('span', { class: 'mono' }, rupees(t.totalPaise)));
}

// ---- the draft ----

const hasContent = (d) => d.items.length + d.unclear.length > 0;
const sameMods = (a, b) => [...a].sort().join() === [...b].sort().join();

// Same dish with the same requests merges into one line instead of two.
function addItem(d, item) {
  const twin = d.mode === 'confirm'
    ? d.items.find((i) => i.menuItemId === item.menuItemId && sameMods(i.modifiers, item.modifiers))
    : null;
  if (twin) twin.quantity = Math.min(MAX_QTY, twin.quantity + item.quantity);
  else d.items.push({ menuItemId: item.menuItemId, quantity: item.quantity, modifiers: [...item.modifiers] });
}

function newDraft(r, source) {
  const op = CHANGE_OP[r.intent] ?? null;
  const d = {
    mode: op ? 'changes' : 'confirm',
    intent: r.intent,
    op,
    orderId: r.openOrderId ?? null,
    table: r.table ?? state.table,
    items: [],
    unclear: [...r.unclear],
    // One id per draft, kept across failed sends, so a resend can never duplicate the order.
    clientId: newId(),
    source,
  };
  r.lines.forEach((l) => addItem(d, l));
  return d;
}

// Why Send is off right now, or null when it can go.
function blockReason() {
  const d = state.draft;
  if (!d) return MSG.nothingToSend;
  if (state.busy) return 'Sending…';
  if (d.unclear.length) return 'Choose a dish first.';
  if (!d.items.length) return 'Nothing to send. Speak or type the order.';
  if (d.mode === 'confirm' && !state.table) return 'Pick a table first.';
  return null;
}

function hint() {
  const reason = blockReason();
  if (reason) {
    say(reason, 'err');
    return;
  }
  const d = state.draft;
  const money = d.mode === 'confirm' ? `${d.intent === 'add_more' ? 'Adds' : 'Total'} ${rupees(draftTotal(d, state.menu))}. ` : '';
  say(money + MSG.confirmHint);
}

function afterEdit() {
  if (state.draft && !hasContent(state.draft)) {
    state.draft = null;
    say(MSG.empty);
  } else {
    hint();
  }
  render();
}

const edits = {
  bump(item, delta) {
    item.quantity = Math.min(MAX_QTY, Math.max(1, item.quantity + delta));
    afterEdit();
  },
  drop(item) {
    const d = state.draft;
    d.items.splice(d.items.indexOf(item), 1);
    afterEdit();
  },
  pick(u, menuItemId) {
    const d = state.draft;
    d.unclear.splice(d.unclear.indexOf(u), 1);
    if (menuItemId) addItem(d, { menuItemId, quantity: u.quantity, modifiers: u.modifiers });
    afterEdit();
  },
};

function discard() {
  state.draft = null;
  say(MSG.discarded);
  render();
}

function opFor(d, item) {
  if (d.op === 'remove') return { op: 'remove', menuItemId: item.menuItemId };
  if (d.op === 'set_qty') return { op: 'set_qty', menuItemId: item.menuItemId, quantity: item.quantity };
  return { op: 'set_modifiers', menuItemId: item.menuItemId, modifiers: item.modifiers };
}

async function send() {
  const d = state.draft;
  if (!d || blockReason()) return;
  state.busy = true;
  say('Sending…');
  render();
  const table = d.mode === 'changes' ? d.table : state.table;
  try {
    if (d.mode === 'changes') {
      if (!d.orderId) throw new Error(`table ${table} has no open order`);
      await api(`/api/orders/${d.orderId}/changes`, { clientChangeId: d.clientId, ops: d.items.map((i) => opFor(d, i)) });
    } else {
      await api('/api/orders/confirm', { clientOrderId: d.clientId, tableNumber: table, source: d.source, lines: d.items });
    }
    state.draft = null;
    navigator.vibrate?.(60);
    toast('Sent to kitchen');
    say(`Table ${table} sent to kitchen.`, 'ok');
    heard('');
    await refreshTables();
    await loadOpen();
  } catch (err) {
    // The draft and its id stay, so tapping Send again is safe.
    const reason = err.message === 'Failed to fetch' ? 'no connection' : err.message;
    toast(`Not sent: ${reason}`, true);
    say(`Not sent: ${reason}. Tap Send to try again.`, 'err');
  } finally {
    state.busy = false;
    render();
  }
}

// Fold a parse result into the draft. Returns the message to show.
async function absorb(r, source) {
  const d = state.draft;
  const busyDraft = d && hasContent(d);
  if (busyDraft && r.table && r.table !== (d.mode === 'changes' ? d.table : state.table)) return [MSG.finishFirst, 'err'];
  if (r.table && r.table !== state.table) await selectTable(r.table);
  if (r.intent === 'table_only') return [`Table ${r.table} selected.`, 'ok'];
  if (!r.lines.length && !r.unclear.length) return [MSG.notMenu, 'err'];
  if (CHANGE_OP[r.intent] && !r.openOrderId) return [`Table ${r.table ?? state.table} has no open order to change.`, 'err'];

  if (!busyDraft) {
    state.draft = newDraft(r, source);
    return null;
  }
  // Only plain additions join an open draft; a change on top of a new order would be ambiguous.
  if (d.mode !== 'confirm' || CHANGE_OP[r.intent]) return [MSG.finishFirst, 'err'];
  r.lines.forEach((l) => addItem(d, l));
  d.unclear.push(...r.unclear);
  return ['Added to the list.', 'ok'];
}

async function handleTranscript(text, alternatives = [], source = 'voice') {
  const transcript = text.trim();
  if (!transcript) {
    say(MIC_MSG.noHear, 'err');
    setMic(ui.mic.disabled ? 'off' : 'idle');
    return;
  }
  heard(transcript);
  state.busy = true;
  setMic('processing');
  say(MSG.processing);
  let then = null;
  try {
    const body = { transcript, alternatives };
    if (state.table) body.tableNumber = state.table;
    const r = await api('/api/parse', body);
    if (r.intent === 'confirm') {
      then = state.draft ? send : () => say(MSG.nothingToSend, 'err');
    } else if (r.intent === 'reject') {
      then = state.draft ? discard : () => say(MSG.nothingToDiscard);
    } else {
      const msg = await absorb(r, source);
      then = msg ? () => say(...msg) : hint;
    }
  } catch (err) {
    then = () => say(err.message === 'Failed to fetch' ? MSG.offline : `Something went wrong: ${err.message}`, 'err');
  } finally {
    state.busy = false;
    setMic(ui.mic.disabled ? 'off' : 'idle');
  }
  then?.();
  render();
  if (state.draft && matchMedia('(max-width: 899px)').matches) {
    ui.review.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

// ---- render ----

function renderTables() {
  ui.floorCount.textContent = `Floor · ${state.tables.length} tables`;
  const count = (f) => (f === 'all' ? state.tables.length : state.tables.filter((t) => t.status === f).length);
  ui.filters.replaceChildren(
    ...FILTERS.map(([f, label]) =>
      el('button', {
        type: 'button',
        class: 'btn small',
        'aria-pressed': String(state.filter === f),
        onclick: () => {
          state.filter = f;
          renderTables();
        },
      }, `${label} ${count(f)}`)),
  );
  if (!state.tables.length) {
    ui.tables.replaceChildren(el('p', { class: 'hint' }, 'No tables yet.'));
    return;
  }
  const shown = state.tables.filter((t) => state.filter === 'all' || t.status === state.filter);
  ui.tables.replaceChildren(
    ...state.tables.filter((t) => shown.includes(t) || t.number === state.table).map(tableButton),
  );
}

function renderPanel() {
  const active = state.open?.lines.filter((l) => l.status === 'active') ?? [];
  ui.panelEyebrow.textContent = state.table
    ? `Table ${state.table} · ${active.length ? 'open order' : 'no order yet'}`
    : 'No table selected';
  ui.panelTitle.replaceChildren(
    ...(state.table
      ? ['Speak the ', el('em', {}, active.length ? 'next round.' : 'first order.')]
      : ['Pick a table or say ', el('em', {}, '"table five".')]),
  );
  ui.openOrder.replaceChildren(sentLines(state.open));

  const d = state.draft;
  ui.review.hidden = !d;
  if (d) {
    ui.review.replaceChildren(reviewCard(d, {
      menu: state.menu,
      table: state.table,
      open: state.open,
      busy: state.busy,
      blockReason: blockReason(),
      ...edits,
      send,
      discard,
    }));
  } else {
    ui.review.replaceChildren();
  }
}

function render() {
  renderTables();
  renderPanel();
}

// ---- typed and demo fallbacks ----

function setupControls() {
  ui.typed.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ui.typedInput.value;
    ui.typedInput.value = '';
    handleTranscript(text, [], 'typed');
  });
  ui.demo.append(...DEMO.map((s) => el('option', { value: s }, s)));
  ui.demo.addEventListener('change', () => {
    const text = ui.demo.value;
    ui.demo.value = '';
    if (text) handleTranscript(text, [], 'demo');
  });
}

// ---- start ----

setMic('idle');
setupControls();
setupSound(byId('sound'));
watchConnection(byId('conn'), byId('offline'));
const readyAlert = setupReadyBanner(byId('banner'), byId('banner-text'), byId('banner-ok'));
setupMic(ui.mic, {
  setMic,
  say,
  heard,
  focusTyped: () => ui.typedInput.focus(),
  getLang: () => ui.lang.value,
  isBusy: () => state.busy,
  onText: (text, alts) => handleTranscript(text, alts, 'voice'),
});
render();

try {
  await signIn(ui.main, byId('who'));
  const [menu] = await Promise.all([api('/api/menu'), refreshTables()]);
  state.menu = new Map(menu.map((m) => [m.id, m]));
  render();
  live(async (event) => {
    if (event.type !== 'snapshot' && !event.type?.startsWith('order.')) return;
    if (event.type === 'order.status' && event.data?.status === 'ready') readyAlert(event.data.tableNumber);
    await refreshTables();
    if (state.table && (event.type === 'snapshot' || event.data?.tableNumber === state.table)) await loadOpen();
    renderTables();
    if (!state.draft) renderPanel();
  });
} catch {
  say(MSG.offline, 'err');
  ui.tables.replaceChildren(el('p', { class: 'hint' }, 'Tables will appear when the server is reachable.'));
}
