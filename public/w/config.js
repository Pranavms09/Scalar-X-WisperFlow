// Where the waiter app finds the Otter backend. Every request and the live socket go through here.
//
// API_BASE = '' (default): same origin. The waiter app is served by the Otter Worker it talks to,
// so local dev (http://localhost:8787, docker on :3000) and production (whatever domain the Worker
// is deployed to) each use their own backend with nothing hard-coded and nothing to fall back to.
//
// Only set an absolute URL (for example 'https://otter.example.com') if /w/ is ever hosted
// separately from the backend. The backend sends no CORS headers today, so that setup would
// also need CORS on the Worker for exactly that origin.
export const API_BASE = '';

const base = () => (API_BASE ? API_BASE.replace(/\/+$/, '') : location.origin);

// Absolute URL for an API path such as '/api/menu'.
export const apiUrl = (path) => `${base()}${path}`;

// WebSocket URL for a path such as '/api/ws' (wss on https, ws on http).
export function wsUrl(path) {
  const url = new URL(path, `${base()}/`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}
