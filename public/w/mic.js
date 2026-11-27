// Press-and-hold mic using the browser's speech recognition.
// The page passes callbacks, so this file only knows about speech, not orders.

const SPEECH_LANG = 'hi-IN';
const MIN_HOLD_MS = 400;

export const MIC_MSG = {
  listening: 'Listening… let go when you finish.',
  noHear: "Couldn't hear clearly. Please say it again.",
  tooShort: 'Keep holding the mic while you speak.',
  blocked: 'Microphone is blocked. Allow it in the browser, or type the order.',
  noVoice: 'Voice works in Chrome. Type the order instead.',
  network: 'Voice needs internet. Type the order instead.',
};

// cb: { setMic(mode), say(text, tone), heard(text), openTyped(focus), isBusy(), onText(text, alternatives) }
export function setupMic(button, cb) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    button.disabled = true;
    button.title = MIC_MSG.noVoice;
    cb.setMic('off');
    cb.say(MIC_MSG.noVoice);
    cb.openTyped(false);
    return false;
  }

  let rec = null;
  let pressedAt = 0;
  let finals = [];
  let failed = false;

  const start = () => {
    if (rec || cb.isBusy()) return;
    pressedAt = Date.now();
    finals = [];
    failed = false;
    rec = new SR();
    rec.lang = SPEECH_LANG;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.continuous = true;
    rec.onresult = (e) => {
      finals = [];
      let interim = '';
      for (const res of e.results) {
        if (res.isFinal) finals.push(res);
        else interim += res[0].transcript;
      }
      const shown = [...finals.map((r) => r[0].transcript), interim].join(' ').trim();
      if (shown) cb.heard(shown);
    };
    rec.onerror = (e) => {
      failed = true;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        cb.say(MIC_MSG.blocked, 'err');
        cb.openTyped(true);
      } else if (e.error === 'network') {
        cb.say(MIC_MSG.network, 'err');
        cb.openTyped(true);
      } else if (e.error !== 'aborted') {
        cb.say(MIC_MSG.noHear, 'err');
      }
    };
    rec.onend = () => {
      rec = null;
      if (failed) {
        cb.setMic('idle');
        return;
      }
      if (!finals.length) {
        cb.setMic('idle');
        cb.say(Date.now() - pressedAt < MIN_HOLD_MS ? MIC_MSG.tooShort : MIC_MSG.noHear, 'err');
        return;
      }
      // One result: keep its alternatives for the server to choose from. Several: join the best of each.
      const alts = finals.length === 1
        ? Array.from(finals[0], (a) => a.transcript)
        : [finals.map((r) => r[0].transcript).join(' ')];
      cb.onText(alts[0], alts.slice(1));
    };
    cb.heard('');
    cb.setMic('listening');
    cb.say(MIC_MSG.listening);
    navigator.vibrate?.(30);
    try {
      rec.start();
    } catch {
      rec = null;
      cb.setMic('idle');
    }
  };

  const stop = () => {
    if (!rec) return;
    if (Date.now() - pressedAt < MIN_HOLD_MS) {
      failed = true;
      rec.abort();
      cb.say(MIC_MSG.tooShort, 'err');
      return;
    }
    cb.setMic('processing');
    rec.stop();
  };

  // Pointer capture keeps the hold alive if the thumb slides off the button.
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    button.setPointerCapture?.(e.pointerId);
    start();
  });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  button.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      start();
    }
  });
  button.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') stop();
  });
  return true;
}
