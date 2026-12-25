import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/* ============================================================
   2027Service — SKELETON
   Theme (chosen 2026-12-25): A. Come and Eat — the 2027 Banquet.
   Garrosh + Butcher arrive through snow to a set table; collect
   27 stars to light the tree and fill the table. Everything
   theme-shaped lives in CONFIG below.

   Assets are reused from the 2026 site (same Garrosh / Butcher
   GLBs) instead of duplicating ~62 MB into this repo.
   To self-host later: copy the .glb files into assets/ and set
   CONFIG.assetBase = "assets/".
   ============================================================ */
const CONFIG = {
  assetBase: "https://deengao.github.io/2026Service/assets/",
  models: [
    // target heights + centering copied from the working 2026 site
    { name: "Garrosh", file: "garrosh.glb", x: -1.6, rotY: 0.3, height: 2.2 },
    { name: "Butcher", file: "butcher.glb", x: 1.6, rotY: -0.3, height: 2.0 },
  ],
  goal: 27, // collect 27 stars for 2027 (2026 was 200 meats)
  // Placeholder verse arc — replace with final wording.
  // Draft arc: child born (Christmas) -> come and eat -> blessing (New Year)
  verses: [
    { ref: "ISAIAH 9:6", line: "For to us a child is born, to us a son is given." },
    { ref: "LUKE 2:10-11", line: "Good news of great joy for all the people: a Saviour has been born to you." },
    { ref: "JOHN 21:12", line: "Jesus said to them, \u201CCome and have breakfast.\u201D" },
    { ref: "NUMBERS 6:24-26", line: "The LORD bless you and keep you; the LORD make his face shine on you." },
  ],
  verseMs: 5200,
};

const $ = (id) => document.getElementById(id);
const loaderEl = $("loader"), loaderText = $("loaderText"), loaderBar = $("loaderBar");

/* ---------- renderer / scene (with visible fallback, no silent black screen) ---------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $("c"), antialias: true });
} catch (e) {
  loaderEl.classList.add("isHidden");
  $("fallback").classList.remove("isHidden");
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b18);
scene.fog = new THREE.Fog(0x070b18, 18, 40);

const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 100);
// Portrait phones have a narrow horizontal FOV: pull the camera back
// and widen it, or Garrosh/Butcher and the stars fall off the sides.
function layout() {
  const aspect = innerWidth / innerHeight;
  camera.aspect = aspect;
  if (aspect < 1) {
    camera.fov = 52;
    camera.position.set(0, 3.4, 15);
    camera.lookAt(0, 1.7, 0);
  } else {
    camera.fov = 50;
    camera.position.set(0, 2.9, 11.5);
    camera.lookAt(0, 1.6, 0);
  }
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
layout();

scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x2a2118, 0.95));
const key = new THREE.DirectionalLight(0xffe6b0, 1.6);
key.position.set(4, 8, 6);
scene.add(key);
const glow = new THREE.PointLight(0xe8c66a, 18, 16);
glow.position.set(0, 3.4, 1.5);
scene.add(glow);

/* ---------- placeholder set: snow ground, tree, banquet table ---------- */
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(16, 48),
  new THREE.MeshStandardMaterial({ color: 0xdfe9f5, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

function makeTree() {
  const g = new THREE.Group();
  const green = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.9 });
  [[1.5, 2.2, 1.5], [1.15, 1.9, 2.7], [0.78, 1.6, 3.8]].forEach(([r, h, y]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 24), green);
    cone.position.y = y;
    g.add(cone);
  });
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 0.7, 10),
    new THREE.MeshStandardMaterial({ color: 0x5b3a1e })
  );
  trunk.position.y = 0.35;
  g.add(trunk);
  const star = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24),
    new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xcc9500, emissiveIntensity: 0.9 })
  );
  star.position.y = 4.85;
  star.name = "treeStar";
  g.add(star);
  // baubles light up as stars are collected
  g.userData.baubles = [];
  for (let i = 0; i < CONFIG.goal; i++) {
    const a = (i / CONFIG.goal) * Math.PI * 6;
    const t = i / CONFIG.goal;
    const b = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000 })
    );
    b.position.set(Math.cos(a) * (1.35 - t * 0.85), 0.9 + t * 3.4, Math.sin(a) * (1.35 - t * 0.85));
    g.add(b);
    g.userData.baubles.push(b);
  }
  g.position.set(0, 0, -3.4);
  g.scale.setScalar(1.2);
  return g;
}
const tree = makeTree();
scene.add(tree);

