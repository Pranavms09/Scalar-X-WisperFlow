import { boot, el, $ } from './app.js';

const config = await boot();
const health = await fetch('/api/health').then((r) => r.ok).catch(() => false);
$('#status').replaceChildren(
  el('span', { class: `badge ${health ? 'ok' : 'err'}` }, health ? 'server online' : 'server offline'),
  el('span', { class: `badge ${config.auth.enabled ? 'ok' : 'warn'}` }, config.auth.enabled ? 'Firebase auth on' : 'auth: key not set'),
  el('span', { class: 'badge' }, config.restaurant),
);
