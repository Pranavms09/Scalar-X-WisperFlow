// Gemini output is untrusted: sanitize must keep only real menu dishes and known modifiers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, buildPrompt, review } from '../src/review.js';

const menu = [
  { id: 1, name: 'Paneer Tikka Masala', isAvailable: true, names: { hi: 'पनीर टिक्का मसाला' }, aliases: ['paneer tikka'] },
  { id: 2, name: 'Butter Roti', isAvailable: true, names: {}, aliases: ['roti'] },
  { id: 3, name: 'Fish Curry', isAvailable: false, names: {}, aliases: [] },
];

test('sanitize drops unknown and unavailable dishes, clamps quantity, filters modifiers', () => {
  const out = sanitize({
    matches: false,
    heard: 'ek paneer tikka, char roti',
    issues: ['roti quantity is 4, not 2'],
    items: [
      { menuItemId: 1, quantity: 1, modifiers: ['LESS_SPICY', 'DROP_TABLE'] },
      { menuItemId: 2, quantity: 400, modifiers: [] },
      { menuItemId: 3, quantity: 1, modifiers: [] },
      { menuItemId: 99, quantity: 1, modifiers: [] },
      { menuItemId: '1', quantity: 1 },
    ],
  }, menu);
  assert.equal(out.matches, false);
  assert.deepEqual(out.items, [
    { menuItemId: 1, quantity: 1, modifiers: ['LESS_SPICY'] },
    { menuItemId: 2, quantity: 50, modifiers: [] },
  ]);
  assert.deepEqual(out.issues, ['roti quantity is 4, not 2']);
});

test('sanitize treats junk as no match', () => {
  assert.deepEqual(sanitize(null, menu), { enabled: true, matches: false, heard: '', issues: [], items: [] });
});

test('prompt lists only available dishes and the parsed items', () => {
  const p = buildPrompt({ menu, transcript: 'char roti', intent: 'new_order', items: [{ menuItemId: 2, quantity: 4, modifiers: [] }], hasAudio: false });
  assert.match(p, /"char roti"/);
  assert.doesNotMatch(buildPrompt({ menu, transcript: 'char roti', intent: 'new_order', items: [], hasAudio: true }), /char roti/);
  assert.match(p, /2 \| Butter Roti \| roti/);
  assert.doesNotMatch(p, /Fish Curry/);
  assert.match(p, /4 x id 2 \(Butter Roti\)/);
});

test('no key means key not set, with no network call', async () => {
  assert.deepEqual(await review({}, menu, { transcript: 'x' }), { enabled: false });
  assert.deepEqual(await review({ GEMINI_API_KEY: 'your-gemini-api-key' }, menu, { transcript: 'x' }), { enabled: false });
});

test('calls Gemini with the key in a header and sanitizes the reply', async () => {
  const real = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url, init };
    const reply = { heard: 'char roti', matches: true, issues: [], items: [{ menuItemId: 2, quantity: 4, modifiers: [] }] };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }));
  };
  try {
    const out = await review({ GEMINI_API_KEY: 'k' }, menu, { transcript: 'char roti', items: [{ menuItemId: 2, quantity: 4, modifiers: [] }], audio: { mimeType: 'audio/webm;codecs=opus', data: 'AAAA' } });
    assert.equal(out.matches, true);
    assert.doesNotMatch(sent.url, /k$|key=/);
    assert.equal(sent.init.headers['x-goog-api-key'], 'k');
    const body = JSON.parse(sent.init.body);
    assert.deepEqual(body.contents[0].parts[1], { inline_data: { mime_type: 'audio/webm', data: 'AAAA' } });
  } finally {
    globalThis.fetch = real;
  }
});
