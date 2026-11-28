// Waiter screen: pick a table, speak or type, review, confirm once.
import { boot, api, live, el, icon, rupees, toast, beep, $, MOD_LABELS, STATUS_LABEL } from './app.js';

// Same sentences as the parser tests, so judges can try the flow with no microphone.
const DEMO = [
  'table five ek paneer tikka masala kam teekha char roti do dal khichdi bina pyaaz',
  'table 5 do roti aur',
  'roti cancel karo',
  'dal do nahi teen',
  'टेबल पाँच एक पनीर टिक्का मसाला कम तीखा चार रोटी',
  'table seven two chicken biryani one veg soup one by two',
  'table three paneer',
  'table two dikka masala',
  'ek butter roti do jeera rice',
  'haan',
];
const TITLES = { new_order: 'New order', add_more: 'Add to table', remove: 'Remove', set_qty: 'Change quantity', modifier: 'Change request' };
const CHANGE_OP = { remove: 'remove', set_qty: 'set_qty', modifier: 'set_modifiers' };

const config = await boot();
const menu = await api('/api/menu');
const menuById = new Map(menu.map((m) => [m.id, m]));
const state = { tables: [], table: null, open: null, draft: null, busy: false, filter: 'all' };
const FILTERS = [['all', 'All'], ['free', 'Free'], ['sent', 'Sent'], ['preparing', 'Cooking'], ['ready', 'Ready'], ['served', 'Served']];

const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const heard = (text) => ($('#heard').textContent = text);

async function refreshTables() {
  state.tables = await api('/api/tables');
  renderTables();
}

async function loadOpen() {
  const t = state.tables.find((x) => x.number === state.table);
  state.open = t?.orderId ? await api(`/api/orders/${t.orderId}`) : null;
  renderPanel();
}

// Phones stack the floor above the order panel; after a tap, bring the mic into view.
const showPanel = () => matchMedia('(max-width: 899px)').matches && $('.order-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });

async function selectTable(n) {
  // A draft spoken for one table must never be sent to another.
  if (state.draft?.table && state.draft.table !== n) {
    state.draft = null;
    toast('Draft discarded: it was for another table');
  }
  state.table = n;
  renderTables();
  await loadOpen();
}

function renderTables() {
  const count = (f) => (f === 'all' ? state.tables.length : state.tables.filter((t) => t.status === f).length);
  $('#filters').replaceChildren(
    ...FILTERS.map(([f, label]) =>
      el('button', { class: 'btn small', 'aria-pressed': String(state.filter === f), onclick: () => { state.filter = f; renderTables(); } }, `${label} ${count(f)}`)),
  );
  const shown = state.tables.filter((t) => state.filter === 'all' || t.status === state.filter);
  $('#tables').replaceChildren(
    ...state.tables.filter((t) => shown.includes(t) || t.number === state.table).map((t) =>
      el('button', { class: 'table-btn', 'aria-pressed': String(t.number === state.table), 'aria-label': `Table ${t.number}, ${STATUS_LABEL[t.status]}${t.orderId ? `, ${rupees(t.totalPaise)}` : ''}`, onclick: () => selectTable(t.number).then(showPanel) },
        el('b', {}, `T${t.number}`),
        el('span', { class: `st st-${t.status}` }, STATUS_LABEL[t.status]),
        t.status === 'ready' && el('span', { class: 'pickup' }, el('span', { class: 'dot' }), 'pick up'),
        t.orderId && el('span', { class: 'mono' }, rupees(t.totalPaise)),
      ),
    ),
  );
}

function renderPanel() {
  const active = state.open?.lines.filter((l) => l.status === 'active') ?? [];
  $('#panel-eyebrow').textContent = state.table ? `Table ${state.table} · ${active.length ? 'open order' : 'no order yet'}` : 'No table selected';
  $('#panel-title').replaceChildren(
    ...(state.table ? ['Speak the ', el('em', {}, active.length ? 'next round.' : 'first order.')] : ['Pick a table or say ', el('em', {}, '"table five".')]),
  );
  $('#open-order').replaceChildren(
    active.length
      ? el('div', { class: 'sent-lines', 'aria-label': 'Already sent to the kitchen' },
        active.map((l) => el('p', { class: 'leader' }, `${l.quantity} ${l.name}`, el('i'), rupees(l.quantity * l.pricePaise))),
        el('p', { class: 'leader' }, el('b', {}, 'Sent so far'), el('i'), el('b', {}, rupees(state.open.totalPaise))))
      : '',
  );
  renderReview();
}

async function handleTranscript(text, alternatives, source, clip = null) {
  if (!text.trim()) return heard("Couldn't hear clearly. Please say it again");
  heard(`Heard: "${text}"`);
  let r;
  try {
    r = await api('/api/parse', { transcript: text, alternatives, tableNumber: state.table });
  } catch (err) {
    return toast(err.message, true);
  }
  if (r.intent === 'confirm') return state.draft ? send() : toast('Nothing to send yet');
  if (r.intent === 'reject') {
    state.draft = null;
    return renderReview();
  }
  if (r.table && r.table !== state.table) await selectTable(r.table);
  if (r.intent === 'table_only') return;
  if (!r.lines.length && !r.unclear.length) return heard(`Heard: "${text}". Not on the menu, please say it again`);
  state.draft = {
    intent: r.intent,
    op: CHANGE_OP[r.intent] ?? null,
    orderId: r.openOrderId,
    table: r.table ?? state.table,
    items: r.lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, modifiers: l.modifiers })),
    unclear: r.unclear,
    clientId: newId(),
    source,
  };
  renderReview();
  checkDraft(state.draft, text, clip);
}

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

