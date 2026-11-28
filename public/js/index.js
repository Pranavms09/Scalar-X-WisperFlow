// Role picker: ask once after sign-in, then open that role's screen straight away.
// shortcut: the role is a per-device preference, not access control; every signed-in user can still use all screens.
import { boot, userId, $ } from './app.js';

const ROLES = { waiter: '/waiter.html', kitchen: '/kitchen.html', billing: '/billing.html' };

const config = await boot();
const key = `otter.role.${userId()}`;
if (new URLSearchParams(location.search).has('switch')) localStorage.removeItem(key);
const saved = localStorage.getItem(key);

if (ROLES[saved]) {
  location.replace(ROLES[saved]);
} else {
  $('#service').textContent = `${config.restaurant} · ${new Date().toLocaleString('en-IN', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}`;
  $('#picker').hidden = false;
  $('#role-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const role = new FormData(e.currentTarget).get('role');
    if (!ROLES[role]) return;
    if ($('#remember').checked) localStorage.setItem(key, role);
    location.assign(ROLES[role]);
  });
  document.querySelector('input[name="role"]').focus();
}