function makeTable() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x7c4a21, roughness: 0.8 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 1.1), wood);
  top.position.y = 0.82;
  g.add(top);
  [[-1.55, -0.42], [1.55, -0.42], [-1.55, 0.42], [1.55, 0.42]].forEach(([x, z]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.82, 0.12), wood);
    leg.position.set(x, 0.41, z);
    g.add(leg);
  });
  // dishes appear as stars are collected — the banquet fills up
  g.userData.dishes = [];
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const foodCols = [0xb45309, 0xdc2626, 0x16a34a, 0xf59e0b, 0x92400e, 0xbe123c, 0x65a30d, 0xd97706, 0x7c2d12];
  for (let i = 0; i < 9; i++) {
    const d = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.16, 0.045, 20), plateMat);
    d.add(plate);
    const food = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 14, 10),
      new THREE.MeshStandardMaterial({ color: foodCols[i], roughness: 0.65 })
    );
    food.scale.y = 0.55;
    food.position.y = 0.06;
    d.add(food);
    d.position.set(-1.35 + (i % 5) * 0.68, 0.92, i < 5 ? -0.26 : 0.26);
    if (i >= 5) d.position.x = -1.0 + (i - 5) * 0.68;
    d.visible = false;
    g.add(d);
    g.userData.dishes.push(d);
  }
  // two candles, lit from the start
  [-1.62, 1.62].forEach((x) => {
    const candle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7 })
    );
    candle.position.set(x, 1.06, 0);
    g.add(candle);
    const flame = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.055),
      new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xff9500, emissiveIntensity: 1.4 })
    );
    flame.position.set(x, 1.3, 0);
    flame.name = "flame";
    g.add(flame);
  });
  g.position.set(0, 0, 0.9);
  return g;
}
const table = makeTable();
scene.add(table);

/* ---------- snow ---------- */
const SNOW = 900;
const snowPos = new Float32Array(SNOW * 3);
for (let i = 0; i < SNOW; i++) {
  snowPos[i * 3] = (Math.random() - 0.5) * 26;
  snowPos[i * 3 + 1] = Math.random() * 12;
  snowPos[i * 3 + 2] = (Math.random() - 0.5) * 18;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
scene.add(new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.055, transparent: true, opacity: 0.85 })));

/* ---------- Garrosh + Butcher (reused GLBs) ---------- */
const mixers = [];
const manager = new THREE.LoadingManager();
// Real byte progress (models are ~62 MB together; item counts would lie).
const EXPECTED_BYTES = 62_000_000;
const loadedByFile = {};
function reportProgress(file, loaded) {
  loadedByFile[file] = loaded;
  const sum = Object.values(loadedByFile).reduce((a, b) => a + b, 0);
  const pct = Math.min(99, Math.round((sum / EXPECTED_BYTES) * 100));
  loaderText.textContent = `Loading Garrosh & Butcher… ${pct}%`;
  loaderBar.style.width = pct + "%";
}
manager.onLoad = () => loaderEl.classList.add("isHidden");
manager.onError = () => {
  loaderEl.classList.add("isHidden");
  $("fallback").classList.remove("isHidden");
};

function pickClip(clips, names) {
  for (const n of names) {
    const hit = clips.find((c) => c.name.toLowerCase().includes(n));
    if (hit) return hit;
  }
  return clips[0];
}

const gltf = new GLTFLoader(manager);
for (const m of CONFIG.models) {
  gltf.load(
    CONFIG.assetBase + m.file,
    (g) => {
      const obj = g.scene;
      const holder = new THREE.Group();
      holder.add(obj);
      holder.rotation.y = m.rotY;
      scene.add(holder);

      let mixer = null;
      if (g.animations.length) {
        mixer = new THREE.AnimationMixer(obj);
        const clip = pickClip(g.animations, ["walk", "idle", "run", "move"]);
        if (clip) mixer.clipAction(clip).play();
        mixers.push(mixer);
        mixer.update(0.01); // pose the skeleton before measuring
      }

      // Fit by RENDERED size. Box3.setFromObject ignores skinning bones,
      // so it under-measures these models and they render enormous.
      // SkinnedMesh.computeBoundingBox() accounts for the bones.
      const renderedBox = () => {
        scene.updateMatrixWorld(true);
        const union = new THREE.Box3();
        let any = false;
        obj.traverse((o) => {
          if (!o.isMesh) return;
          let b = null;
          if (o.isSkinnedMesh && o.computeBoundingBox) {
            o.computeBoundingBox();
            b = o.boundingBox;
          } else if (o.geometry) {
            o.geometry.computeBoundingBox();
            b = o.geometry.boundingBox;
          }
          if (b && !b.isEmpty()) {
            union.union(b.clone().applyMatrix4(o.matrixWorld));
            any = true;
          }
        });
        return any ? union : new THREE.Box3().setFromObject(obj);
      };

      let box = renderedBox();
      let size = new THREE.Vector3();
      box.getSize(size);
      if (size.y > 0.0001) holder.scale.setScalar(m.height / size.y);

      box = renderedBox();
      const center = new THREE.Vector3();
      box.getCenter(center);
      holder.position.x += m.x - center.x;
      holder.position.y += -box.min.y;
      holder.position.z += -0.7 - center.z;
    },
    (xhr) => reportProgress(m.file, xhr.loaded),
    () => { /* manager.onError shows fallback; primitives still playable */ }
  );
}
// safety: never leave the loader up forever on slow mobile data;
// the scene and game are playable behind it either way
setTimeout(() => loaderEl.classList.add("isHidden"), 20000);

