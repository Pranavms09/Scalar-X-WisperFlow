import { normalize } from './lexicon.js';

export function levenshtein(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

export function similarity(a, b) {
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

// alias text -> sorted item ids. One alias with several ids means the word is ambiguous.
export function buildIndex(menu) {
  const index = new Map();
  for (const item of menu) {
    if (!item.isAvailable) continue;
    for (const alias of item.aliases) {
      const key = normalize(alias).join(' ');
      if (!key) continue;
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(item.id);
    }
  }
  return new Map([...index].map(([k, ids]) => [k, [...ids].sort((x, y) => x - y)]));
}

// Best score per item for a piece of text, highest first.
export function fuzzyCandidates(index, text) {
  const best = new Map();
  for (const [alias, ids] of index) {
    const score = similarity(text, alias);
    for (const id of ids) {
      if (score > (best.get(id) ?? 0)) best.set(id, score);
    }
  }
  return [...best].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id - b.id);
}
