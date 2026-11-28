// Waiter app main module: pick a table, speak or type, review once, send.
// Loaded by app.js; see there for the service worker and the offline fallback.
// Sign-in, API calls and the live socket reuse /js/app.js so auth behaves the same on every page.
import { boot, api, live, el, rupees } from '/js/app.js';
import { setupMic, MIC_MSG } from '/w/mic.js';
import { reviewCard, orderPanel, draftTotal } from '/w/review.js';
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

// Server status to the word the waiter sees, and the tint that goes with it.
const WORD = { free: 'free', sent: 'sent', preparing: 'cooking', ready: 'ready', served: 'served' };
const TONE = { free: 'free', sent: 'info', preparing: 'warn', ready: 'ok', served: 'free' };

// Intents that edit an open order go to /changes with this op; the rest go to /confirm.
const CHANGE_OP = { remove: 'remove', set_qty: 'set_qty', modifier: 'set_modifiers' };

const MIC_WORD = { idle: 'Hold to speak', listening: 'Listening…', processing: 'Working…', off: 'Voice off' };

const MSG = {
  start: 'Tap a table, then hold the mic and speak.',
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
  review: byId('review'),
  tablesView: byId('tables-view'),
  tablesTitle: byId('tables-title'),
  tables: byId('tables'),
  order: byId('order'),
  current: byId('current'),
  status: byId('status'),
  heard: byId('heard'),
  mic: byId('mic'),
  micWord: byId('mic-word'),
  send: byId('send'),
  discard: byId('discard'),
  typed: byId('typed'),
  typedInput: byId('typed-input'),
  typeToggle: byId('type-toggle'),
  demo: byId('demo'),
  toast: byId('toast'),
};

const state = {
  menu: new Map(),
  tables: [],
  table: null,
  open: null,
  draft: null,
  busy: false,
};

const newId = () => crypto.randomUUID?.()
  ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

// ---- messages ----

function say(text, tone = '') {
  ui.status.textContent = text;
  ui.status.dataset.tone = tone;
}

function heard(text) {
  ui.heard.textContent = text ? `Heard: "${text}"` : '';
}

function setMic(mode) {
  ui.mic.dataset.state = mode;
  ui.micWord.textContent = MIC_WORD[mode];
  ui.mic.setAttribute('aria-label', mode === 'idle' ? 'Hold to speak' : MIC_WORD[mode]);
}

let toastTimer;
function toast(text) {
  clearTimeout(toastTimer);
  ui.toast.textContent = text;
  ui.toast.hidden = false;
  toastTimer = setTimeout(() => (ui.toast.hidden = true), TOAST_MS);
}

// ---- tables and open order ----

const tableInfo = (n) => state.tables.find((t) => t.number === n);
const tableWord = (n) => WORD[tableInfo(n)?.status] ?? 'free';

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
  if (!state.draft) say(`Table ${n}. Hold the mic and speak the order.`);
  else hint();
  render();
}

function tableButton(t) {
  const word = WORD[t.status] ?? t.status;
  return el('button', {
    type: 'button',
    class: 'table',
    'data-tone': TONE[t.status] ?? 'free',
    'aria-pressed': String(t.number === state.table),
    'aria-label': `Table ${t.number}, ${word}`,
    onclick: () => tapTable(t.number),
  },
  el('span', { class: 'table-num', 'aria-hidden': 'true' }, String(t.number)),
  el('span', { class: 'table-word', 'aria-hidden': 'true' }, word));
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

// The total also goes in the status line, so it is visible even when the card scrolls.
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

// Called after the waiter edits the draft by hand.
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
    ui.main.scrollTop = 0;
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
}

// ---- render ----

function renderTables() {
  if (!state.tables.length) {
    ui.tables.replaceChildren(el('p', { class: 'hint' }, 'No tables yet.'));
    return;
  }
  ui.tables.replaceChildren(...state.tables.map(tableButton));
}

function renderCurrent() {
  if (!state.table) {
    ui.current.replaceChildren('No table selected');
    return;
  }
  ui.current.replaceChildren(el('strong', {}, `Table ${state.table}`), ` · ${tableWord(state.table)}`);
}

function renderMain() {
  const d = state.draft;
  ui.review.hidden = !d;
  if (d) {
    ui.review.replaceChildren(reviewCard(d, { menu: state.menu, table: state.table, open: state.open, ...edits }));
  } else {
    ui.review.replaceChildren();
  }
  // While reviewing, the grid only shows when a table still has to be picked.
  const needTable = d && d.mode === 'confirm' && !state.table;
  ui.tablesView.hidden = Boolean(d) && !needTable;
  ui.tablesTitle.textContent = needTable ? 'Pick a table' : 'Tables';
  ui.order.hidden = Boolean(d) || !state.table;
  ui.order.replaceChildren(ui.order.hidden ? '' : orderPanel(state.table, tableWord(state.table), state.open));
}

function renderActions() {
  const d = state.draft;
  ui.send.hidden = !d;
  ui.discard.hidden = !d;
  ui.current.hidden = Boolean(d);
  ui.send.disabled = Boolean(blockReason());
  ui.discard.disabled = state.busy;
  ui.send.textContent = state.busy ? 'Sending…' : 'Send';
}

function render() {
  renderTables();
  renderCurrent();
  renderMain();
  renderActions();
}

// ---- typed and demo fallbacks ----

function openTyped(focus) {
  ui.typed.hidden = false;
  ui.typeToggle.setAttribute('aria-expanded', 'true');
  ui.typeToggle.textContent = 'Hide typing';
  if (focus) ui.typedInput.focus();
}

function closeTyped() {
  ui.typed.hidden = true;
  ui.typeToggle.setAttribute('aria-expanded', 'false');
  ui.typeToggle.textContent = 'Type instead';
}

function setupControls() {
  ui.typeToggle.addEventListener('click', () => (ui.typed.hidden ? openTyped(true) : closeTyped()));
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
  ui.send.addEventListener('click', send);
  ui.discard.addEventListener('click', discard);
}

// ---- start ----

setMic('idle');
setupControls();
setupSound(byId('sound'));
watchConnection(byId('conn'), byId('offline'));
const readyAlert = setupReadyBanner(byId('banner'), byId('banner-text'), byId('banner-ok'));
const voiceOn = setupMic(ui.mic, {
  setMic,
  say,
  heard,
  openTyped,
  isBusy: () => state.busy,
  onText: (text, alts) => handleTranscript(text, alts, 'voice'),
});
render();

try {
  await boot({ signIn: true });
  const [menu] = await Promise.all([api('/api/menu'), refreshTables()]);
  state.menu = new Map(menu.map((m) => [m.id, m]));
  render();
  if (voiceOn) say(MSG.start);
  live(async (event) => {
    if (event.type !== 'snapshot' && !event.type?.startsWith('order.')) return;
    if (event.type === 'order.status' && event.data?.status === 'ready') readyAlert(event.data.tableNumber);
    await refreshTables();
    if (state.table && (event.type === 'snapshot' || event.data?.tableNumber === state.table)) await loadOpen();
    // Re-render the grid and panel only, so an open review card keeps its focus.
    renderTables();
    renderCurrent();
    if (!state.draft) renderMain();
  });
} catch {
  say(MSG.offline, 'err');
  ui.tables.replaceChildren(el('p', { class: 'hint' }, 'Tables will appear when the server is reachable.'));
}
