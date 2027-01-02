/* Background music, chimes, bell and fireworks. Browsers only allow sound after a
   tap or key press, so everything waits for the visitor's first one. */
const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66]; // pentatonic, climbing through the run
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
  let on = false, ctx = null, noise = null, starting = Promise.resolve();

  const render = () => button.setAttribute("aria-pressed", String(on)); // styles.css swaps the icon

  function turnOn() {
    starting = (async () => {
      try {
        ctx ??= new AudioContext();
        ctx.resume();
        await music.play();
        on = true;
        GESTURES.forEach((g) => removeEventListener(g, firstGesture));
      } catch { /* not allowed yet, or no audio here: stay silent and try on the next tap */ }
      render();
    })();
  }
  function turnOff() {
    on = false;
    music.pause();
    ctx?.suspend();
    render();
  }

  const GESTURES = ["pointerup", "touchend", "keydown"];
  function firstGesture(e) {
    if (!button.contains(e.target)) turnOn();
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
    if (document.hidden) {
      music.pause();
      ctx?.suspend();
    } else {
      ctx?.resume();
      music.play().catch(turnOff);
    }
  });

  function tone(freq, { delay = 0, volume = 0.1, attack = 0.012, decay = 0.7, type = "sine" } = {}) {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  }

  function rumble({ delay = 0, volume, decay, filter, freq }) {
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource(), shape = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = noise;
    source.loop = true;
    shape.type = filter;
    shape.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    source.connect(shape).connect(gain).connect(ctx.destination);
    source.start(t, Math.random());
    source.stop(t + decay);
  }

  render();
  return {
    collect(n) { // a caught piece: one step further up the scale
      if (!on) return;
      const f = SCALE[Math.min(SCALE.length - 1, Math.floor((n - 1) / 3))];
      tone(f, { volume: 0.12, type: "triangle" });
      tone(f * 2, { delay: 0.06, volume: 0.05, decay: 0.9 });
      tone(95, { volume: 0.16, decay: 0.12 }); // the slap of meat in the hand
    },
    bell() { // one stroke of a great bell, as at New Year
      starting.then(() => {
        if (!on) return;
        for (const [ratio, volume, decay] of [[0.5, 0.15, 7], [1, 0.14, 5.5], [1.19, 0.07, 4], [1.5, 0.05, 3.2], [2, 0.07, 2.8], [2.52, 0.03, 1.8], [3.01, 0.02, 1.2], [4.2, 0.015, 0.7]]) {
          tone(130.8 * ratio, { volume, decay, attack: 0.006 });
        }
      });
    },
    firework() {
      if (!on) return;
      rumble({ volume: 0.3, decay: 0.9, filter: "lowpass", freq: 170 });
      rumble({ delay: 0.25, volume: 0.02, decay: 0.8, filter: "highpass", freq: 3800 });
    },
    victory() {
      if (on) [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { delay: i * 0.16, volume: 0.1, decay: 1.6, type: "triangle" }));
    },
  };
}
