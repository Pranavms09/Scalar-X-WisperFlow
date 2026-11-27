// Waiter app, step 1: tables grid and press-and-hold mic (typed and demo fallbacks).
// Sign-in, API calls and the live socket reuse /js/app.js so auth behaves the same on every page.
import { boot, api, live, el } from '/js/app.js';

// Same sentences as the parser tests, so the flow works with no microphone.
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

// Server status to the word the waiter sees, and the tint that goes with it.
const WORD = { free: 'free', sent: 'sent', preparing: 'cooking', ready: 'ready', served: 'served' };
const TONE = { free: 'free', sent: 'info', preparing: 'warn', ready: 'ok', served: 'free' };

const MIC_WORD = {
  idle: 'Hold to speak',
  listening: 'Listening…',
  processing: 'Working…',
  off: 'Voice off',
};

const MSG = {
  start: 'Tap a table, then hold the mic and speak.',
  listening: 'Listening… let go when you finish.',
  processing: 'Got it. Matching the menu…',
  noHear: "Couldn't hear clearly. Please say it again.",
  tooShort: 'Keep holding the mic while you speak.',
  blocked: 'Microphone is blocked. Allow it in the browser, or type the order.',
  noVoice: 'Voice works in Chrome. Type the order instead.',
  network: 'Voice needs internet. Type the order instead.',
  notMenu: 'Not on the menu. Try again or type it.',
  offline: "Can't reach the server. Check the connection and try again.",
};

const SPEECH_LANG = 'hi-IN';
const MIN_HOLD_MS = 400;

const byId = (id) => document.getElementById(id);
const ui = {
  tables: byId('tables'),
  current: byId('current'),
  status: byId('status'),
  heard: byId('heard'),
  mic: byId('mic'),
  micWord: byId('mic-word'),
  typed: byId('typed'),
  typedInput: byId('typed-input'),
  typeToggle: byId('type-toggle'),
  demo: byId('demo'),
};

const state = { tables: [], table: null, draft: null, busy: false };

// ---- messages ----

function say(text, tone = '') {
  ui.status.textContent = text;
  ui.status.dataset.tone = tone;
}

function setMic(mode) {
  ui.mic.dataset.state = mode;
  ui.micWord.textContent = MIC_WORD[mode];
  ui.mic.setAttribute('aria-label', mode === 'idle' ? 'Hold to speak' : MIC_WORD[mode]);
}

// ---- tables ----

function tableInfo(n) {
  return state.tables.find((t) => t.number === n);
}

function renderTables() {
  if (!state.tables.length) {
    ui.tables.replaceChildren(el('p', { class: 'hint' }, 'No tables yet.'));
    return;
  }
  ui.tables.replaceChildren(...state.tables.map(tableButton));
  renderCurrent();
}

function tableButton(t) {
  const word = WORD[t.status] ?? t.status;
  return el('button', {
    type: 'button',
    class: 'table',
    'data-tone': TONE[t.status] ?? 'free',
    'aria-pressed': String(t.number === state.table),
    'aria-label': `Table ${t.number}, ${word}`,
    onclick: () => selectTable(t.number, true),
  },
  el('span', { class: 'table-num', 'aria-hidden': 'true' }, String(t.number)),
  el('span', { class: 'table-word', 'aria-hidden': 'true' }, word));
}

function renderCurrent() {
  if (!state.table) {
    ui.current.replaceChildren('No table selected');
    return;
  }
  const t = tableInfo(state.table);
  const word = WORD[t?.status] ?? 'free';
  ui.current.replaceChildren(el('strong', {}, `Table ${state.table}`), ` · ${word}`);
}

function selectTable(n, fromTap = false) {
  state.table = n;
  renderTables();
  if (fromTap) say(`Table ${n}. Hold the mic and speak the order.`);
}

async function refreshTables() {
  state.tables = await api('/api/tables');
  renderTables();
}

// ---- transcript to parse ----

async function handleTranscript(text, alternatives = []) {
  const transcript = text.trim();
  if (!transcript) {
    say(MSG.noHear, 'err');
    setMic('idle');
    return;
  }
  ui.heard.textContent = `Heard: "${transcript}"`;
  state.busy = true;
  setMic('processing');
  say(MSG.processing);
  try {
    const body = { transcript, alternatives };
    if (state.table) body.tableNumber = state.table;
    const result = await api('/api/parse', body);
    if (result.table) selectTable(result.table);
    state.draft = result;
    say(...summary(result));
  } catch (err) {
    say(err.message === 'Failed to fetch' ? MSG.offline : `Something went wrong: ${err.message}`, 'err');
  } finally {
    state.busy = false;
    setMic(ui.mic.disabled ? 'off' : 'idle');
  }
}

