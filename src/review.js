// Gemini second check: does the recorded audio (or typed text) match the parsed items, and are they real menu dishes?
// Optional: without GEMINI_API_KEY the endpoint reports "key not set" and the rule parser works alone.
import { MODIFIERS } from './parser/lexicon.js';
import { isSet } from './auth.js';
import { HttpError } from './orders.js';

const MOD_CODES = Object.keys(MODIFIERS);
// Lite alias: full Flash took 12 to 146 s per check in testing (28 Nov 2026), Lite about 1 s. GEMINI_MODEL overrides.
const DEFAULT_MODEL = 'gemini-flash-lite-latest';
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'];

export const reviewEnabled = (env) => isSet(env.GEMINI_API_KEY);

// Structured output, so the reply is JSON we can validate instead of free text.
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    heard: { type: 'STRING', description: 'Exactly what the waiter said in the audio (the transcript only if there is no audio).' },
    matches: { type: 'BOOLEAN', description: 'True only if the parsed items exactly match what was said.' },
    issues: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Short reasons for any mismatch or invalid item.' },
    items: {
      type: 'ARRAY',
      description: 'The correct items, using only menu ids.',
      items: {
        type: 'OBJECT',
        properties: {
          menuItemId: { type: 'INTEGER' },
          quantity: { type: 'INTEGER' },
          modifiers: { type: 'ARRAY', items: { type: 'STRING', enum: MOD_CODES } },
        },
        required: ['menuItemId', 'quantity', 'modifiers'],
      },
    },
  },
  required: ['heard', 'matches', 'issues', 'items'],
};

export function buildPrompt({ menu, transcript, intent, items, hasAudio }) {
  const menuLines = menu
    .filter((m) => m.isAvailable)
    .map((m) => `${m.id} | ${m.name} | ${[...Object.values(m.names), ...m.aliases].join(', ')}`);
  const parsed = items.length
    ? items.map((i) => `${i.quantity} x id ${i.menuItemId} (${menu.find((m) => m.id === i.menuItemId)?.name ?? 'NOT ON MENU'}) ${i.modifiers.join(' ')}`)
    : ['(nothing)'];
  return [
    'You check orders in a small Indian restaurant. A waiter spoke an order in Hindi, English or Hinglish.',
    // With audio, the browser transcript is left out: Lite models copied it instead of listening (tested 28 Nov 2026).
    hasAudio
      ? 'Listen to the attached audio. First write down exactly what is said as "heard".'
      : `There is no audio. The waiter's words: "${transcript}"`,
    `Our parser read it as (${intent}):`,
    ...parsed,
    '',
    'Menu (id | name | other names):',
    ...menuLines,
    '',
    `Modifier codes: ${MOD_CODES.join(', ')}.`,
    `Decide if the parsed items match what the waiter said${hasAudio ? ' in the audio' : ''} (dishes, quantities, modifiers), and if every item is on the menu.`,
    'Return the correct items using only ids from the menu. Ignore table numbers and words like "haan", "aur", "cancel karo".',
    'If unsure, keep the parsed item. Never invent dishes that are not on the menu.',
  ].join('\n');
}

// Model output is untrusted: keep only real, available dishes, sane quantities and known modifiers.
export function sanitize(raw, menu) {
  const valid = new Set(menu.filter((m) => m.isAvailable).map((m) => m.id));
  const items = (Array.isArray(raw?.items) ? raw.items : [])
    .filter((i) => Number.isInteger(i?.menuItemId) && valid.has(i.menuItemId))
    .map((i) => ({
      menuItemId: i.menuItemId,
      quantity: Number.isInteger(i.quantity) ? Math.min(50, Math.max(1, i.quantity)) : 1,
      modifiers: [...new Set((Array.isArray(i.modifiers) ? i.modifiers : []).filter((m) => MOD_CODES.includes(m)))],
    }))
    .slice(0, 30);
  return {
    enabled: true,
    matches: raw?.matches === true,
    heard: typeof raw?.heard === 'string' ? raw.heard.slice(0, 500) : '',
    issues: (Array.isArray(raw?.issues) ? raw.issues : []).filter((s) => typeof s === 'string').map((s) => s.slice(0, 200)).slice(0, 5),
    items,
  };
}

export async function review(env, menu, body) {
  if (!reviewEnabled(env)) return { enabled: false };
  const transcript = typeof body?.transcript === 'string' ? body.transcript.slice(0, 500) : '';
  const intent = typeof body?.intent === 'string' ? body.intent.slice(0, 20) : 'new_order';
  const items = sanitize({ items: body?.items }, menu).items;
  const mime = typeof body?.audio?.mimeType === 'string' ? body.audio.mimeType.split(';')[0] : '';
  const audio = typeof body?.audio?.data === 'string' && AUDIO_TYPES.includes(mime) ? { mime_type: mime, data: body.audio.data } : null;
  if (!transcript && !audio) throw new HttpError(400, 'transcript or audio is required');

  const parts = [{ text: buildPrompt({ menu, transcript, intent, items, hasAudio: Boolean(audio) }) }];
  if (audio) parts.push({ inline_data: audio });
  const model = isSet(env.GEMINI_MODEL) ? env.GEMINI_MODEL : DEFAULT_MODEL;
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      // Key in a header, not the URL, so it never lands in request logs.
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: SCHEMA },
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    throw new HttpError(502, `Gemini unreachable: ${err.message}`);
  }
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({})))?.error?.message ?? '';
    console.error(JSON.stringify({ level: 'error', msg: 'gemini failed', status: res.status, detail: detail.slice(0, 300) }));
    throw new HttpError(502, `Gemini check failed (${res.status})`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new HttpError(502, 'Gemini gave an unreadable answer');
  }
  return sanitize(raw, menu);
}
