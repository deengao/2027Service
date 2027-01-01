import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const HORIZON = 0x1c2b4d;
const SNOW_COUNT = 700;
const TAP_RADIUS = 90; // px, at least: collect the nearest star to the finger, not only a pixel-perfect hit
const MAX_PIXEL_RATIO = 2.5; // sharp on phone screens; lowered while running if the device struggles
const WALK_SPEED = 1.9; // units per second, matched by eye to the walk clip

const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
const rand = (min, max) => min + Math.random() * (max - min);
const easeOut = (t) => 1 - (1 - t) ** 3;

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/* ---------- small textures, drawn rather than downloaded ---------- */
function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const softDot = () => canvasTexture(32, 32, (g) => {
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "#fff");
  r.addColorStop(0.4, "rgba(255,255,255,.8)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
});

const softGlow = () => canvasTexture(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i <= 8; i++) r.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2.6})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
});

const woodGrain = () => canvasTexture(512, 256, (g) => {
  g.fillStyle = "#8a5527";
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 260; i++) {
    const y = rand(0, 256), bend = rand(-7, 7);
    g.strokeStyle = `rgba(${Math.random() < 0.6 ? "52,27,9" : "196,136,74"},${rand(0.08, 0.34)})`;
    g.lineWidth = rand(0.5, 2.2);
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(170, y + bend, 340, y - bend, 512, y);
    g.stroke();
  }
  g.fillStyle = "rgba(30,14,4,.75)"; // gaps between planks
  for (const y of [63, 127, 191]) g.fillRect(0, y, 512, 2);
});