// Second opinion from Gemini: recording (or text) vs parsed items vs menu. Runs once per draft.
async function checkDraft(d, transcript, clip) {
  if (!config.review) {
    d.check = { status: 'off' };
    return renderReview();
  }
  d.check = { status: 'pending' };
  renderReview();
  try {
    const blob = await clip;
    // About 700 KB of audio stays under the 1 MB request cap after base64.
    const audio = blob && blob.size < 700 * 1024 ? { mimeType: blob.type, data: await toBase64(blob) } : undefined;
    const r = await api('/api/review', { transcript, intent: d.intent, items: d.items, audio });
    d.check = { status: r.matches ? 'ok' : 'mismatch', ...r };
  } catch (err) {
    d.check = { status: 'error', message: err.message };
  }
  if (state.draft === d) renderReview();
}

function checkView(d) {
  const c = d.check;
  if (!c) return '';
  const note = (...text) => el('p', { class: 'check' }, ...text);
  if (c.status === 'off') return note('Gemini check: key not set');
  if (c.status === 'pending') return note('Gemini is checking the order…');
  if (c.status === 'error') return note(`Gemini check skipped: ${c.message}`);
  if (c.status === 'ok') return note(icon('check'), 'Gemini agrees with this order');
  if (c.status === 'kept') return note('Kept your version over Gemini');
  const use = () => {
    d.items = c.items.map((i) => ({ ...i, modifiers: [...i.modifiers] }));
    d.unclear = [];
    d.check = { status: 'ok' };
    renderReview();
  };
  const keep = () => {
    d.check = { status: 'kept' };
    renderReview();
  };
  return el('div', { class: 'ask', role: 'group', 'aria-label': 'Gemini found a mismatch' },
    el('strong', {}, 'Gemini heard something different'),
    c.heard && el('p', { class: 'hint' }, `Heard: "${c.heard}"`),
    c.issues.map((s) => el('p', { class: 'hint' }, s)),
    c.items.map((i) => el('p', { class: 'leader' }, `${i.quantity} ${menuById.get(i.menuItemId).name}`, el('i'), i.modifiers.map((m) => MOD_LABELS[m]?.en ?? m).join(', '))),
    el('div', { class: 'options' },
      c.items.length > 0 && el('button', { class: 'btn small', onclick: use }, "Use Gemini's items"),
      el('button', { class: 'btn small', onclick: keep }, 'Keep mine'),
    ),
  );
}