// One friendly line about what the parser understood. The review card replaces this in step 2.
function summary(r) {
  // New orders carry lines; remove / change intents carry ops. Never both for one dish.
  const items = r.lines.length || r.ops.length;
  const unsure = r.unclear.length;
  if (r.intent === 'table_only') return [`Table ${r.table} selected.`, 'ok'];
  if (!items && !unsure) return [MSG.notMenu, 'err'];
  if (!state.table) return ['Which table? Tap one, or say "table five".', 'err'];
  const parts = [];
  if (items) parts.push(`${items} ${items === 1 ? 'item' : 'items'} understood`);
  if (unsure) parts.push(`${unsure} needs a choice`);
  return [`${parts.join(', ')}.`, 'ok'];
}

// ---- mic: press and hold, using the browser's speech recognition ----

function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    ui.mic.disabled = true;
    ui.mic.title = MSG.noVoice;
    setMic('off');
    say(MSG.noVoice);
    openTyped(false);
    return;
  }

  let rec = null;
  let pressedAt = 0;
  let finals = [];
  let failed = false;

  const start = () => {
    if (rec || state.busy) return;
    pressedAt = Date.now();
    finals = [];
    failed = false;
    rec = new SR();
    rec.lang = SPEECH_LANG;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.continuous = true;
    rec.onresult = (e) => {
      finals = [];
      let interim = '';
      for (const res of e.results) {
        if (res.isFinal) finals.push(res);
        else interim += res[0].transcript;
      }
      const shown = [...finals.map((r) => r[0].transcript), interim].join(' ').trim();
      if (shown) ui.heard.textContent = `Heard: "${shown}"`;
    };
    rec.onerror = (e) => {
      failed = true;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        say(MSG.blocked, 'err');
        openTyped(true);
      } else if (e.error === 'network') {
        say(MSG.network, 'err');
        openTyped(true);
      } else if (e.error !== 'aborted') {
        say(MSG.noHear, 'err');
      }
    };
    rec.onend = () => {
      rec = null;
      if (failed) {
        setMic('idle');
        return;
      }
      if (!finals.length) {
        setMic('idle');
        say(Date.now() - pressedAt < MIN_HOLD_MS ? MSG.tooShort : MSG.noHear, 'err');
        return;
      }
      // One result: keep its alternatives. Several: join the best of each.
      const alts = finals.length === 1
        ? Array.from(finals[0], (a) => a.transcript)
        : [finals.map((r) => r[0].transcript).join(' ')];
      handleTranscript(alts[0], alts.slice(1));
    };
    ui.heard.textContent = '';
    setMic('listening');
    say(MSG.listening);
    navigator.vibrate?.(30);
    try {
      rec.start();
    } catch {
      rec = null;
      setMic('idle');
    }
  };

  const stop = () => {
    if (!rec) return;
    if (Date.now() - pressedAt < MIN_HOLD_MS) {
      failed = true;
      rec.abort();
      say(MSG.tooShort, 'err');
      return;
    }
    setMic('processing');
    rec.stop();
  };

  // Pointer capture keeps the hold alive if the thumb slides off the button.
  ui.mic.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ui.mic.setPointerCapture?.(e.pointerId);
    start();
  });
  ui.mic.addEventListener('pointerup', stop);
  ui.mic.addEventListener('pointercancel', stop);
  ui.mic.addEventListener('contextmenu', (e) => e.preventDefault());
  ui.mic.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      start();
    }
  });
  ui.mic.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') stop();
  });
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

function setupFallbacks() {
  ui.typeToggle.addEventListener('click', () => (ui.typed.hidden ? openTyped(true) : closeTyped()));
  ui.typed.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ui.typedInput.value;
    ui.typedInput.value = '';
    handleTranscript(text);
  });
  ui.demo.append(...DEMO.map((s) => el('option', { value: s }, s)));
  ui.demo.addEventListener('change', () => {
    const text = ui.demo.value;
    ui.demo.value = '';
    if (text) handleTranscript(text);
  });
}

// ---- start ----

setMic('idle');
setupMic();
setupFallbacks();

try {
  await boot();
  await refreshTables();
  if (!ui.mic.disabled) say(MSG.start);
  live(async (event) => {
    if (event.type === 'snapshot' || event.type?.startsWith('order.')) await refreshTables();
  });
} catch (err) {
  say(MSG.offline, 'err');
  ui.tables.replaceChildren(el('p', { class: 'hint' }, 'Tables will appear when the server is reachable.'));
}
