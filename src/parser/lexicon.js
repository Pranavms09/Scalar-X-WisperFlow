// Words the rule parser understands. English, Hindi/Hinglish (Roman + Devanagari), basic Marathi.
// All languages are merged because waiters mix them in one sentence.

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  don: 2, paach: 5, saha: 6, daha: 10,
};

export const MODIFIERS = {
  LESS_SPICY: ['kam teekha', 'kam mirch', 'less spicy', 'कम तीखा', 'कम मिर्च'],
  EXTRA_SPICY: ['zyada teekha', 'jyada teekha', 'extra spicy', 'ज़्यादा तीखा', 'ज्यादा तीखा'],
  NO_ONION: ['bina pyaaz', 'no onion', 'बिना प्याज़', 'बिना प्याज'],
  NO_GARLIC: ['bina lahsun', 'no garlic', 'बिना लहसुन'],
  JAIN: ['jain', 'जैन'],
  HALF_PLATE: ['half', 'half plate', 'aadha', 'आधा', 'one by two', 'ek by do'],
  LESS_SUGAR: ['kam cheeni', 'less sugar', 'कम चीनी'],
  NO_SUGAR: ['bina cheeni', 'no sugar', 'बिना चीनी'],
  TAKEAWAY: ['parcel', 'takeaway', 'पार्सल'],
};

const COMMANDS = {
  remove: ['cancel karo', 'cancel kar do', 'hata do', 'hatao', 'remove', 'हटा दो', 'कैंसल करो'],
  add: ['aur', 'और', 'add', 'more'],
  confirm: ['haan', 'han', 'हाँ', 'हां', 'confirm', 'theek hai', 'thik hai', 'ठीक है', 'yes', 'ok', 'send', 'bhejo'],
  reject: ['nahi', 'nahin', 'नहीं', 'dobara', 'cancel', 'no'],
  correction: ['nahi', 'nahin', 'नहीं', 'no'],
  set_qty_suffix: ['kar do', 'karo', 'कर दो'],
};

const TABLE_WORDS = ['table', 'टेबल'];
const FILLERS = ['please', 'bhai', 'sir', 'madam', 'ji'];
const SPELLING = { pyaz: 'pyaaz', pyaj: 'pyaaz', tikha: 'teekha', chapathi: 'chapati' };

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => SPELLING[t] ?? t)
    .filter((t) => !FILLERS.includes(t));
}

const NUMBERS = new Map(Object.entries(NUMBER_WORDS).map(([w, n]) => [normalize(w)[0], n]));

export function numberOf(token) {
  if (/^\d{1,2}$/.test(token)) return Number(token);
  return NUMBERS.get(token) ?? null;
}

export const TABLE = new Set(TABLE_WORDS.map((w) => normalize(w)[0]));

// Every modifier and command phrase, tokenized, longest first so "cancel karo" beats "cancel".
export const PHRASES = (() => {
  const byKey = new Map();
  const add = (text, kind, name) => {
    const words = normalize(text);
    const key = words.join(' ');
    if (!byKey.has(key)) byKey.set(key, { words, mods: [], cmds: [] });
    byKey.get(key)[kind].push(name);
  };
  for (const [code, list] of Object.entries(MODIFIERS)) list.forEach((t) => add(t, 'mods', code));
  for (const [cmd, list] of Object.entries(COMMANDS)) list.forEach((t) => add(t, 'cmds', cmd));
  return [...byKey.values()].sort((a, b) => b.words.length - a.words.length);
})();