const snowBumps = () => {
  const t = canvasTexture(256, 256, (g) => {
    const px = g.createImageData(256, 256);
    for (let i = 0; i < px.data.length; i += 4) px.data.fill(rand(90, 200), i, i + 3), (px.data[i + 3] = 255);
    g.putImageData(px, 0, 0);
    g.globalAlpha = 0.5; // soften the noise into small drifts
    for (const s of [0.5, 0.25, 0.12]) g.drawImage(g.canvas, 0, 0, 256 * s, 256 * s, 0, 0, 256, 256);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  return t;
};

/* ---------- pine trees: tiers of pointed, drooping, snow-dusted branches ---------- */
// tiers: [radius, height, base y] from bottom to top
function pineGeometry(tiers, points, rings) {
  const pos = [], col = [], idx = [];
  const dark = new THREE.Color(0x031f12), green = new THREE.Color(0x1c6b38), white = new THREE.Color(0xf2f7ff);
  const c = new THREE.Color();
  tiers.forEach(([r, h, y], tier) => {
    const start = pos.length / 3, n = points * 2;
    const twist = tier * 1.7;
    const reach = Array.from({ length: n }, (_, i) => (i % 2 ? rand(0.93, 1.07) : rand(0.68, 0.78)));
    const dusted = Array.from({ length: n }, (_, i) => (i % 2 ? rand(0, 1) ** 1.6 : 0));
    // rings run down the outside of the tier; the last one tucks back underneath
    for (let j = 0; j <= rings + 1; j++) {
      const under = j > rings;
      const t = under ? 0.5 : j / rings;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + twist;
        const tip = i % 2;
        const rad = r * t * THREE.MathUtils.lerp(1, reach[i], t);
        const droop = tip ? 0.17 * h * t ** 3 : 0;
        pos.push(Math.sin(a) * rad, under ? y + h * 0.2 : y + h * (1 - t ** 0.9) - droop, Math.cos(a) * rad);
        c.copy(dark).lerp(green, under ? 0 : 0.25 + 0.75 * t * (tip ? 1 : 0.45));
        if (!under) c.lerp(white, dusted[i] * THREE.MathUtils.smoothstep(t, 0.6, 1) * 0.8);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let j = 0; j <= rings; j++) {
      for (let i = 0; i < n; i++) {
        const a = start + j * n + i, b = start + j * n + ((i + 1) % n);
        idx.push(a, a + n, b, b, a + n, b + n);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------- backdrop: night sky, snowfield, distant pines ---------- */
function makeBackdrop() {
  const g = new THREE.Group();

  const sky = canvasTexture(4, 256, (ctx) => {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#050815");
    grad.addColorStop(0.38, "#081024");
    grad.addColorStop(0.5, "#1c2b4d"); // HORIZON, so the fogged ground melts into it
    grad.addColorStop(1, "#1c2b4d");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, 256);
  });
  g.add(new THREE.Mesh(
    new THREE.SphereGeometry(90, 24, 24),
    new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false })
  ));

  const ground = mesh(new THREE.CircleGeometry(85, 64), std(0x6a7fae, { roughness: 1, bumpMap: snowBumps(), bumpScale: 1.5 }));
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  g.add(ground);

  const pineTiers = [[1, 1.5, 0.3], [0.82, 1.35, 1], [0.6, 1.2, 1.7], [0.38, 1, 2.4]];
  const pines = new THREE.InstancedMesh(pineGeometry(pineTiers, 9, 3), std(0x5f86a8, { vertexColors: true }), 46);
  const m = new THREE.Matrix4(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pines.count; i++) {
    const x = (i / (pines.count - 1) - 0.5) * 56 + rand(-0.6, 0.6);
    const size = rand(0.8, 1.7);
    m.compose(new THREE.Vector3(x, -0.1, rand(-20, -11)), spin.setFromAxisAngle(up, rand(0, 6)), new THREE.Vector3(size, size, size));
    pines.setMatrixAt(i, m);
  }
  g.add(pines);
  return g;
}

let haloMap;
function halo(color, size) {
  haloMap ??= softGlow();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloMap, color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sprite.scale.setScalar(size);
  return sprite;
}

/* ---------- Christmas tree: one bauble per star collected ---------- */
const TIERS = Array.from({ length: 9 }, (_, i) => { // [radius, height, base y]
  const t = i / 8;
  return [1.62 - 1.2 * t, 1.25 - 0.3 * t, 0.42 + 3.27 * t];
});
const BAUBLE_COLORS = [0xffab1a, 0xe8202c, 0x2f9dff, 0xffe9b0];

function makeTree(goal) {
  const g = new THREE.Group();
  const branches = mesh(pineGeometry(TIERS, 21, 6), std(0xffffff, { vertexColors: true }));
  g.add(branches);
  g.add(mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.6, 10), std(0x5b3a1e), 0, 0.3, 0));

  const topStar = mesh(starGeometry(0.36), starMaterial(), 0, 4.75, 0);
  g.add(topStar);

  // where the branches end, looking in from direction a at height y
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), inward = new THREE.Vector3();
  function surfaceRadius(a, y) {
    inward.set(-Math.sin(a), 0, -Math.cos(a));
    ray.set(from.copy(inward).multiplyScalar(-3).setY(y), inward);
    const hit = ray.intersectObject(branches)[0];
    return hit ? 3 - hit.distance : 0.3;
  }
  const sphere = new THREE.SphereGeometry(0.1, 24, 18);
  const baubles = [];
  for (let i = 0; i < goal; i++) {
    // Zigzag up the side facing the camera, so every bauble is seen.
    // The square root keeps them evenly spread as the tree narrows.
    const f = 1 - Math.sqrt(1 - (i + 0.5) / goal);
    const sweep = f * 5;
    const back = Math.floor(sweep) % 2;
    const across = back ? 1 - (sweep % 1) : sweep % 1;
    const a = (across - 0.5) * 2.3;
    const y = 0.72 + f * 3.5;
    const r = surfaceRadius(a, y) + 0.05;
    const b = mesh(sphere, std(0x3d4f6b, { roughness: 0.25 }), Math.sin(a) * r, y, Math.cos(a) * r);
    b.castShadow = false;
    b.userData.color = BAUBLE_COLORS[i % BAUBLE_COLORS.length];
    b.userData.halo = halo(b.userData.color, 0.62);
    b.userData.halo.visible = false;
    b.add(b.userData.halo);
    g.add(b);
    baubles.push(b);
  }

  g.position.set(0, 0, -1.9);
  return { group: g, baubles, topStar };
}

function setBauble(b, lit) {
  b.material.color.set(lit ? b.userData.color : 0x3d4f6b);
  b.material.emissive.set(lit ? b.userData.color : 0x000000);
  b.material.emissiveIntensity = 0.55;
  b.userData.halo.visible = lit;
}

/* ---------- banquet table: dishes arrive as stars are collected ---------- */
const sphereFood = (color, r, sy = 1, x = 0, z = 0) => {
  const s = mesh(new THREE.SphereGeometry(r, 16, 12), std(color, { roughness: 0.55 }), x, 0.03 + r * sy, z);
  s.scale.y = sy;
  return s;
};
const FOOD = {
  loaves: () => [-0.08, 0.08].map((z) => {
    const loaf = mesh(new THREE.CapsuleGeometry(0.075, 0.17, 4, 12), std(0xc98a3f), 0, 0.09, z);
    loaf.rotation.z = Math.PI / 2;
    return loaf;
  }),
  fish: () => [-0.07, 0.08].flatMap((z) => {
    const body = sphereFood(0x9fb4c4, 0.14, 0.4, -0.02, z);
    body.scale.z = 0.42;
    const tail = mesh(new THREE.ConeGeometry(0.06, 0.09, 4), std(0x7f97a9), 0.15, 0.085, z);
    tail.rotation.z = Math.PI / 2;
    return [body, tail];
  }),
  roast: () => {
    const bone = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.22, 8), std(0xfff4dc), 0.2, 0.15, 0);
    bone.rotation.z = Math.PI / 2;
    const meat = sphereFood(0x8f3f1c, 0.16, 0.75);
    return [meat, bone, sphereFood(0xfff4dc, 0.035, 1, 0.31, 0).translateY(0.085)];
  },
  fruit: () => [[-0.07, -0.05, 0xe8492f], [0.08, -0.04, 0xf59e0b], [0, 0.08, 0x8bbf3a]]
    .map(([x, z, c]) => sphereFood(c, 0.08, 1, x, z)),
  pudding: () => [sphereFood(0x4a2413, 0.15, 0.8), sphereFood(0xfff8ec, 0.1, 0.5).translateY(0.17), sphereFood(0xd92635, 0.032).translateY(0.25)],
};
const MENU = ["loaves", "fruit", "roast", "pudding", "fish", "pudding", "fish", "loaves", "fruit"];

