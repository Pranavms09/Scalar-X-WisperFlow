// REST and live socket for the waiter app, talking to the existing backend exactly as the
// website does: Bearer token on requests, the token as a subprotocol on the socket (browsers cannot set socket headers).
import { getToken } from '/w/auth.js';
import { apiUrl, wsUrl } from '/w/config.js';

export async function api(path, body, method = body ? 'POST' : 'GET') {
  const headers = { 'content-type': 'application/json' };
  const token = await getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(apiUrl(path), { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

// Live order events. On every (re)connect the caller reloads a snapshot, so missed events never matter.
export function live(onEvent) {
  const badge = document.getElementById('conn');
  let delay = 1000;
  let ping;
  const setBadge = (online) => {
    badge.textContent = online ? 'live' : 'offline';
    badge.className = `badge ${online ? 'ok' : 'err'}`;
  };
  async function connect() {
    const token = await getToken();
    // Token as a subprotocol ("otter, <token>"), which the Worker reads; never in the URL, so it stays out of logs.
    const ws = new WebSocket(wsUrl('/api/ws'), token ? ['otter', token] : []);
    ws.onopen = () => {
      delay = 1000;
      setBadge(true);
      onEvent({ type: 'snapshot' });
      ping = setInterval(() => ws.send('ping'), 30000);
    };
    ws.onmessage = (m) => {
      if (m.data === 'pong') return;
      try {
        onEvent(JSON.parse(m.data));
      } catch {
        // Ignore malformed frames.
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      setBadge(false);
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10000);
    };
  }
  setBadge(false);
  connect();
}