/* ---------- verse crawl (full line, readable, fades as one) ---------- */
let verseIdx = 0;
function showVerse() {
  const v = CONFIG.verses[verseIdx % CONFIG.verses.length];
  const crawl = $("crawl");
  crawl.style.opacity = 0;
  setTimeout(() => {
    $("ref").textContent = v.ref;
    $("line").textContent = v.line;
    crawl.style.opacity = 1;
  }, 450);
  verseIdx++;
}
showVerse();
setInterval(showVerse, CONFIG.verseMs);

/* ---------- game: tap falling stars, collect 27, capped ---------- */
const stars = [];
const starGeo = new THREE.OctahedronGeometry(0.34);
const starMat = new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xcc9500, emissiveIntensity: 0.85 });
let count = 0, won = false, spawnTimer = 0;

function spawnStar() {
  const s = new THREE.Mesh(starGeo, starMat);
  const spread = innerWidth < innerHeight ? 3.6 : 7.5; // keep stars on a portrait screen
  s.position.set((Math.random() - 0.5) * spread, 6.2 + Math.random() * 1.8, (Math.random() - 0.5) * 2);
  s.userData.vy = 0.45 + Math.random() * 0.35;
  scene.add(s);
  stars.push(s);
}

function collect(star) {
  scene.remove(star);
  stars.splice(stars.indexOf(star), 1);
  if (won || count >= CONFIG.goal) return;
  count++;
  $("countNum").textContent = count;
  const b = tree.userData.baubles[count - 1];
  if (b) { b.material.color.set(0xffd76a); b.material.emissive.set(0xcc9500); b.material.emissiveIntensity = 0.9; }
  const dish = table.userData.dishes[Math.floor((count - 1) / 3)]; // one dish every 3 stars
  if (dish) dish.visible = true;
  if (count >= CONFIG.goal) win();
}

function win() {
  won = true;
  $("hint").classList.add("isHidden");
  $("victory").classList.remove("isHidden");
}

$("again").addEventListener("click", () => {
  count = 0; won = false;
  $("countNum").textContent = 0;
  tree.userData.baubles.forEach((b) => { b.material.color.set(0x334155); b.material.emissive.set(0x000000); });
  table.userData.dishes.forEach((d) => { d.visible = false; });
  $("victory").classList.add("isHidden");
  $("hint").classList.remove("isHidden");
});

// Forgiving tap: collect the nearest star within 90px of the finger,
// not only a pixel-perfect hit on a small moving 3D object.
const proj = new THREE.Vector3();
addEventListener("pointerdown", (e) => {
  if (won || e.target.closest("button, a")) return;
  let best = null, bestDist = 90;
  for (const s of stars) {
    proj.copy(s.position).project(camera);
    const sx = ((proj.x + 1) / 2) * innerWidth;
    const sy = ((1 - proj.y) / 2) * innerHeight;
    const d = Math.hypot(sx - e.clientX, sy - e.clientY);
    if (d < bestDist) { bestDist = d; best = s; }
  }
  if (best) collect(best);
});

/* ---------- loop / resize ---------- */
const clock = new THREE.Clock();
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  mixers.forEach((m) => m.update(dt));

  const pos = snowGeo.attributes.position;
  for (let i = 0; i < SNOW; i++) {
    let y = pos.getY(i) - dt * 0.55;
    if (y < 0) y = 12;
    pos.setY(i, y);
  }
  pos.needsUpdate = true;

  const treeStar = tree.getObjectByName("treeStar");
  if (treeStar) treeStar.rotation.y += dt * 1.6;

  spawnTimer -= dt;
  if (!won && spawnTimer <= 0 && stars.length < 8) { spawnStar(); spawnTimer = 0.65; }
  for (let i = stars.length - 1; i >= 0; i--) {
    const s = stars[i];
    s.position.y -= s.userData.vy * dt;
    s.rotation.y += dt * 2.4;
    if (s.position.y < 0.25) { scene.remove(s); stars.splice(i, 1); }
  }
  renderer.render(scene, camera);
}
tick();

addEventListener("resize", layout);
