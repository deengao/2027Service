/* ============================================================
   2027Service
   Theme: the 2027 New Year Banquet — Year of the Lamb.
   2027 is the lunar year of the sheep, goat and lamb; the Lamb is also
   Christ, "our Passover lamb", and Revelation's wedding supper of the
   Lamb is the banquet everyone is invited to. Garrosh + Butcher run
   down a snowy road; Garrosh catches each of the 27 lamb chops and
   tosses it to Butcher, which lights the road and lifts the moon. At the end they stand, heads bowed, before the
   Lamb laid down on the altar, as Christ died for all; then comes the
   blessing and "Come and eat". Everything theme-shaped is in CONFIG.

   This file owns the words and the game state and has no
   outside dependencies, so the greeting still works if 3D cannot load.
   The 3D world is in scene.js.
   ============================================================ */
import { createSound } from "./sound.js?v=13";

const CONFIG = {
  // Rebuilt from the 2026 models, see README.
  assetBase: "assets/",
  models: [
    // run / feast: where each stands on the road and before the altar
    { name: "Garrosh", file: "garrosh.glb", height: 2.7, run: { x: -1.65, z: -0.3, phase: 0 }, feast: { x: -2.15, z: 1.5 } },
    { name: "Butcher", file: "butcher.glb", height: 2.5, run: { x: 1.65, z: 0, phase: 0.45 }, feast: { x: 2.15, z: 1.5 } },
  ],
  goal: 27, // collect 27 lamb chops for 2027 (2026 was 200 meats)
  // Draft arc: the Lamb comes -> dies for us -> is our Passover -> invites us to eat -> blesses.
  // Check the wording against your preferred translation.
  verses: [
    { ref: "John 1:29", line: "Look, the Lamb of God, who takes away the sin of the world!" },
    { ref: "Romans 5:8", line: "While we were still sinners, Christ died for us." },
    { ref: "1 Corinthians 5:7", line: "For Christ, our Passover lamb, has been sacrificed." },
    { ref: "Revelation 19:9", line: "Blessed are those who are invited to the wedding supper of the Lamb!" },
    { ref: "Numbers 6:24-25", line: "The LORD bless you and keep you; the LORD make his face shine on you." },
  ],
  // Shown alone while the moon rises over the altar.
  finalVerse: { ref: "Revelation 5:12", line: "Worthy is the Lamb, who was slain." },
  verseMs: 5200,
  music: "assets/music.mp3", // same tune as the 2026 site
  // Link for the "Find Eat in HOTS" button. The button stays hidden while this is empty.
  ctaUrl: "",
};

const $ = (id) => document.getElementById(id);
const show = (id, visible) => $(id).classList.toggle("isHidden", !visible);

/* ---------- verse crawl (full line, readable, fades as one) ---------- */
let verseIdx = 0, verseTimer = 0;
function showVerse(v) {
  const crawl = $("crawl");
  crawl.style.opacity = 0;
  setTimeout(() => {
    $("ref").textContent = v.ref;
    $("line").textContent = v.line;
    crawl.style.opacity = 1;
  }, 450);
}
function startVerses() {
  const next = () => showVerse(CONFIG.verses[verseIdx++ % CONFIG.verses.length]);
  clearInterval(verseTimer);
  verseTimer = setInterval(next, CONFIG.verseMs);
  next();
}

const sound = createSound({ button: $("sound"), src: CONFIG.music });

/* ---------- where the 3D picture may go: the space the text leaves free ---------- */
function freeRegion() {
  const head = $("header").getBoundingClientRect();
  const foot = $("footer").getBoundingClientRect();
  // short landscape screens put all text in a left column
  if (head.right < innerWidth * 0.6) return { left: head.right, top: 0, right: innerWidth, bottom: innerHeight };
  return { left: 0, top: head.bottom, right: innerWidth, bottom: foot.top };
}

/* ---------- game: tap falling lamb, collect 27, capped ---------- */
let world = null;
let count = 0;

function setCount(n) {
  count = n;
  $("countNum").textContent = n;
  $("hint").style.setProperty("--done", n / CONFIG.goal);
  $("hint").classList.toggle("isKnown", n >= 4); // by then they know what to do
}

function setVictory(on) {
  show("victory", on);
  world.layout();
  if (on) $("again").focus({ preventScroll: true });
}

function collect(chop) {
  if (!chop || count >= CONFIG.goal) return;
  world.collect(chop);
  setCount(count + 1);
}

/* ---------- title screen -> the run ---------- */
function setStage(name) {
  $("game").dataset.stage = name; // "title" or "play"; styles.css lays the text out for each
}

function begin() {
  show("begin", false);
  setStage("play");
  show("hint", true);
  world.begin();
  sound.bell();
  startVerses();
}

function startGame() {
  $("goalNum").textContent = `/${CONFIG.goal}`;
  $("begin").addEventListener("click", begin);

  addEventListener("pointerdown", (e) => {
    if (!e.target.closest("button, a")) collect(world.chopNear(e.clientX, e.clientY));
  });
  addEventListener("keydown", (e) => {
    if (e.key !== " " || e.repeat || e.target.closest("button, a")) return;
    e.preventDefault();
    collect(world.lowestChop());
  });
  $("again").addEventListener("click", () => {
    setCount(0);
    show("play", true);
    show("hint", true);
    startVerses();
    show("victory", false);
    $("flash").classList.remove("isOn");
    world.reset();
  });
  if (CONFIG.ctaUrl) {
    $("cta").href = CONFIG.ctaUrl;
    show("cta", true);
  }
}

/* ---------- 3D world (optional: the greeting stands without it) ---------- */
try {
  const { createWorld } = await import("./scene.js?v=13");
  world = createWorld({
    canvas: $("c"),
    config: CONFIG,
    freeRegion,
    onProgress(fraction) {
      $("begin").style.setProperty("--done", fraction);
    },
    onModelsSettled(failed) {
      $("begin").disabled = false;
      $("begin").textContent = "Begin";
      if (failed.length) {
        $("notice").textContent = `${failed.join(" & ")} could not load. You can still play.`;
        show("notice", true);
      }
    },
    onCatch(n) {
      sound.collect(n);
      navigator.vibrate?.(12);
    },
    onFirework() {
      sound.firework();
    },
    onFinale() { // the last chop: a flash of light, then the Lamb under the moon
      show("hint", false);
      clearInterval(verseTimer);
      showVerse(CONFIG.finalVerse);
      $("flash").classList.add("isOn");
      sound.bell();
    },
    onArrived() {
      show("play", false);
      setVictory(true);
      sound.victory();
    },
  });
  startGame();
} catch (e) {
  console.error("3D scene unavailable:", e);
  show("begin", false);
  show("c", false);
  setStage("play");
  startVerses();
  $("notice").textContent = "This device can’t show the 3D scene, but the greeting is still for you.";
  show("notice", true);
}