function makeTable() {
  const g = new THREE.Group();
  const wood = std(0xffffff, { map: woodGrain(), roughness: 0.7 });
  const gold = std(0xe0a93a, { roughness: 0.35 });
  const cloth = std(0xa51d2a, { roughness: 0.95 });
  const white = std(0xf8fafc, { roughness: 0.35 });
  g.add(mesh(new THREE.BoxGeometry(2.7, 0.12, 1.15), wood, 0, 0.82, 0));
  g.add(mesh(new THREE.BoxGeometry(2.1, 0.02, 1.19), cloth, 0, 0.885, 0));
  g.add(mesh(new THREE.BoxGeometry(2.1, 0.3, 0.02), cloth, 0, 0.745, 0.59));
  g.add(mesh(new THREE.BoxGeometry(2.1, 0.035, 0.026), gold, 0, 0.625, 0.59));
  for (const x of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.035, 0.024, 1.19), gold, x, 0.886, 0));
  for (const x of [-1.2, 1.2]) {
    for (const z of [-0.45, 0.45]) g.add(mesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), wood, x, 0.4, z));
  }

  const dishes = MENU.map((name, i) => {
    const d = new THREE.Group();
    d.add(mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.04, 24), white), ...FOOD[name]());
    const backRow = i < 5;
    d.position.set(backRow ? (i - 2) * 0.5 : (i - 6.5) * 0.52, 0.92, backRow ? -0.27 : 0.27);
    d.visible = false;
    g.add(d);
    return d;
  });

  const flames = [-1.25, 1.25].map((x) => {
    g.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.32, 12), std(0xfef3c7), x, 1.04, 0));
    const flame = mesh(new THREE.SphereGeometry(0.05, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffc35a }), x, 1.28, 0);
    flame.castShadow = false;
    const glow = halo(0xff9a3c, 0.9);
    glow.position.copy(flame.position);
    g.add(flame, glow);
    return flame;
  });

  g.position.set(0, 0, 0.9);
  return { group: g, dishes, flames };
}

