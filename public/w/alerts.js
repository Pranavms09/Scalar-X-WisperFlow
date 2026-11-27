// Live alerts: "Table N is ready" banner with a chime and a spoken line,
// the sound toggle, and the offline strip when the live socket drops.

const BANNER_MS = 12000;
const OFFLINE_GRACE_MS = 2500;

let audio = null;
let soundOn = false;
let primed = false;

// Browsers allow audio only after a gesture; this runs inside one.
function unlockAudio() {
  try {
    audio ??= new AudioContext();
    audio.resume();
  } catch {
    // No Web Audio: the banner still shows.
  }
  try {
    // iOS only lets speech start from a tap, so speak nothing once.
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
  } catch {
    // No speech synthesis: the banner still shows.
  }
}

function tone(freq, startAt, ms) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = freq;
  // Short fade in and out, so the tone does not click.
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(0.2, startAt + 0.02);
  gain.gain.linearRampToValueAtTime(0, startAt + ms / 1000);
  osc.connect(gain).connect(audio.destination);
  osc.start(startAt);
  osc.stop(startAt + ms / 1000);
}

function chime() {
  if (!soundOn || !audio) return;
  const now = audio.currentTime;
  tone(660, now, 160);
  tone(880, now + 0.18, 220);
}

function speak(text) {
  if (!soundOn || !window.speechSynthesis) return;
  const line = new SpeechSynthesisUtterance(text);
  line.lang = 'en-IN';
  window.speechSynthesis.speak(line);
}

// Sound starts off. The first tap anywhere turns it on; the toggle turns it off or on again.
export function setupSound(button) {
  const paint = () => {
    button.textContent = soundOn ? 'Sound on' : 'Sound off';
    button.setAttribute('aria-pressed', String(soundOn));
  };
  const firstGesture = (e) => {
    if (primed) return;
    primed = true;
    unlockAudio();
    // A first tap on the toggle itself is handled by its click, which turns sound on.
    if (e.target instanceof Element && e.target.closest('#sound')) return;
    soundOn = true;
    paint();
  };
  document.addEventListener('pointerdown', firstGesture, { capture: true });
  document.addEventListener('keydown', firstGesture, { capture: true });
  button.addEventListener('click', () => {
    soundOn = !soundOn;
    if (soundOn) unlockAudio();
    paint();
  });
  paint();
}

// Banner lists every table that turned ready since it was last dismissed.
export function setupReadyBanner(banner, textNode, okButton) {
  const ready = new Set();
  let timer;
  const hide = () => {
    clearTimeout(timer);
    ready.clear();
    banner.hidden = true;
  };
  okButton.addEventListener('click', hide);
  return (tableNumber) => {
    ready.add(tableNumber);
    const list = [...ready].sort((a, b) => a - b);
    textNode.textContent = list.length === 1
      ? `Table ${list[0]} is ready`
      : `Tables ${list.slice(0, -1).join(', ')} and ${list.at(-1)} are ready`;
    banner.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(hide, BANNER_MS);
    navigator.vibrate?.([80, 60, 80]);
    chime();
    speak(`table ${tableNumber} ready`);
  };
}

// /js/app.js writes "online" or "offline" into the badge; mirror it as a full-width line.
// A short grace period hides the normal "offline" before the first connect.
export function watchConnection(badge, strip) {
  let timer;
  let wasOffline = null;
  const update = () => {
    const offline = badge.textContent.trim() === 'offline';
    // Each failed reconnect rewrites "offline"; only a real change restarts the grace timer.
    if (offline === wasOffline) return;
    wasOffline = offline;
    clearTimeout(timer);
    if (!offline) {
      strip.hidden = true;
      return;
    }
    timer = setTimeout(() => (strip.hidden = false), OFFLINE_GRACE_MS);
  };
  new MutationObserver(update).observe(badge, { childList: true, characterData: true, subtree: true });
  update();
}
