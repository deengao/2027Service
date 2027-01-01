/* ============================================================
   2027Service
   Theme (chosen 2026-12-25): A. Come and Eat — the 2027 Banquet.
   Garrosh + Butcher arrive through snow to a set table; collect
   27 stars to light the tree and fill the table. Everything
   theme-shaped lives in CONFIG below.

   This file owns the words and the game state and has no
   outside dependencies, so the greeting still works if 3D cannot load.
   The 3D world is in scene.js.
   ============================================================ */
import { createSound } from "./sound.js?v=6";

const CONFIG = {
  // Web-sized copies of the 2026 models (62 MB -> 2 MB), see README.
  assetBase: "assets/",
  models: [
    { name: "Garrosh", file: "garrosh.glb", x: -2.25, z: 0.2, rotY: 0.4, height: 2.7 },
    { name: "Butcher", file: "butcher.glb", x: 2.25, z: 0.2, rotY: -0.4, height: 2.5 },
  ],
  goal: 27, // collect 27 stars for 2027 (2026 was 200 meats)
  // Placeholder verse arc — replace with final wording.
  // Draft arc: child born (Christmas) -> come and eat -> blessing (New Year)
  verses: [
    { ref: "ISAIAH 9:6", line: "For to us a child is born, to us a son is given." },
    { ref: "LUKE 2:10-11", line: "Good news of great joy for all the people: a Saviour has been born to you." },
    { ref: "JOHN 21:12", line: "Jesus said to them, “Come and have breakfast.”" },
    { ref: "NUMBERS 6:24-26", line: "The LORD bless you and keep you; the LORD make his face shine on you." },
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

/* ---------- game: tap falling stars, collect 27, capped ---------- */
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

function collect(star) {
  if (!star || count >= CONFIG.goal) return;
  world.sendToTree(star, count);
  setCount(count + 1);
  sound.star(count);
}

function startGame() {
  $("goalNum").textContent = `/${CONFIG.goal}`;
  show("hint", true);

  addEventListener("pointerdown", (e) => {
    if (!e.target.closest("button, a")) collect(world.starNear(e.clientX, e.clientY));
  });
  addEventListener("keydown", (e) => {
    if (e.key !== " " || e.repeat || e.target.closest("button, a")) return;
    e.preventDefault();
    collect(world.lowestStar());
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
  const { createWorld } = await import("./scene.js?v=6");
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