function lineView(item, d) {
  const m = menuById.get(item.menuItemId);
  const bump = (delta) => {
    item.quantity = Math.min(50, Math.max(1, item.quantity + delta));
    renderReview();
  };
  const remove = () => {
    d.items.splice(d.items.indexOf(item), 1);
    renderReview();
  };
  const showQty = d.op !== 'remove' && d.op !== 'set_modifiers';
  return el('div', { class: 'review-line' },
    showQty && el('button', { class: 'btn icon-btn', 'aria-label': 'Less', onclick: () => bump(-1) }, icon('minus')),
    showQty && el('span', { class: 'qty' }, item.quantity),
    showQty && el('button', { class: 'btn icon-btn', 'aria-label': 'More', onclick: () => bump(1) }, icon('plus')),
    el('div', { class: 'name' },
      d.op === 'remove' ? `Remove ${m.name}` : d.op === 'set_qty' ? `${m.name}: set to ${item.quantity}` : m.name,
      item.modifiers.length > 0 && el('div', { class: 'chips' }, item.modifiers.map((c) => el('span', { class: 'chip' }, MOD_LABELS[c]?.en ?? c))),
    ),
    !d.op && el('span', { class: 'mono' }, rupees(m.pricePaise * item.quantity)),
    el('button', { class: 'btn icon-btn', 'aria-label': `Drop ${m.name}`, onclick: remove }, icon('bin')),
  );
}

function askView(u, d) {
  const resolve = (menuItemId) => {
    d.unclear.splice(d.unclear.indexOf(u), 1);
    if (menuItemId) d.items.push({ menuItemId, quantity: u.quantity, modifiers: u.modifiers });
    renderReview();
  };
  return el('div', { class: 'ask', role: 'group', 'aria-label': `Which one for ${u.text}` },
    el('strong', {}, `Which one? (${u.text})`),
    el('div', { class: 'options' },
      u.options.map((id) => {
        const m = menuById.get(id);
        return el('button', { class: 'btn small', onclick: () => resolve(id) }, m.name, el('span', { class: 'mono' }, rupees(m.pricePaise)));
      }),
      el('button', { class: 'btn small', onclick: () => resolve(null) }, 'None of these'),
    ),
  );
}

function renderReview() {
  const d = state.draft;
  if (!d) return $('#review').replaceChildren();
  const total = d.items.reduce((s, i) => s + menuById.get(i.menuItemId).pricePaise * i.quantity, 0);
  const mismatch = d.check?.status === 'mismatch';
  const blocked = state.busy || mismatch || d.unclear.length > 0 || d.items.length === 0 || !state.table;
  $('#review').replaceChildren(el('div', { class: 'review' },
    el('h3', {}, TITLES[d.intent] ?? 'Order'),
    d.items.map((i) => lineView(i, d)),
    d.unclear.map((u) => askView(u, d)),
    checkView(d),
    !d.op && el('div', { class: 'total' }, el('span', {}, 'Total'), el('span', { class: 'mono' }, rupees(total))),
    el('p', { class: 'hint' }, !state.table ? 'Pick a table first' : mismatch ? "Use Gemini's items or keep yours, then send" : d.unclear.length ? 'Pick one option above, then send' : 'Say "haan" or tap Send'),
    el('div', { class: 'actions' },
      el('button', { class: 'btn primary', disabled: blocked, onclick: send }, icon('check'), 'Send to kitchen'),
      el('button', { class: 'btn', onclick: () => { state.draft = null; renderReview(); } }, 'Discard'),
    ),
  ));
}

async function send() {
  const d = state.draft;
  if (!d || state.busy || d.check?.status === 'mismatch' || d.unclear.length || !d.items.length || !state.table) return;
  state.busy = true;
  renderReview();
  try {
    if (d.op) {
      if (!d.orderId) throw new Error('This table has no open order');
      await api(`/api/orders/${d.orderId}/changes`, {
        clientChangeId: d.clientId,
        ops: d.items.map((i) => ({ op: d.op, menuItemId: i.menuItemId, quantity: i.quantity, modifiers: i.modifiers })),
      });
    } else {
      await api('/api/orders/confirm', { clientOrderId: d.clientId, tableNumber: state.table, source: d.source, lines: d.items });
    }
    state.draft = null;
    navigator.vibrate?.(30);
    toast('Sent to kitchen');
    await refreshTables();
    await loadOpen();
  } catch (err) {
    // The draft keeps its client id, so sending again can never duplicate the order.
    toast(err.message, true);
  } finally {
    state.busy = false;
    renderReview();
  }
}

const MIC_ERRORS = {
  'not-allowed': 'Microphone blocked. Allow it in the browser, or type the order.',
  'service-not-allowed': 'Speech service blocked by this browser. Use Google Chrome or Edge, or type the order.',
  network: 'Speech service unreachable. Brave and Linux Chromium builds lack it: use Google Chrome or Edge, or type the order.',
  'audio-capture': 'No microphone found. Plug one in, or type the order.',
  'no-speech': "Didn't hear anything. Hold the button and speak.",
  'language-not-supported': 'This language is not supported here. Pick another, or type the order.',
  aborted: 'Listening stopped.',
};

