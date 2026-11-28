// In-page links scroll to their section without leaving a #hash in the address bar.
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="#"]');
  if (!link) return;
  const target = document.getElementById(link.getAttribute('href').slice(1));
  if (!target) return;
  e.preventDefault();
  // scrollIntoView follows the CSS scroll-behavior, including the reduced-motion override.
  target.scrollIntoView();
  // Move focus too, so the skip link and keyboard users land in the section.
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
});

// Old shared links like /#demo still scroll there, then the hash is cleaned up.
const dropHash = () => location.hash && history.replaceState(null, '', location.pathname + location.search);
dropHash();
window.addEventListener('hashchange', dropHash);