/* ---------- stars ---------- */
function starGeometry(r) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const d = i % 2 ? r * 0.48 : r;
    s[i ? "lineTo" : "moveTo"](Math.cos(a) * d, Math.sin(a) * d);
  }
  const bevel = r * 0.16;
  const geo = new THREE.ExtrudeGeometry(s, { depth: r * 0.16, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 });
  return geo.center();
}
const starMaterial = () => std(0xffb925, { emissive: 0xd98200, emissiveIntensity: 0.7, roughness: 0.35 });

/* ---------- Garrosh + Butcher: walk in through the snow, then stand ---------- */

// Fit by RENDERED size. Box3.setFromObject ignores skinning bones, so it
// mis-measures these models; SkinnedMesh.computeBoundingBox() accounts for them.
function renderedBox(root) {
  root.updateMatrixWorld(true);
  const union = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const owner = o.isSkinnedMesh ? o : o.geometry;
    owner.computeBoundingBox();
    union.union(owner.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  return union;
}

function makeCharacter(gltf, spec, { walkIn, reflections, anisotropy }) {
  const model = gltf.scene;
  const holder = new THREE.Group(); // origin = the spot between the feet
  holder.add(model);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false; // bounds are measured at the origin, not along the walk
    o.material.envMap = reflections;
    o.material.envMapIntensity = 0.85;
    for (const map of [o.material.map, o.material.normalMap]) if (map) map.anisotropy = anisotropy;
  });

  const clip = gltf.animations[0];
  const mixer = new THREE.AnimationMixer(model);
  const bone = (name) => model.getObjectByName(name);

  // The clips have no idle, so stand still at the moment of the walk
  // where the feet pass each other.
  let restTime = 0;
  if (clip) {
    mixer.clipAction(clip).play();
    const l = new THREE.Vector3(), r = new THREE.Vector3();
    let closest = Infinity;
    for (let t = 0; t < clip.duration; t += clip.duration / 40) {
      mixer.setTime(t);
      model.updateMatrixWorld(true);
      const gap = bone("LeftFoot").getWorldPosition(l).distanceTo(bone("RightFoot").getWorldPosition(r));
      if (gap < closest) { closest = gap; restTime = t; }
    }
    mixer.setTime(restTime);
  }

  const box = renderedBox(model);
  const scale = spec.height / (box.max.y - box.min.y);
  const center = box.getCenter(new THREE.Vector3());
  model.scale.multiplyScalar(scale);
  model.position.sub(center.setY(box.min.y)).multiplyScalar(scale);

  const side = Math.sign(spec.x);
  const from = new THREE.Vector2(side * 7.5, -4.5), to = new THREE.Vector2(spec.x, spec.z);
  const heading = Math.atan2(to.x - from.x, to.y - from.y);
  const walkSeconds = from.distanceTo(to) / WALK_SPEED;
  let t = walkIn && clip ? 0 : walkSeconds;
  let breathing = null; // [bone, resting rotation, amount]
  let time = side;

  function settle() {
    if (clip) mixer.setTime(restTime);
    breathing = [["Spine01", 0.025], ["Head", -0.03], ["LeftArm", 0.03], ["RightArm", 0.03]]
      .filter(([name]) => bone(name))
      .map(([name, amount]) => [bone(name), bone(name).quaternion.clone(), amount]);
  }

  const delta = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  function update(dt, celebrating) {
    time += dt;
    if (breathing) {
      for (const [b, rest, amount] of breathing) {
        b.quaternion.copy(rest).multiply(delta.setFromAxisAngle(X, Math.sin(time * 1.9) * amount));
      }
      holder.position.y = celebrating ? Math.abs(Math.sin(time * 4.5)) * 0.28 : holder.position.y * Math.exp(-10 * dt);
      return;
    }
    const untilRest = clip ? (restTime - (mixer.time % clip.duration) + clip.duration) % clip.duration : 0;
    t += dt;
    mixer.update(dt);
    const k = Math.min(t / walkSeconds, 1);
    holder.position.set(THREE.MathUtils.lerp(from.x, to.x, k), 0, THREE.MathUtils.lerp(from.y, to.y, k));
    // turn to face the table over the last steps
    const turn = THREE.MathUtils.smoothstep(t, walkSeconds - 0.9, walkSeconds);
    holder.rotation.y = THREE.MathUtils.lerp(heading, spec.rotY, turn);
    if (k === 1 && untilRest <= dt) settle(); // arrived: finish the stride, then stand
  }

  if (t) {
    holder.position.set(to.x, 0, to.y);
    holder.rotation.y = spec.rotY;
    settle();
  }
  return { holder, update };
}

