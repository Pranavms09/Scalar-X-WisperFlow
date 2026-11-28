// Rule-based parser: transcript -> structured order, using only the menu and the open order.
// Pure function, no I/O. Spec: docs/TRD.md "Parser".
import { normalize, numberOf, PHRASES, TABLE } from './lexicon.js';
import { buildIndex, fuzzyCandidates } from './matcher.js';

const ACCEPT = 0.8;
const ASK = 0.6;
const TIE = 0.05;
const NEAR = 1; // a quantity may have at most one other token between it and its dish

export function parse(transcript, { menu, openOrder = null, tableNumber = null }) {
  const tokens = normalize(transcript).slice(0, 80);
  const used = tokens.map(() => false);
  const els = [];
  let table = Number.isInteger(tableNumber) ? tableNumber : null;

  const mark = (start, end, el) => {
    for (let i = start; i < end; i++) used[i] = true;
    els.push({ start, end, ...el });
  };
  const free = (start, len) => start + len <= tokens.length && used.slice(start, start + len).every((u) => !u);

  // 1. Table: "table <number>".
  for (let i = 0; i + 1 < tokens.length; i++) {
    const n = numberOf(tokens[i + 1]);
    if (TABLE.has(tokens[i]) && n >= 1 && n <= 99 && free(i, 2)) {
      table = n;
      mark(i, i + 2, { kind: 'table' });
    }
  }

  // 2. Modifier and command phrases, before numbers so "one by two" is not 1 + 2.
  for (const p of PHRASES) {
    for (let i = 0; i < tokens.length; i++) {
      if (free(i, p.words.length) && p.words.every((w, k) => tokens[i + k] === w)) {
        mark(i, i + p.words.length, p.mods.length ? { kind: 'mod', code: p.mods[0] } : { kind: 'cmd', cmds: p.cmds });
      }
    }
  }

  // 3. Numbers.
  tokens.forEach((t, i) => {
    const n = numberOf(t);
    if (!used[i] && n !== null) mark(i, i + 1, { kind: 'num', value: n });
  });

  // 4. Dishes: exact aliases, longest window first.
  const index = buildIndex(menu);
  for (let len = 4; len >= 1; len--) {
    for (let i = 0; i < tokens.length; i++) {
      if (!free(i, len)) continue;
      const text = tokens.slice(i, i + len).join(' ');
      const ids = index.get(text);
      if (ids) mark(i, i + len, { kind: 'dish', text, candidates: ids.map((id) => ({ id, score: 1 })) });
    }
  }

  // 5. Dishes: fuzzy match on what is left, best window first.
  // A window's scores never change, so compute each once (long chatter was ~1 s of CPU without this).
  const scored = new Map();
  for (;;) {
    let best = null;
    for (let len = 4; len >= 1; len--) {
      for (let i = 0; i < tokens.length; i++) {
        if (!free(i, len)) continue;
        const text = tokens.slice(i, i + len).join(' ');
        if (text.length < 3) continue;
        if (!scored.has(text)) scored.set(text, fuzzyCandidates(index, text));
        const cands = scored.get(text);
        if (cands[0]?.score >= ASK && (!best || cands[0].score > best.candidates[0].score)) {
          best = { start: i, end: i + len, text, candidates: cands };
        }
      }
    }
    if (!best) break;
    mark(best.start, best.end, { kind: 'dish', text: best.text, candidates: best.candidates });
  }

  els.sort((a, b) => a.start - b.start);

  // 6. Walk the sentence: quantities, modifiers, corrections.
  const lines = [];
  const cmds = new Set();
  let pendingNum = null;
  let pendingMods = [];
  let scopeOpen = false;
  let correcting = false;
  let replaceNext = false;
  let correctedExisting = false;

  els.forEach((e, k) => {
    const last = lines[lines.length - 1];
    const next = els[k + 1];
    if (e.kind === 'num') {
      scopeOpen = false;
      if (correcting) {
        correcting = false;
        if (next?.kind === 'dish' && next.start - e.end <= NEAR) {
          pendingNum = e;
          replaceNext = true;
        } else if (last) {
          last.quantity = e.value;
          last.qtySpoken = true;
          correctedExisting = true;
        }
        return;
      }
      if (last && last.postNum === null && e.start - last.end <= NEAR) last.postNum = e.value;
      pendingNum = e;
    } else if (e.kind === 'dish') {
      const spoken = pendingNum && e.start - pendingNum.end <= NEAR;
      const line = {
        end: e.end,
        text: e.text,
        candidates: e.candidates,
        quantity: spoken ? pendingNum.value : null,
        qtySpoken: Boolean(spoken),
        postNum: null,
        modifiers: pendingMods,
      };
      if (replaceNext && last && sameDish(last, line)) lines.pop();
      replaceNext = false;
      pendingNum = null;
      pendingMods = [];
      scopeOpen = true;
      lines.push(line);
    } else if (e.kind === 'mod') {
      if (scopeOpen && last) addMod(last.modifiers, e.code);
      else addMod(pendingMods, e.code);
    } else if (e.kind === 'cmd') {
      e.cmds.forEach((c) => cmds.add(c));
      if (e.cmds.includes('correction') && next?.kind === 'num' && next.start - e.end <= NEAR) correcting = true;
    }
  });
  if (pendingMods.length && lines.length) pendingMods.forEach((m) => addMod(lines[lines.length - 1].modifiers, m));

  // 7. Intent.
  const base = { engine: 'rules', table, lines: [], ops: [], unclear: [], transcript: String(transcript ?? '') };
  const onlyCmd = (name) => els.length > 0 && els.every((e) => e.kind === 'cmd' && e.cmds.includes(name));
  if (onlyCmd('confirm')) return { ...base, intent: 'confirm' };
  if (onlyCmd('reject')) return { ...base, intent: 'reject' };
  if (!lines.length) return { ...base, intent: els.some((e) => e.kind === 'table') ? 'table_only' : 'unknown' };

  const orderIds = new Set((openOrder?.lines ?? []).map((l) => l.menuItemId));
  const hasOpen = orderIds.size > 0;
  const onOrder = (line) => line.candidates.filter((c) => orderIds.has(c.id));
  let intent = 'new_order';
  if (cmds.has('remove')) intent = 'remove';
  else if (hasOpen && (cmds.has('set_qty_suffix') || correctedExisting)) intent = 'set_qty';
  else if (hasOpen && lines.every((l) => !l.qtySpoken && l.modifiers.length && onOrder(l).length === 1)) intent = 'modifier';
  else if (hasOpen) intent = 'add_more';

  // 8. Resolve each line to one item, or explain why not.
  const out = { ...base, intent };
  for (const l of lines) {
    if (intent === 'set_qty' && !l.qtySpoken && l.postNum !== null) {
      l.quantity = l.postNum;
      l.qtySpoken = true;
    }
    const quantity = l.quantity ?? 1;
    let cands = l.candidates;
    if (['remove', 'set_qty', 'modifier'].includes(intent) && hasOpen) {
      const scoped = onOrder(l);
      if (scoped.length === 1) cands = scoped;
    }
    const top = cands[0];
    const tied = cands.filter((c) => c.score >= top.score - TIE);
    let reason = null;
    if (top.score < ACCEPT) reason = 'low_confidence';
    else if (tied.length > 1) reason = 'ambiguous';
    if (reason) {
      const options = (reason === 'ambiguous' ? tied : cands).slice(0, 3).map((c) => c.id);
      out.unclear.push({ text: l.text, reason, options, quantity, modifiers: l.modifiers });
      continue;
    }
    const confidence = round(top.score * (l.qtySpoken ? 1 : 0.95));
    out.lines.push({ menuItemId: top.id, quantity, modifiers: l.modifiers, confidence, matchedText: l.text });
  }

  out.ops = out.lines.map((l) => {
    if (intent === 'remove') return { op: 'remove', menuItemId: l.menuItemId };
    if (intent === 'set_qty') return { op: 'set_qty', menuItemId: l.menuItemId, quantity: l.quantity };
    if (intent === 'modifier') return { op: 'set_modifiers', menuItemId: l.menuItemId, modifiers: l.modifiers };
    return { op: 'add', menuItemId: l.menuItemId, quantity: l.quantity, modifiers: l.modifiers };
  });
  if (intent === 'new_order') out.ops = [];
  return out;
}

// Lower is worse: unclear lines first, then the weakest line.
export function score(result) {
  const conf = result.lines.length ? Math.min(...result.lines.map((l) => l.confidence)) : 0;
  return conf - result.unclear.length;
}

function sameDish(a, b) {
  return a.candidates[0]?.id === b.candidates[0]?.id && a.candidates.length === b.candidates.length;
}

function addMod(list, code) {
  if (!list.includes(code)) list.push(code);
}

function round(n) {
  return Math.round(n * 100) / 100;
}
