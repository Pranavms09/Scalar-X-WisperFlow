// Small helpers for the waiter app. Self-contained in /w/ so the service worker caches one unit.
// All text goes through text nodes, never innerHTML.

export const MOD_LABELS = {
  LESS_SPICY: { en: 'less spicy', hi: 'कम तीखा' },
  EXTRA_SPICY: { en: 'extra spicy', hi: 'ज़्यादा तीखा' },
  NO_ONION: { en: 'no onion', hi: 'बिना प्याज़' },
  NO_GARLIC: { en: 'no garlic', hi: 'बिना लहसुन' },
  JAIN: { en: 'Jain', hi: 'जैन' },
  HALF_PLATE: { en: 'half plate', hi: 'आधा' },
  LESS_SUGAR: { en: 'less sugar', hi: 'कम चीनी' },
  NO_SUGAR: { en: 'no sugar', hi: 'बिना चीनी' },
  TAKEAWAY: { en: 'parcel', hi: 'पार्सल' },
};

export const STATUS_LABEL = {
  free: 'free',
  sent: 'sent',
  preparing: 'cooking',
  ready: 'ready',
  served: 'served',
  paid: 'paid',
  cancelled: 'cancelled',
};

export const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN')}`;

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const ICON_PATHS = {
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  check: 'M4 12l5 5L20 6',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICON_PATHS[name]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.25');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}
