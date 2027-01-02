/* ============================================================
   2027Service
   Theme: the 2027 New Year Banquet — Year of the Lamb.
   2027 is the lunar year of the sheep, goat and lamb; the Lamb is also
   Christ, "our Passover lamb", and Revelation's wedding supper of the
   Lamb is the banquet everyone is invited to. Garrosh + Butcher arrive
   through snow to the table; collect 27 lamb chops to light the
   lanterns, fill the table and set off the fireworks. Everything
   theme-shaped lives in CONFIG below.

   This file owns the words and the game state and has no
   outside dependencies, so the greeting still works if 3D cannot load.
   The 3D world is in scene.js.
   ============================================================ */
import { createSound } from "./sound.js?v=8";

const CONFIG = {
  // Rebuilt from the 2026 models, see README.
  assetBase: "assets/",
  // rotY 0 = facing the viewer, straight on
  models: [
    { name: "Garrosh", file: "garrosh.glb", x: -2.35, z: 0.2, rotY: 0, height: 2.7 },
    { name: "Butcher", file: "butcher.glb", x: 2.35, z: 0.2, rotY: 0, height: 2.5 },
  ],
  goal: 27, // collect 27 lamb chops for 2027 (2026 was 200 meats)
  // Draft arc: the Lamb comes -> is given -> invites us to eat -> blesses the year.
  // Check the wording against your preferred translation.
  verses: [
    { ref: "JOHN 1:29", line: "Look, the Lamb of God, who takes away the sin of the world!" },
    { ref: "1 CORINTHIANS 5:7", line: "For Christ, our Passover lamb, has been sacrificed." },
    { ref: "REVELATION 19:9", line: "Blessed are those who are invited to the wedding supper of the Lamb!" },
    { ref: "NUMBERS 6:24-25", line: "The LORD bless you and keep you; the LORD make his face shine on you." },
  ],
  verseMs: 5200,
  music: "assets/music.mp3", // same tune as the 2026 site
  // Link for the "Find Eat in HOTS" button. The button stays hidden while this is empty.
  ctaUrl: "",
};

const $ = (id) => document.getElementById(id);
const show = (id, visible) => $(id).classList.toggle("isHidden", !visible);

/* ---------- verse crawl (full line, readable, fades as one) ---------- */
let verseIdx = 0;
function showVerse() {
  const v = CONFIG.verses[verseIdx++ % CONFIG.verses.length];
  const crawl = $("crawl");
  crawl.style.opacity = 0;
  setTimeout(() => {
    $("ref").textContent = v.ref;
    $("line").textContent = v.line;
    crawl.style.opacity = 1;
  }, 450);
}
showVerse();
setInterval(showVerse, CONFIG.verseMs);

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
}

function setVictory(on) {
  show("victory", on);
  show("play", !on);
  world.layout();
  if (on) $("again").focus({ preventScroll: true });
}

function collect(chop) {
  if (!chop || count >= CONFIG.goal) return;
  world.sendToGate(chop, count);
  setCount(count + 1);
  sound.collect(count);
}

function startGame() {
  $("goalNum").textContent = `/${CONFIG.goal}`;
  show("hint", true);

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
    world.reset();
    setVictory(false);
  });
  if (CONFIG.ctaUrl) {
    $("cta").href = CONFIG.ctaUrl;
    show("cta", true);
  }
}

/* ---------- 3D world (optional: the greeting stands without it) ---------- */
try {
  const { createWorld } = await import("./scene.js?v=8");
  world = createWorld({
    canvas: $("c"),
    config: CONFIG,
    freeRegion,
    onProgress(fraction) {
      const pct = Math.round(fraction * 100);
      $("loaderText").textContent = `Garrosh & Butcher are on their way… ${pct}%`;
      $("loaderBar").style.width = `${pct}%`;
    },
    onModelsSettled(failed) {
      show("loader", false);
      if (failed.length) {
        $("notice").textContent = `${failed.join(" & ")} got lost in the snow — the feast goes on.`;
        show("notice", true);
      }
      world.layout(); // the footer just changed height
    },
    onLanded(index) {
      if (index !== CONFIG.goal - 1) return;
      setVictory(true);
      sound.victory();
    },
  });
  startGame();
} catch (e) {
  console.error("3D scene unavailable:", e);
  show("loader", false);
  show("c", false);
  $("notice").textContent = "3D isn’t available on this device, but the greeting is still for you.";
  show("notice", true);
}
