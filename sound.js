/* Background music and star chimes. Browsers only allow sound after a tap
   or key press, so the music starts with the visitor's first one. */
const NOTES = [523.25, 587.33, 659.25, 783.99, 880]; // C major pentatonic: any order sounds right
const STORAGE_KEY = "2027-sound";

function savedChoice() {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}
function saveChoice(value) {
  try { localStorage.setItem(STORAGE_KEY, value); } catch { /* private mode: just don't remember */ }
}

export function createSound({ button, src }) {
  const music = new Audio();
  music.preload = "none"; // costs nothing until the first tap
  music.loop = true;
  music.src = src;
  let on = false, ctx = null;

  function render() {
    button.textContent = on ? "🔊" : "🔇";
    button.setAttribute("aria-pressed", String(on));
  }

  async function turnOn() {
    try {
      ctx ??= new AudioContext();
      ctx.resume();
      await music.play();
      on = true;
      GESTURES.forEach((g) => removeEventListener(g, firstGesture));
    } catch { /* not allowed yet, or no audio here: stay silent and try on the next tap */ }
    render();
  }
  function turnOff() {
    on = false;
    music.pause();
    render();
  }

  const GESTURES = ["pointerup", "touchend", "keydown"];
  function firstGesture(e) {
    if (e.target !== button) turnOn();
  }
  if (savedChoice() !== "off") GESTURES.forEach((g) => addEventListener(g, firstGesture));

  button.addEventListener("click", () => {
    GESTURES.forEach((g) => removeEventListener(g, firstGesture));
    saveChoice(on ? "off" : "on");
    if (on) turnOff();
    else turnOn();
  });

  // don't keep playing from a pocket or a background tab
  document.addEventListener("visibilitychange", () => {
    if (!on) return;
    if (document.hidden) music.pause();
    else music.play().catch(turnOff);
  });

  function note(freq, delay, volume) {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.75);
  }

  render();
  return {
    star(i) {
      if (!on) return;
      note(NOTES[i % NOTES.length], 0, 0.12);
      note(NOTES[i % NOTES.length] * 2, 0.07, 0.05);
    },
    victory() {
      if (on) [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(f, i * 0.13, 0.14));
    },
  };
}