/* ---------- the world ---------- */
export function createWorld({ canvas, config, freeRegion, onProgress, onModelsSettled, onLanded }) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  let pixelRatio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(HORIZON, 18, 46);

  scene.add(new THREE.HemisphereLight(0xbdd2ff, 0x3a3550, 0.95));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.3);
  key.position.set(4, 9, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.03;
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 7, bottom: -5, near: 1, far: 28 });
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 1.0); // icy edge light from behind
  rim.position.set(-3, 5, -8);
  scene.add(rim);
  const candleLight = new THREE.PointLight(0xffb35c, 9, 9);
  candleLight.position.set(0, 1.9, 1.5);
  scene.add(candleLight);
  const treeLight = new THREE.PointLight(0xffd98a, 0, 14); // brightens star by star
  treeLight.position.set(0, 2.8, 0.6);
  scene.add(treeLight);

  const tree = makeTree(config.goal);
  const table = makeTable();
  scene.add(makeBackdrop(), tree.group, table.group);

  const snowPos = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos.set([rand(-13, 13), rand(0, 12), rand(-12, 5)], i * 3);
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
    map: softDot(), size: 0.13, transparent: true, opacity: 0.9, depthWrite: false,
  }));
  snow.frustumCulled = false;
  scene.add(snow);

  /* ----- camera: fit the banquet into the space the text leaves free ----- */
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const CONTENT = { halfWidth: 3.45, height: 5.9, midY: 2.45 };
  const view = { dist: 0, x: 0, y: 0 }, target = { dist: 0, x: 0, y: 0 };

  function applyView() {
    camera.position.set(0, CONTENT.midY + view.dist * 0.13, view.dist);
    camera.lookAt(0, CONTENT.midY, 0);
    camera.setViewOffset(innerWidth, innerHeight, view.x, view.y, innerWidth, innerHeight);
    camera.updateMatrixWorld();
    scene.fog.near = view.dist + 5;
    scene.fog.far = view.dist + 34;
  }

  function layout({ snap = false } = {}) {
    const r = freeRegion();
    const pxPerUnit = Math.max(20, Math.min((r.right - r.left) / (CONTENT.halfWidth * 2), (r.bottom - r.top) / CONTENT.height));
    target.dist = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * pxPerUnit);
    target.x = innerWidth / 2 - (r.left + r.right) / 2;
    target.y = innerHeight / 2 - (r.top + r.bottom) / 2;
    if (snap || calm) Object.assign(view, target);
    applyView();
  }

  function resize() {
    camera.aspect = innerWidth / innerHeight;
    renderer.setSize(innerWidth, innerHeight, false);
    layout({ snap: true });
  }
  resize();
  addEventListener("resize", resize);

  /* ----- falling stars ----- */
  const starGeo = starGeometry(0.34);
  const starMat = starMaterial();
  let falling = [], flying = [], popping = [];
  let spawnTimer = 0, lit = 0, celebrating = false;

  const ray = new THREE.Vector3();
  function worldAt(px, py, z) { // screen point -> world point on the plane at depth z
    ray.set((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position);
    return ray.multiplyScalar((z - camera.position.z) / ray.z).add(camera.position);
  }
  function screenOf(obj) {
    ray.copy(obj.position).project(camera);
    return { x: ((ray.x + 1) / 2) * innerWidth, y: ((1 - ray.y) / 2) * innerHeight };
  }

  function spawnStar() {
    const s = new THREE.Mesh(starGeo, starMat);
    const r = freeRegion();
    const reach = Math.min((r.right - r.left) / 2 - 28, innerHeight * 0.6);
    const px = (r.left + r.right) / 2 + rand(-reach, reach);
    s.position.copy(worldAt(px, -30, rand(1.8, 2.8)));
    s.userData.vy = rand(0.95, 1.5);
    s.userData.phase = rand(0, 6);
    scene.add(s);
    falling.push(s);
  }

  function updateStars(dt) {
    spawnTimer -= dt;
    if (!celebrating && spawnTimer <= 0 && falling.length < 9) {
      spawnStar();
      spawnTimer = 0.6;
    }
    falling = falling.filter((s) => {
      s.position.y -= s.userData.vy * dt;
      s.userData.phase += dt * 2.2;
      s.rotation.y = Math.sin(s.userData.phase) * 0.9; // twinkle without ever turning edge-on
      s.scale.setScalar(Math.min(1, Math.max(0.01, s.position.y / 0.6))); // melt into the snow
      if (s.position.y > 0.05) return true;
      scene.remove(s);
      return false;
    });
    flying = flying.filter((f) => {
      f.t = Math.min(1, f.t + dt / 0.65);
      const k = easeOut(f.t);
      f.star.position.lerpVectors(f.from, f.to, k);
      f.star.position.y += Math.sin(k * Math.PI) * 0.6;
      f.star.rotation.y += dt * 14;
      f.star.scale.setScalar(1 - 0.7 * k);
      if (f.t < 1) return true;
      scene.remove(f.star);
      land(f.index);
      return false;
    });
    popping = popping.filter((p) => {
      p.t = Math.min(1, p.t + dt / 0.35);
      p.obj.scale.setScalar(0.3 + 0.7 * easeOut(p.t) + Math.sin(p.t * Math.PI) * 0.35);
      return p.t < 1;
    });
  }

  function pop(obj) {
    obj.visible = true;
    popping.push({ obj, t: 0 });
  }

  function land(index) {
    lit++;
    setBauble(tree.baubles[index], true);
    pop(tree.baubles[index]);
    // spread the dishes over the whole game; the last star serves the last dish
    const served = Math.floor((lit / config.goal) * table.dishes.length);
    table.dishes.slice(0, served).filter((d) => !d.visible).forEach(pop);
    if (lit === config.goal) {
      celebrating = true;
      falling.forEach((s) => scene.remove(s));
      falling = [];
    }
    onLanded(lit - 1);
  }

  /* ----- characters ----- */
  const characters = [];
  const pmrem = new THREE.PMREMGenerator(renderer);
  const reflections = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  pmrem.dispose();
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const progress = config.models.map(() => 0);
  Promise.allSettled(config.models.map(async (spec, i) => {
    const gltf = await loader.loadAsync(config.assetBase + spec.file, (e) => {
      if (!e.lengthComputable) return;
      progress[i] = Math.min(1, e.loaded / e.total);
      onProgress(progress.reduce((a, b) => a + b, 0) / progress.length);
    });
    const c = makeCharacter(gltf, spec, { walkIn: !calm, reflections, anisotropy });
    characters.push(c);
    c.update(0, false); // put it at the start of its walk before the first frame
    scene.add(c.holder);
  })).then((results) => {
    results.forEach((r) => r.reason && console.error(r.reason));
    onModelsSettled(config.models.filter((_, i) => results[i].status === "rejected").map((m) => m.name));
  });

  /* ----- loop ----- */
  // Start at full sharpness and step down only if this device cannot keep up.
  let sampled = 0, frames = 0;
  function adaptResolution(seconds) {
    if (seconds > 1 || characters.length < config.models.length) return; // tab was hidden, or still loading
    sampled += seconds;
    if (++frames < 50) return;
    if (sampled / frames > 1 / 40 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio * 0.8);
      renderer.setPixelRatio(pixelRatio);
    }
    sampled = frames = 0;
  }

  const clock = new THREE.Clock();
  let time = 0;
  renderer.setAnimationLoop(() => {
    const elapsed = clock.getDelta();
    adaptResolution(elapsed);
    const dt = Math.min(elapsed, 0.05);
    time += dt;

    const ease = 1 - Math.exp(-4 * dt);
    for (const k in view) view[k] += (target[k] - view[k]) * ease;
    applyView();

    characters.forEach((c) => c.update(dt, celebrating && !calm));
    updateStars(dt);

    if (!calm) {
      for (let i = 0; i < SNOW_COUNT; i++) {
        const y = snowPos[i * 3 + 1] - dt * (0.5 + (i % 5) * 0.09);
        snowPos[i * 3 + 1] = y < 0 ? 12 : y;
        snowPos[i * 3] += Math.sin(time * 0.8 + i) * dt * 0.12;
      }
      snowGeo.attributes.position.needsUpdate = true;
      tree.topStar.rotation.y = Math.sin(time * 0.8) * 0.6;
      table.flames.forEach((f, i) => f.scale.set(1, 1.7 + Math.sin(time * 11 + i * 2) * 0.2, 1));
      candleLight.intensity = 9 + Math.sin(time * 9) * 0.6;
    }
    const glow = (lit / config.goal) * 16 + (celebrating ? 10 : 0);
    treeLight.intensity += (glow - treeLight.intensity) * ease;
    tree.topStar.material.emissiveIntensity = 0.5 + treeLight.intensity / 22;

    renderer.render(scene, camera);
  });

  return {
    layout,
    starNear(x, y) {
      let best = null, bestDist = Math.max(TAP_RADIUS, Math.min(innerWidth, innerHeight) * 0.16);
      for (const s of falling) {
        const p = screenOf(s);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestDist) { bestDist = d; best = s; }
      }
      return best;
    },
    lowestStar() {
      const visible = falling.filter((s) => screenOf(s).y > 0);
      return visible.reduce((low, s) => (!low || s.position.y < low.position.y ? s : low), null);
    },
    sendToTree(star, index) {
      falling = falling.filter((s) => s !== star);
      const to = tree.baubles[index].getWorldPosition(new THREE.Vector3());
      flying.push({ star, index, from: star.position.clone(), to, t: 0 });
    },
    reset() {
      [...falling, ...flying.map((f) => f.star)].forEach((s) => scene.remove(s));
      falling = [];
      flying = [];
      popping = [];
      lit = 0;
      celebrating = false;
      tree.baubles.forEach((b) => { setBauble(b, false); b.scale.setScalar(1); });
      table.dishes.forEach((d) => { d.visible = false; });
    },
  };
}
