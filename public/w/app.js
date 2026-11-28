// Waiter app entry. Registers the service worker, then loads the app.
// The app needs the API (never cached) and, with sign-in on, the Firebase SDK; if they cannot load,
// say so plainly instead of leaving a screen that looks alive but does nothing.

if ('serviceWorker' in navigator) {
  // Caches the /w/ shell only. Fails quietly where workers are not allowed (plain http).
  navigator.serviceWorker.register('/w/sw.js', { scope: '/w/' }).catch(() => {});
}

function showOffline() {
  const status = document.getElementById('status');
  status.textContent = "Can't reach the server. Check the connection, then reopen the app.";
  status.dataset.tone = 'err';
  const mic = document.getElementById('mic');
  mic.disabled = true;
  mic.dataset.state = 'off';
  document.getElementById('mic-caption').textContent = 'Voice off';
  document.getElementById('tables').replaceChildren();
  document.getElementById('offline').hidden = false;
}

import('/w/main.js').catch(showOffline);