// Records the same speech for the Gemini check. Any failure just means a text-only check.
function recordClip() {
  const started = navigator.mediaDevices?.getUserMedia({ audio: true })
    .then((stream) => {
      const rec = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const done = new Promise((resolve) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType }));
      });
      rec.start();
      return { stream, rec, done };
    })
    .catch(() => null);
  return async () => {
    const r = await started;
    if (!r) return null;
    if (r.rec.state !== 'inactive') r.rec.stop();
    const blob = await r.done;
    r.stream.getTracks().forEach((t) => t.stop());
    return blob.size ? blob : null;
  };
}

// Press and hold to talk, using the browser's speech recognition.
function setupMic() {
  const mic = $('#mic');
  mic.append(icon('mic'));
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    mic.disabled = true;
    mic.title = 'Speech not supported in this browser. Use Chrome, or type the order.';
    return;
  }
  let rec = null;
  const start = () => {
    if (rec) return;
    rec = new SR();
    rec.lang = $('#lang').value;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.continuous = false;
    let finals = [];
    let failed = false;
    // Phones give the mic to one user at a time: recording the clip starves speech recognition,
    // so touch devices get a text-only Gemini check.
    const canRecord = config.review && window.MediaRecorder && !matchMedia('(pointer: coarse)').matches;
    const stopClip = canRecord ? recordClip() : null;
    rec.onresult = (e) => {
      finals = [];
      let interim = '';
      for (const res of e.results) {
        if (res.isFinal) finals.push(res);
        else interim += res[0].transcript;
      }
      heard(interim || finals.map((r) => r[0].transcript).join(' '));
    };
    rec.onerror = (e) => {
      failed = true;
      heard(MIC_ERRORS[e.error] ?? `Speech error: ${e.error}. Type the order instead.`);
    };
    rec.onend = () => {
      mic.classList.remove('listening');
      $('#mic-caption').textContent = 'Hold and speak';
      rec = null;
      // Always stop, so the mic is released even when nothing was heard.
      const clip = stopClip?.() ?? null;
      if (!finals.length) {
        if (!failed) heard("Didn't catch that. Keep holding the button while you speak.");
        return;
      }
      const alts = finals.length === 1 ? Array.from(finals[0], (a) => a.transcript) : [finals.map((r) => r[0].transcript).join(' ')];
      handleTranscript(alts[0], alts.slice(1), 'voice', clip);
    };
    mic.classList.add('listening');
    $('#mic-caption').textContent = 'Listening… release to send';
    navigator.vibrate?.(30);
    heard('Listening…');
    try {
      rec.start();
    } catch (err) {
      rec = null;
      stopClip?.();
      mic.classList.remove('listening');
      heard(`Could not start the microphone: ${err.message}`);
    }
  };
  const stop = () => rec?.stop();
  mic.addEventListener('pointerdown', (e) => {
    // Capture so a small finger or mouse drift off the button does not end the recording.
    mic.setPointerCapture(e.pointerId);
    start();
  });
  ['pointerup', 'pointercancel'].forEach((ev) => mic.addEventListener(ev, stop));
  mic.addEventListener('contextmenu', (e) => e.preventDefault());
  mic.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) start();
  });
  mic.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') stop();
  });
}

$('#typed').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#typed-input');
  handleTranscript(input.value, [], 'typed');
  input.value = '';
});
$('#demo').append(...DEMO.map((s) => el('option', { value: s }, s)));
$('#demo').addEventListener('change', (e) => {
  if (e.target.value) handleTranscript(e.target.value, [], 'demo');
  e.target.value = '';
});

setupMic();
renderPanel();
live(async (event) => {
  if (event.type === 'order.status' && event.data.status === 'ready') {
    const msg = `Table ${event.data.tableNumber} is ready`;
    toast(msg);
    try {
      beep(660, 250);
    } catch {
      // Audio blocked until the first tap.
    }
    speechSynthesis?.speak(new SpeechSynthesisUtterance(msg));
  }
  await refreshTables();
  if (event.type === 'snapshot' || event.data?.tableNumber === state.table) await loadOpen();
});
