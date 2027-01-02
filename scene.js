import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const HORIZON = 0x1c2b4d;
const SNOW_COUNT = 700;
const TAP_RADIUS = 90; // px, at least: collect the nearest piece to the finger, not only a pixel-perfect hit
const MAX_PIXEL_RATIO = 2.5; // sharp on phone screens; lowered while running if the device struggles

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

/* ---------- backdrop: night sky, snowfield, road, moon ---------- */
const PINE_TIERS = [[1, 1.5, 0.3], [0.82, 1.35, 1], [0.6, 1.2, 1.7], [0.38, 1, 2.4]];
const makePines = (count) => {
  const pines = new THREE.InstancedMesh(pineGeometry(PINE_TIERS, 9, 3), std(0x5f86a8, { vertexColors: true }), count);
  pines.frustumCulled = false;
  return pines;
};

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

  // the road they run down: packed snow with cart ruts, fading out at the edges
  const roadMap = canvasTexture(256, 512, (c) => {
    c.fillStyle = "#8e8fa6";
    c.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 1500; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? "70,66,92" : "205,212,235"},${rand(0.05, 0.3)})`;
      c.beginPath();
      c.ellipse(rand(0, 256), rand(0, 512), rand(1, 7), rand(2, 12), 0, 0, 7);
      c.fill();
    }
    for (const x of [84, 172]) {
      const rut = c.createLinearGradient(x - 13, 0, x + 13, 0);
      rut.addColorStop(0, "rgba(52,48,72,0)");
      rut.addColorStop(0.5, "rgba(52,48,72,.6)");
      rut.addColorStop(1, "rgba(52,48,72,0)");
      c.fillStyle = rut;
      c.fillRect(x - 13, 0, 26, 512);
    }
    c.globalCompositeOperation = "destination-in";
    const edge = c.createLinearGradient(0, 0, 256, 0);
    edge.addColorStop(0, "rgba(0,0,0,0)");
    edge.addColorStop(0.16, "#000");
    edge.addColorStop(0.84, "#000");
    edge.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = edge;
    c.fillRect(0, 0, 256, 512);
  });
  roadMap.wrapT = THREE.RepeatWrapping;
  roadMap.repeat.set(1, 10);
  const road = mesh(new THREE.PlaneGeometry(5, 90), std(0xffffff, { map: roadMap, transparent: true, roughness: 1, depthWrite: false }), 0, 0.01, -27);
  road.rotation.x = -Math.PI / 2;
  road.castShadow = false;
  g.add(road);

  const bumps = ground.material.bumpMap;
  return {
    group: g,
    roadMap,
    scroll(distance) { // both textures slide toward the viewer together
      roadMap.offset.y = (distance / 9) % 1;
      bumps.offset.y = (distance * 40 / 170) % 1;
    },
  };
}

/* A full moon that always sits behind the scene: it is placed by where it
   should appear around the action, whatever the camera distance. */
const MOON_Z = -55;
function makeMoon() {
  const face = canvasTexture(512, 512, (c) => {
    const base = c.createRadialGradient(230, 220, 40, 256, 256, 256);
    base.addColorStop(0, "#fffdf2");
    base.addColorStop(0.75, "#fbeecb");
    base.addColorStop(1, "#e9d19c");
    c.fillStyle = base;
    c.beginPath();
    c.arc(256, 256, 255, 0, 7);
    c.fill();
    c.globalCompositeOperation = "source-atop";
    c.filter = "blur(9px)";
    // the dark seas
    for (const [x, y, rx, ry, a] of [[165, 150, 74, 60, 0.3], [262, 128, 48, 40, 0.27], [325, 180, 44, 38, 0.27], [372, 250, 34, 46, 0.24], [120, 250, 52, 88, 0.22], [205, 320, 56, 36, 0.18], [405, 158, 24, 20, 0.28]]) {
      c.fillStyle = `rgba(150,128,104,${a})`;
      c.beginPath();
      c.ellipse(x, y, rx, ry, 0.3, 0, 7);
      c.fill();
    }
    c.filter = "blur(1.5px)";
    for (let i = 0; i < 70; i++) {
      const x = rand(30, 482), y = rand(30, 482), rad = rand(2, 9);
      c.fillStyle = `rgba(160,136,104,${rand(0.06, 0.2)})`;
      c.beginPath();
      c.arc(x, y, rad, 0, 7);
      c.fill();
      c.strokeStyle = "rgba(255,255,248,.3)";
      c.lineWidth = 1.2;
      c.stroke();
    }
    c.filter = "blur(4px)"; // the bright ray crater
    c.strokeStyle = "rgba(255,255,250,.35)";
    for (let i = 0; i < 12; i++) {
      c.lineWidth = rand(1, 3);
      c.beginPath();
      c.moveTo(270, 425);
      c.lineTo(270 + Math.cos(i * 0.52) * rand(50, 120), 425 + Math.sin(i * 0.52) * rand(50, 120));
      c.stroke();
    }
  });
  const g = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1, 96),
    new THREE.MeshBasicMaterial({ map: face, color: 0xf0d9a4, transparent: true, fog: false, toneMapped: false })
  );
  const glow = halo(0xffe2a8, 5.2);
  glow.material.fog = false;
  glow.material.opacity = 0.42;
  glow.position.z = -0.1;
  g.add(glow, disc);
  return {
    group: g,
    place(camera, y, radius) {
      const reach = (camera.position.z - MOON_Z) / camera.position.z;
      g.position.set(0, camera.position.y + (y - camera.position.y) * reach, MOON_Z);
      g.scale.setScalar(radius * reach);
    },
  };
}

/* ---------- the road: pines and lantern posts that pass by as they run ---------- */
const ROAD_END = 13, ROAD_LENGTH = 66; // from the far distance to behind the viewer

function makeRoadside(goal) {
  const g = new THREE.Group();
  const pines = makePines(64);
  const spots = Array.from({ length: pines.count }, (_, i) => ({
    x: (i % 2 ? 1 : -1) * (4.9 + Math.random() ** 1.5 * 15), z: (i / pines.count) * ROAD_LENGTH, size: rand(0.9, 1.9), turn: rand(0, 6),
  }));
  g.add(pines);

  const wood = std(0x5a3520), gold = std(0xe0a93a, { roughness: 0.35 });
  const post = mergeGeometries([
    new THREE.CylinderGeometry(0.06, 0.08, 2.9, 10).translate(0, 1.45, 0),
    new THREE.CylinderGeometry(0.035, 0.035, 0.75, 8).rotateZ(Math.PI / 2).translate(-0.3, 2.72, 0),
  ]);
  const body = new THREE.SphereGeometry(0.27, 24, 18).scale(1, 0.88, 1).translate(-0.58, 2.36, 0);
  const trim = mergeGeometries([0.24, -0.24].map((y) => new THREE.CylinderGeometry(0.12, 0.12, 0.05, 14).translate(-0.58, 2.36 + y, 0))
    .concat(new THREE.CylinderGeometry(0.02, 0.05, 0.24, 8).translate(-0.58, 1.98, 0)));
  const posts = Array.from({ length: 14 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const p = mesh(post, wood, side * 2.95, 0, 0);
    p.scale.x = side; // the arm always reaches over the road
    const lantern = mesh(body, std(LANTERN_OFF, { roughness: 0.5, side: THREE.DoubleSide }));
    lantern.castShadow = false;
    lantern.userData.halo = halo(0xff7a2a, 1.9);
    lantern.userData.halo.position.set(-0.58, 2.36, 0);
    lantern.userData.halo.visible = false;
    lantern.add(lantern.userData.halo);
    p.add(lantern, mesh(trim, gold));
    g.add(p);
    return { object: p, lantern, z: Math.floor(i / 2) * (ROAD_LENGTH / 7) };
  });

  const m = new THREE.Matrix4(), at = new THREE.Vector3(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3();
  return {
    group: g,
    scroll(distance) {
      spots.forEach((s, i) => {
        at.set(s.x, -0.1, ROAD_END - ROAD_LENGTH + ((s.z + distance) % ROAD_LENGTH));
        pines.setMatrixAt(i, m.compose(at, spin.setFromAxisAngle(up, s.turn), size.setScalar(s.size)));
      });
      pines.instanceMatrix.needsUpdate = true;
      for (const p of posts) p.object.position.z = ROAD_END - ROAD_LENGTH + ((p.z + distance) % ROAD_LENGTH);
    },
    light(count) { // the road lights up as lamb is collected
      posts.forEach((p, i) => setLantern(p.lantern, count > (i / posts.length) * goal));
    },
  };
}

function makeForest() { // the trees standing behind the feast
  const pines = makePines(46);
  const m = new THREE.Matrix4(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pines.count; i++) {
    const x = (i / (pines.count - 1) - 0.5) * 56 + rand(-0.6, 0.6);
    const size = rand(0.8, 1.7) * (Math.abs(x) < 6 ? 0.72 : 1); // lower in the middle, for the moon
    m.compose(new THREE.Vector3(x, -0.1, rand(-20, -11)), spin.setFromAxisAngle(up, rand(0, 6)), new THREE.Vector3(size, size, size));
    pines.setMatrixAt(i, m);
  }
  return pines;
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

/* ---------- New Year gate: one lit lantern per lamb collected ---------- */
const LANTERN_OFF = 0x54161a, LANTERN_ON = 0xff2a12;
const GATE = { halfWidth: 1.8, beamY: 4.1 };

function plaque(text) {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = "#7a0f16";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#f0c154";
    g.lineWidth = 12;
    g.strokeRect(14, 14, 228, 228);
    g.fillStyle = "#ffd873";
    g.font = "bold 168px 'Songti SC', 'Noto Serif CJK SC', 'Noto Serif SC', SimSun, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 138);
  });
}

// A Chinese tiled roof: curved slopes front and back, rows of round tiles,
// corners that sweep up, and a gold ridge with curled ends.
function makeRoof(halfWidth, depth, height, tile, gold) {
  const g = new THREE.Group();
  const sweep = (x) => Math.abs(x / halfWidth) ** 3.2 * 0.3;
  // point on the slope: x along the roof, t from ridge (0) to eave (1)
  const slope = (x, t, side) => new THREE.Vector3(x * (0.86 + 0.14 * t), height * Math.max(0, 1 - t) ** 1.7 + sweep(x) * (0.35 + 0.65 * t), side * depth * t);

  const rows = Math.round(halfWidth * 2 / 0.13), tubes = [], caps = [];
  for (const side of [1, -1]) {
    const sheet = new THREE.PlaneGeometry(1, 1, 40, 8), p = sheet.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, ...slope(p.getX(i) * 2 * halfWidth, 0.5 - p.getY(i), side).toArray());
    sheet.computeVertexNormals();
    g.add(mesh(sheet, tile.under));
    for (let i = 0; i <= rows; i++) {
      const x = (i / rows - 0.5) * 2 * halfWidth;
      const path = new THREE.CatmullRomCurve3([0, 0.3, 0.65, 1.02].map((t) => slope(x, t, side)));
      tubes.push(new THREE.TubeGeometry(path, 8, 0.036, 7));
      caps.push(new THREE.SphereGeometry(0.044, 10, 8).translate(...slope(x, 1.03, side).toArray()));
    }
  }
  g.add(mesh(mergeGeometries(tubes), tile.top), mesh(mergeGeometries(caps), gold));
  const ridge = [-1, -0.97, -0.8, -0.4, 0, 0.4, 0.8, 0.97, 1].map((k) => {
    const v = slope(k * halfWidth, 0, 1);
    v.y += 0.03 + (Math.abs(k) === 1 ? 0.17 : 0);
    return v;
  });
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ridge), 60, 0.055, 10), gold));
  return g;
}

function makeGate(goal) {
  const g = new THREE.Group();
  const red = std(0xa3161c, { roughness: 0.45 });
  const gold = std(0xe0a93a, { roughness: 0.35 });
  const jade = std(0x17614f, { roughness: 0.45 });
  const tile = { top: std(0xd98e1f, { roughness: 0.35 }), under: std(0x7a4210, { side: THREE.DoubleSide }) }; // imperial yellow
  const { halfWidth: w, beamY } = GATE;

  for (const x of [-w, w]) {
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.13, beamY + 0.2, 24), red, x, beamY / 2 + 0.1, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.35, 24), std(0x9aa3b5), x, 0.17, 0));
    for (const y of [0.62, beamY - 0.32]) g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.07, 24), gold, x, y, 0));
  }
  // painted beams between the posts, with brackets carrying the roofs
  g.add(mesh(new THREE.BoxGeometry(w * 2, 0.17, 0.2), red, 0, beamY, 0));
  g.add(mesh(new THREE.BoxGeometry(w * 2, 0.2, 0.14), jade, 0, beamY + 0.18, 0));
  g.add(mesh(new THREE.BoxGeometry(w * 2 + 0.24, 0.07, 0.3), red, 0, beamY + 0.31, 0));
  for (const y of [-0.095, 0.085, 0.27]) g.add(mesh(new THREE.BoxGeometry(w * 2, 0.022, 0.215), gold, 0, beamY + y, 0));
  for (let i = 0; i < 9; i++) {
    const x = (i / 8 - 0.5) * (w * 2 - 0.5);
    if (Math.abs(x) > 0.4) g.add(mesh(new THREE.OctahedronGeometry(0.06).scale(1.5, 1, 0.5), gold, x, beamY + 0.18, 0.08));
  }
  for (const side of [-1, 1]) { // carved corner braces
    const brace = new THREE.Shape([[0, 0], [0.5, 0], [0.36, -0.1], [0.2, -0.13], [0.13, -0.24], [0, -0.42]].map(([x, y]) => new THREE.Vector2(x * -side, y)));
    g.add(mesh(new THREE.ExtrudeGeometry(brace, { depth: 0.06, bevelEnabled: false }), jade, side * (w - 0.11), beamY - 0.09, -0.03));
  }
  const low = makeRoof(w + 0.42, 0.46, 0.3, tile, gold);
  low.position.y = beamY + 0.36;
  const highBeam = mesh(new THREE.BoxGeometry(1.9, 0.32, 0.18), red, 0, beamY + 0.72, 0);
  const high = makeRoof(1.25, 0.42, 0.3, tile, gold);
  high.position.y = beamY + 0.88;
  g.add(low, highBeam, high);
  const sign = mesh(new THREE.BoxGeometry(0.56, 0.56, 0.06), gold, 0, beamY + 0.3, 0.5);
  const face = mesh(new THREE.PlaneGeometry(0.52, 0.52), std(0xffffff, { map: plaque("羊"), roughness: 0.5 }), 0, 0, 0.032);
  face.castShadow = face.receiveShadow = false;
  sign.add(face);
  g.add(sign);

  // three sagging strings of lanterns
  const body = new THREE.SphereGeometry(0.15, 28, 20).scale(1, 0.88, 1);
  const trim = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.07, 0.035, 16).translate(0, 0.135, 0),
    new THREE.CylinderGeometry(0.07, 0.07, 0.035, 16).translate(0, -0.135, 0),
    new THREE.CylinderGeometry(0.012, 0.028, 0.13, 8).translate(0, -0.215, 0),
  ]);
  const rows = 3, perRow = Math.ceil(goal / rows);
  const lanterns = [];
  for (let row = 0; row < rows; row++) {
    const at = (x) => new THREE.Vector3(x, 2.94 + row * 0.42 + (x / w) ** 2 * 0.2, 0.1);
    const cord = new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((k) => at(k * w).setY(at(k * w).y + 0.15)));
    g.add(mesh(new THREE.TubeGeometry(cord, 30, 0.008, 5), gold));
    const inRow = Math.min(perRow, goal - row * perRow);
    for (let i = 0; i < inRow; i++) {
      const x = ((i + 0.5) / inRow - 0.5) * (w * 2 - 0.16);
      const l = mesh(body, std(LANTERN_OFF, { roughness: 0.5 }), 0, 0, 0);
      l.position.copy(at(x));
      l.castShadow = false;
      const trimming = mesh(trim, gold);
      trimming.castShadow = false;
      l.add(trimming);
      l.userData.halo = halo(0xff7a2a, 0.85);
      l.add(l.userData.halo);
      setLantern(l, true);
      g.add(l);
      lanterns.push(l);
    }
  }
  g.position.set(0, 0, -1.7);
  return { group: g, lanterns };
}

function setLantern(l, lit) {
  l.material.color.set(lit ? LANTERN_ON : LANTERN_OFF);
  l.material.emissive.set(lit ? 0xff2000 : 0x000000);
  l.material.emissiveIntensity = 0.6;
  l.userData.halo.visible = lit;
}

/* ---------- the Lamb: a glowing figure with halo and cross banner ---------- */
// Standing it is seen from the side; running it leads the way down the road.
function makeLamb({ running = false } = {}) {
  const g = new THREE.Group();
  const wool = std(0xfff3dc, { emissive: 0xffc46b, emissiveIntensity: 0.1, roughness: 0.9 });
  const skin = std(0xf3d9bd, { emissive: 0xffb060, emissiveIntensity: 0.08, roughness: 0.7 });
  const gold = std(0xf2bd4b, { emissive: 0xd98a12, emissiveIntensity: 0.35, roughness: 0.3 });
  const dark = std(0x2b1a14, { roughness: 0.3 });

  // wool: curls spread evenly over an egg shape
  const fleece = (count, rx, ry, rz, curl, keep = () => true) => {
    const parts = [new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz)];
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count, k = Math.sqrt(1 - y * y), a = i * 2.39996;
      if (!keep(Math.cos(a) * k, y, Math.sin(a) * k)) continue;
      parts.push(new THREE.SphereGeometry(curl * rand(0.85, 1.15), 10, 7).translate(Math.cos(a) * k * rx, y * ry, Math.sin(a) * k * rz));
    }
    return mergeGeometries(parts);
  };

  g.add(mesh(fleece(130, 0.5, 0.33, 0.31, 0.085), wool, 0, 0.74, 0));
  g.add(mesh(fleece(40, 0.19, 0.25, 0.19, 0.07), wool, -0.42, 0.97, 0.03)); // neck
  g.add(mesh(new THREE.SphereGeometry(0.1, 14, 10), wool, 0.57, 0.8, 0)); // tail
  const legs = [[-0.3, 0.15], [-0.25, -0.15], [0.3, 0.15], [0.34, -0.15]].map(([x, z]) => {
    const leg = new THREE.Group(); // turns at the hip
    leg.position.set(x, 0.53, z);
    leg.add(mesh(new THREE.CylinderGeometry(0.062, 0.05, 0.5, 14), skin, 0, -0.25, 0));
    leg.add(mesh(new THREE.CylinderGeometry(0.055, 0.066, 0.08, 14), dark, 0, -0.49, 0));
    g.add(leg);
    return leg;
  });

  const head = new THREE.Group();
  head.add(mesh(new THREE.SphereGeometry(0.17, 24, 18).scale(0.92, 1.1, 1), skin));
  head.add(mesh(new THREE.SphereGeometry(0.115, 20, 14).scale(0.95, 0.85, 1.15), skin, 0, -0.07, 0.13));
  head.add(mesh(fleece(46, 0.17, 0.16, 0.16, 0.06, (x, y, z) => y > 0.1 && z < 0.72), wool, 0, 0.075, -0.03));
  for (const side of [-1, 1]) {
    const ear = mesh(new THREE.SphereGeometry(0.1, 14, 10).scale(1.25, 0.42, 0.6), skin, side * 0.235, 0.02, -0.02);
    ear.rotation.z = side * -0.35;
    head.add(ear);
    head.add(mesh(new THREE.SphereGeometry(0.026, 12, 10), dark, side * 0.085, 0.03, 0.148));
    head.add(mesh(new THREE.SphereGeometry(0.011, 8, 6), dark, side * 0.028, -0.055, 0.258));
  }
  const ring = mesh(new THREE.TorusGeometry(0.37, 0.02, 12, 56), gold, 0, 0.05, -0.16);
  head.add(ring);
  for (const [sx, sy, x, y] of [[0.05, 0.36, 0, 0.24], [0.36, 0.05, 0.2, 0.05], [0.36, 0.05, -0.2, 0.05]]) {
    head.add(mesh(new THREE.BoxGeometry(sx, sy, 0.02), gold, x, y, -0.17));
  }
  head.position.set(-0.56, 1.26, running ? 0.03 : 0.13);
  head.rotation.y = running ? -Math.PI / 2 : -0.12;
  g.add(head);

  // the banner of the risen Lamb: a red cross on white
  const cloth = canvasTexture(256, 160, (c) => {
    c.fillStyle = "#fffaf0";
    c.fillRect(0, 0, 256, 160);
    c.fillStyle = "#c4161c";
    c.fillRect(0, 64, 256, 32);
    c.fillRect(74, 0, 32, 160);
  });
  const flagGeo = new THREE.PlaneGeometry(0.7, 0.42, 24, 2).translate(0.35, 0, 0);
  for (let i = 25; i < 50; i++) flagGeo.attributes.position.setX(i, flagGeo.attributes.position.getX(i) * 0.7); // swallowtail
  const flag = mesh(flagGeo, std(0xffffff, { map: cloth, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: cloth, emissiveIntensity: 0.22 }), 0.1, 1.6, -0.2);
  const rest = flagGeo.attributes.position.array.slice();
  const wave = (time) => {
    const p = flagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = rest[i * 3];
      p.setZ(i, Math.sin(x * 9 - time * 3) * 0.09 * x);
      p.setY(i, rest[i * 3 + 1] + Math.sin(x * 6 - time * 2.4) * 0.03 * x);
    }
    p.needsUpdate = true;
    flagGeo.computeVertexNormals();
  };
  wave(0);
  if (running) flag.rotation.y = 1.2; // stream back and to the side, so the cross is seen
  g.add(flag);
  g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.75, 10), gold, 0.1, 1.02, -0.2));
  g.add(mesh(new THREE.BoxGeometry(0.035, 0.2, 0.035), gold, 0.1, 1.95, -0.2));
  g.add(mesh(new THREE.BoxGeometry(0.14, 0.035, 0.035), gold, 0.1, 1.97, -0.2));

  const aura = halo(0xffc766, 4.2);
  aura.position.set(-0.05, 1, -0.5);
  aura.material.opacity = 0;
  g.add(aura);

  const root = new THREE.Group();
  root.add(g);
  if (running) {
    g.rotation.y = -Math.PI / 2;
  } else {
    root.add(mesh(new THREE.CylinderGeometry(0.82, 0.92, 0.96, 40), std(0xa3161c, { roughness: 0.5 }), 0, 0.48, 0));
    for (const y of [0.1, 0.98]) root.add(mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.06, 40), std(0xe0a93a, { roughness: 0.35 }), 0, y, 0));
    g.position.y = 1.01;
  }

  return {
    group: root,
    gallop(phase) {
      legs.forEach((leg, i) => { leg.rotation.z = Math.sin(phase + (i < 2 ? 0 : 2.4) + (i % 2) * 0.5) * 0.75; });
      g.position.y = 0.06 + Math.abs(Math.sin(phase / 2 + 0.4)) * 0.16;
      g.rotation.z = Math.sin(phase + 0.6) * 0.07;
      head.rotation.x = Math.sin(phase) * 0.06;
    },
    wave,
    glow(k) { // 0 = waiting, 1 = all collected
      wool.emissiveIntensity = 0.1 + 0.45 * k;
      skin.emissiveIntensity = 0.08 + 0.3 * k;
      gold.emissiveIntensity = 0.35 + 0.9 * k;
      aura.material.opacity = 0.5 * k;
    },
  };
}

/* ---------- lamb chops: what falls from the sky, and the main dish ---------- */
function paint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.attributes.position, out = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) color(c, p.getX(i), p.getY(i), p.getZ(i)).toArray(out, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

function lambChopGeometry(size) {
  // a thick rounded disc, pulled into the shape of a cutlet
  const profile = [];
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26 - 0.5) * Math.PI, p = (v, e) => Math.sign(v) * Math.abs(v) ** e;
    profile.push(new THREE.Vector2(Math.max(0, 0.4 * p(Math.cos(a), 0.42)), 0.105 * p(Math.sin(a), 0.5)));
  }
  const meat = new THREE.LatheGeometry(profile, 44).rotateX(Math.PI / 2);
  const p = meat.attributes.position;
  const radius = (a) => 1 + 0.1 * Math.cos(a + 0.5) + 0.05 * Math.cos(2 * a - 0.6) + 0.025 * Math.sin(5 * a);
  const flat = []; // distance from the middle before shaping, 0..1
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), k = radius(Math.atan2(y, x));
    flat.push(Math.hypot(x, y) / 0.4);
    p.setXY(i, x * k, y * k * 0.9);
  }
  meat.setAttribute("rim", new THREE.Float32BufferAttribute(flat, 1));
  meat.computeVertexNormals();
  const solid = meat.toNonIndexed(), rim = solid.attributes.rim;
  solid.deleteAttribute("rim");
  const pink = new THREE.Color(0xb8452f), sear = new THREE.Color(0x6e2b12), fat = new THREE.Color(0xf6ddb0), crust = new THREE.Color(0xa8602a), bone = new THREE.Color(0xfff3dc);
  const { smoothstep } = THREE.MathUtils;
  let i = 0;
  const cutlet = paint(solid, (c, x, y, z) => {
    const d = rim.getX(i++);
    const marbling = smoothstep(Math.sin(x * 19 + Math.sin(y * 15) * 1.6) * Math.sin(y * 13 + x * 6), 0.72, 1);
    const grill = smoothstep(Math.sin((x + y) * 27), 0.45, 0.9) * (d < 0.8 ? 0.75 : 0.3);
    c.copy(pink).lerp(fat, marbling * 0.55).lerp(fat, smoothstep(d, 0.74, 0.8)).lerp(sear, grill);
    return c.lerp(crust, smoothstep(0.1 - Math.abs(z), 0, 0.06) * 0.6);
  });
  const ivory = (g) => paint(g, (c) => c.copy(bone));
  const rib = new THREE.CatmullRomCurve3([[-0.26, 0.1], [-0.33, 0.42], [-0.28, 0.75], [-0.13, 1.04]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  return mergeGeometries([
    cutlet,
    ivory(new THREE.TubeGeometry(rib, 16, 0.056, 9).scale(1, 1, 0.8)),
    ivory(new THREE.SphereGeometry(0.068, 16, 12).scale(1, 1, 0.85).translate(-0.13, 1.045, 0)),
  ]).translate(0.06, -0.28, 0).scale(size, size, size);
}
const lambMaterial = (glow = 0) =>
  std(0xffffff, { vertexColors: true, roughness: 0.42, emissive: 0xff8a3a, emissiveIntensity: glow });

/* ---------- banquet table: set for the feast ---------- */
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
  lamb: () => { // a rack of chops, bones up
    const chop = lambChopGeometry(0.4), material = lambMaterial();
    const rack = [-2, -1, 0, 1, 2].map((i) => {
      const c = mesh(chop, material, i * 0.066, 0.25, 0);
      c.rotation.set(0, Math.PI / 2 - 0.35, 0);
      return c;
    });
    return [...rack, ...[-0.16, 0, 0.16].map((x) => sphereFood(0x4f8f2f, 0.035, 0.7, x, 0.17))];
  },
  mandarins: () => [[-0.08, -0.05], [0.08, -0.05], [0, 0.08], [0, -0.01, 0.1]].flatMap(([x, z, up = 0]) => [
    sphereFood(0xf58a12, 0.08, 0.9, x, z).translateY(up),
    sphereFood(0x3f8a2c, 0.018, 1, x, z).translateY(up + 0.135),
  ]),
  dumplings: () => [[-0.1, -0.04], [0.02, -0.08], [0.11, 0.02], [-0.04, 0.07], [0.02, -0.01, 0.06]].map(([x, z, up = 0], i) => {
    const d = sphereFood(0xfbeccb, 0.07, 0.75, x, z);
    d.scale.x = 1.35;
    d.rotation.y = i * 1.3;
    return d.translateY(up);
  }),
};
const MENU = ["loaves", "mandarins", "lamb", "dumplings", "fish", "dumplings", "fish", "mandarins", "loaves"]; // back row of 5, front row of 4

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

  MENU.forEach((name, i) => {
    const d = new THREE.Group();
    d.add(mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.04, 24), white), ...FOOD[name]());
    const backRow = i < 5;
    d.position.set(backRow ? (i - 2) * 0.5 : (i - 6.5) * 0.52, 0.92, backRow ? -0.27 : 0.27);
    g.add(d);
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
  return { group: g, flames };
}

/* ---------- New Year fireworks ---------- */
const FIREWORK_COLORS = [0xffd35c, 0xff4a3a, 0xff9a3c, 0xfff1c9, 0x7fd0ff];

function makeFirework(map) {
  const SPARKS = 90, TRAIL = 6, LIFE = 2.2;
  const offset = new Float32Array(SPARKS * 3), velocity = new Float32Array(SPARKS * 3);
  const position = new Float32Array(SPARKS * TRAIL * 3), color = new Float32Array(SPARKS * TRAIL * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
  const group = new THREE.Group();
  const mat = new THREE.PointsMaterial({
    map, size: 0.42, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const flash = halo(0xffffff, 1);
  group.add(points, flash);
  group.visible = false;
  let age = LIFE;
  return {
    group,
    get idle() { return age >= LIFE; },
    burst(at) {
      age = 0;
      group.position.copy(at);
      group.visible = true;
      const c = new THREE.Color(FIREWORK_COLORS[Math.floor(rand(0, FIREWORK_COLORS.length))]);
      flash.material.color.copy(c);
      const power = rand(4, 6);
      for (let i = 0; i < SPARKS; i++) {
        const y = 1 - (2 * (i + 0.5)) / SPARKS, k = Math.sqrt(1 - y * y), a = i * 2.39996, v = power * rand(0.8, 1.05);
        velocity.set([Math.cos(a) * k * v, y * v, Math.sin(a) * k * v], i * 3);
        for (let j = 0; j < TRAIL; j++) { // white-hot head, coloured tail
          const fade = (1 - j / TRAIL) ** 1.5, hot = j ? 0 : 0.6;
          color.set([c.r, c.g, c.b].map((v1) => (v1 + (1 - v1) * hot) * fade), (i * TRAIL + j) * 3);
        }
      }
      geo.attributes.color.needsUpdate = true;
      offset.fill(0);
    },
    update(dt) {
      if (age >= LIFE) return;
      age += dt;
      const drag = Math.exp(-1.9 * dt);
      for (let i = 0; i < SPARKS * 3; i++) {
        velocity[i] *= drag;
        if (i % 3 === 1) velocity[i] -= 1.3 * dt;
        offset[i] += velocity[i] * dt;
      }
      for (let i = 0; i < SPARKS; i++) {
        for (let j = 0; j < TRAIL; j++) {
          for (let n = 0; n < 3; n++) position[(i * TRAIL + j) * 3 + n] = offset[i * 3 + n] - velocity[i * 3 + n] * j * 0.035;
        }
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = 1 - THREE.MathUtils.smoothstep(age, LIFE * 0.45, LIFE);
      flash.scale.setScalar(2 + age * 9);
      flash.material.opacity = Math.max(0, 0.75 - age * 1.6);
      group.visible = age < LIFE;
    },
  };
}

/* ---------- Garrosh + Butcher: run down the road, then stand at the table ---------- */

const DOWN_THE_ROAD = Math.PI; // facing the way they run, as in 2026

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

function makeCharacter(gltf, spec, { reflections, anisotropy }) {
  const model = gltf.scene;
  const holder = new THREE.Group(); // origin = the spot between the feet
  holder.add(model);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false; // bounds are measured in one pose only
    o.material.envMap = reflections;
    o.material.envMapIntensity = 0.85;
    for (const map of [o.material.map, o.material.normalMap]) if (map) map.anisotropy = anisotropy;
  });

  const mixer = new THREE.AnimationMixer(model);
  const bone = (name) => model.getObjectByName(name);
  const clip = (name) => gltf.animations.find((c) => c.name === name);
  const l = new THREE.Vector3(), r = new THREE.Vector3();
  const samples = (action, visit) => { // step through one cycle, feet measured at each step
    action.reset().play();
    const { duration } = action.getClip();
    for (let i = 0; i < 40; i++) {
      mixer.setTime((i / 40) * duration);
      model.updateMatrixWorld(true);
      visit((i / 40) * duration, bone("LeftFoot").getWorldPosition(l), bone("RightFoot").getWorldPosition(r));
    }
  };

  // The clips have no idle, so stand still at the moment of the walk
  // where the feet pass each other, and remember that pose.
  const walk = mixer.clipAction(clip("Walking")), run = mixer.clipAction(clip("Running"));
  let restTime = 0, closest = Infinity;
  samples(walk, (t, left, right) => {
    const gap = left.distanceTo(right);
    if (gap < closest) { closest = gap; restTime = t; }
  });
  mixer.setTime(restTime);
  const pose = [];
  model.traverse((o) => o.isBone && pose.push([o, o.position.clone(), o.quaternion.clone()]));

  const box = renderedBox(model);
  const scale = spec.height / (box.max.y - box.min.y);
  const center = box.getCenter(new THREE.Vector3());
  model.scale.multiplyScalar(scale);
  model.position.sub(center.setY(box.min.y)).multiplyScalar(scale);

  // How fast the planted foot slides back is how fast the ground must pass.
  walk.stop();
  let previous = null;
  const slides = [];
  samples(run, (t, left, right) => {
    const foot = left.y < right.y ? "left" : "right", z = (foot === "left" ? left : right).z;
    if (previous?.foot === foot) slides.push(previous.z - z);
    previous = { foot, z };
  });
  slides.sort((a, b) => a - b);
  const runSpeed = Math.max(1, slides[Math.floor(slides.length * 0.6)] * 40 / clip("Running").duration);

  const breath = [["Spine01", 0.025], ["Head", -0.03], ["LeftArm", 0.03], ["RightArm", 0.03]]
    .filter(([name]) => bone(name))
    .map(([name, amount]) => [bone(name), bone(name).quaternion.clone(), amount]);
  const delta = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  let standing = false, time = Math.sign(spec.feast.x);

  function stand({ x, z }, facing) {
    standing = true;
    mixer.stopAllAction();
    for (const [b, position, quaternion] of pose) {
      b.position.copy(position);
      b.quaternion.copy(quaternion);
    }
    for (const part of breath) part[1].copy(part[0].quaternion);
    holder.position.set(x, 0, z);
    holder.rotation.y = facing;
  }

  return {
    holder,
    runSpeed,
    stand,
    run({ x, z }, phase) {
      standing = false;
      run.reset().play();
      run.time = phase * clip("Running").duration;
      holder.position.set(x, 0, z);
      holder.rotation.y = DOWN_THE_ROAD;
    },
    update(dt, celebrating) {
      time += dt;
      if (!standing) return void mixer.update(dt);
      for (const [b, rest, amount] of breath) {
        b.quaternion.copy(rest).multiply(delta.setFromAxisAngle(X, Math.sin(time * 1.9) * amount));
      }
      holder.position.y = celebrating ? Math.abs(Math.sin(time * 4.5)) * 0.28 : holder.position.y * Math.exp(-10 * dt);
    },
  };
}

/* ---------- the world: first the run, then the feast under the moon ---------- */
// What the camera must fit in, how high it stands (which is also where the
// horizon falls), and the moon: low = start, high = fully risen.
const SHOTS = {
  run: { halfWidth: 2.9, height: 4.9, midY: 2.15, cameraY: 2.9, moon: { low: 1.9, high: 3.7, radius: 0.95 } },
  feast: { halfWidth: 3.45, height: 7, midY: 3.05, cameraY: 1.75, moon: { low: -1.5, high: 4.05, radius: 2.4 } },
};
const LEAD_Z = -2.2; // the Lamb runs ahead of the other two
const FLASH_SECONDS = 0.5; // the light covers the screen, then the feast is revealed
const MOON_SECONDS = 4; // time to enjoy the view before the words arrive

export function createWorld({ canvas, config, freeRegion, onProgress, onModelsSettled, onFinale, onArrived }) {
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
  const moonlight = new THREE.DirectionalLight(0xa8c4ff, 1); // from behind: an edge of light
  moonlight.position.set(-2, 6, -8);
  scene.add(moonlight);
  const warmLight = new THREE.PointLight(0xffa65c, 9, 14); // lanterns and candles
  scene.add(warmLight);

  const backdrop = makeBackdrop(), moon = makeMoon();
  scene.add(backdrop.group, moon.group);

  const roadside = makeRoadside(config.goal), leader = makeLamb({ running: true });
  leader.group.position.set(0, 0, LEAD_Z);
  const runSet = new THREE.Group();
  runSet.add(roadside.group, leader.group);

  const gate = makeGate(config.goal), lamb = makeLamb(), table = makeTable();
  lamb.group.position.set(0, 0, -0.75);
  const feastSet = new THREE.Group();
  feastSet.add(makeForest(), gate.group, lamb.group, table.group);
  scene.add(runSet, feastSet);

  const fireworks = Array.from({ length: 6 }, () => makeFirework(softGlow()));
  fireworks.forEach((f) => scene.add(f.group));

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

  let mode = "run"; // or "feast"
  let collected = 0, finale = null; // finale: seconds since the last chop landed

  /* ----- camera: fit the action into the space the text leaves free ----- */
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const view = { dist: 0, x: 0, y: 0, cameraY: 0 }, target = { ...view };

  function applyView() {
    camera.position.set(0, view.cameraY, view.dist); // level, so posts and pillars stay upright
    camera.setViewOffset(innerWidth, innerHeight, view.x, view.y, innerWidth, innerHeight);
    camera.updateMatrixWorld();
    scene.fog.near = view.dist + 5;
    scene.fog.far = view.dist + 34;
  }

  function layout({ snap = false } = {}) {
    const r = freeRegion(), shot = SHOTS[mode];
    const pxPerUnit = Math.max(20, Math.min((r.right - r.left) / (shot.halfWidth * 2), (r.bottom - r.top) / shot.height));
    target.dist = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * pxPerUnit);
    target.x = innerWidth / 2 - (r.left + r.right) / 2;
    target.y = innerHeight / 2 - (r.top + r.bottom) / 2 - (shot.midY - shot.cameraY) * pxPerUnit;
    target.cameraY = shot.cameraY;
    if (snap || calm) Object.assign(view, target);
    applyView();
  }

  function resize() {
    camera.aspect = innerWidth / innerHeight;
    renderer.setSize(innerWidth, innerHeight, false);
    layout({ snap: true });
  }

  /* ----- characters ----- */
  const characters = [];
  let runSpeed = 5;

  function setMode(next) {
    mode = next;
    runSet.visible = mode === "run";
    feastSet.visible = mode === "feast";
    if (mode === "run") warmLight.position.set(0, 2.4, LEAD_Z + 1.2); // shines from the Lamb
    else warmLight.position.set(0, 2.6, 1.3);
    for (const c of characters) place(c);
    layout({ snap: true });
  }
  function place(c) {
    if (mode === "feast") c.stand(c.spec.feast, 0); // arrived: turned to greet the viewer
    else if (calm) c.stand(c.spec.run, DOWN_THE_ROAD);
    else c.run(c.spec.run, c.spec.run.phase);
  }
  setMode("run");
  resize();
  addEventListener("resize", resize);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const reflections = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  pmrem.dispose();
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  backdrop.roadMap.anisotropy = anisotropy;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const progress = config.models.map(() => 0);
  Promise.allSettled(config.models.map(async (spec, i) => {
    const gltf = await loader.loadAsync(config.assetBase + spec.file, (e) => {
      if (!e.lengthComputable) return;
      progress[i] = Math.min(1, e.loaded / e.total);
      onProgress(progress.reduce((a, b) => a + b, 0) / progress.length);
    });
    const c = { spec, ...makeCharacter(gltf, spec, { reflections, anisotropy }) };
    characters.push(c);
    runSpeed = characters.reduce((sum, one) => sum + one.runSpeed, 0) / characters.length;
    place(c);
    scene.add(c.holder);
  })).then((results) => {
    results.forEach((r) => r.reason && console.error(r.reason));
    onModelsSettled(config.models.filter((_, i) => results[i].status === "rejected").map((m) => m.name));
  });

  /* ----- falling lamb ----- */
  const chopGeo = lambChopGeometry(0.58);
  const chopMat = lambMaterial(0.14); // a little glow, so it reads against the night
  let falling = [], flying = [];
  let spawnTimer = 0, pulse = 0;

  const ray = new THREE.Vector3();
  function worldAt(px, py, z) { // screen point -> world point on the plane at depth z
    ray.set((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position);
    return ray.multiplyScalar((z - camera.position.z) / ray.z).add(camera.position);
  }
  function screenOf(obj) {
    ray.copy(obj.position).project(camera);
    return { x: ((ray.x + 1) / 2) * innerWidth, y: ((1 - ray.y) / 2) * innerHeight };
  }

  function spawnChop() {
    const s = new THREE.Mesh(chopGeo, chopMat);
    const r = freeRegion();
    const reach = Math.min((r.right - r.left) / 2 - 28, innerHeight * 0.6);
    const px = (r.left + r.right) / 2 + rand(-reach, reach);
    s.position.copy(worldAt(px, -40, rand(2, 2.8)));
    s.userData.vy = rand(0.8, 1.25);
    s.userData.phase = rand(0, 6);
    scene.add(s);
    falling.push(s);
  }

  const light = new THREE.Vector3(0, 1.3, LEAD_Z); // where collected lamb flies: into the Lamb's light
  function updateChops(dt) {
    spawnTimer -= dt;
    if (mode === "run" && finale === null && spawnTimer <= 0 && falling.length < 9) {
      spawnChop();
      spawnTimer = 0.6;
    }
    falling = falling.filter((s) => {
      s.position.y -= s.userData.vy * dt;
      s.userData.phase += dt * 2.2;
      s.rotation.set(0.15, Math.sin(s.userData.phase) * 0.75, Math.sin(s.userData.phase * 0.6) * 0.5 - 0.3); // sway, never edge-on
      s.scale.setScalar(Math.min(1, Math.max(0.01, s.position.y / 0.6))); // melt into the snow
      if (s.position.y > 0.05) return true;
      scene.remove(s);
      return false;
    });
    flying = flying.filter((f) => {
      f.t = Math.min(1, f.t + dt / 0.55);
      const k = easeOut(f.t);
      f.chop.position.lerpVectors(f.from, light, k);
      f.chop.position.y += Math.sin(k * Math.PI) * 0.6;
      f.chop.rotation.y += dt * 14;
      f.chop.scale.setScalar(1 - 0.85 * k);
      if (f.t < 1) return true;
      scene.remove(f.chop);
      land();
      return false;
    });
  }

  function clearChops() {
    [...falling, ...flying.map((f) => f.chop)].forEach((s) => scene.remove(s));
    falling = [];
    flying = [];
  }

  function land() {
    collected++;
    pulse = 1;
    roadside.light(collected);
    if (collected < config.goal) return;
    finale = 0;
    onFinale();
  }

  function updateFinale(dt) {
    if (finale === null) return;
    const before = finale;
    finale += dt;
    const passed = (t) => before < t && finale >= t;
    if (passed(FLASH_SECONDS)) {
      clearChops();
      moonY = SHOTS.feast.moon.low;
      setMode("feast");
    }
    if (passed(FLASH_SECONDS + MOON_SECONDS)) onArrived();
  }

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
  let time = 0, distance = 0, glow = 0, moonY = SHOTS.run.moon.low, nextFirework = 0;

  function launchFireworks(dt) {
    fireworks.forEach((f) => f.update(dt));
    if (mode !== "feast" || finale < 2 || (nextFirework -= dt) > 0) return;
    nextFirework = rand(0.35, 0.8);
    const r = freeRegion();
    fireworks.find((f) => f.idle)?.burst(worldAt(rand(r.left + 30, r.right - 30), rand(20, innerHeight * 0.34), -9));
  }

  renderer.setAnimationLoop(() => {
    const elapsed = clock.getDelta();
    adaptResolution(elapsed);
    const dt = Math.min(elapsed, 0.05);
    time += dt;
    const ease = 1 - Math.exp(-4 * dt);

    updateFinale(dt);
    for (const k in view) view[k] += (target[k] - view[k]) * ease;
    applyView();
    characters.forEach((c) => c.update(dt, mode === "feast" && !calm));
    updateChops(dt);

    const share = collected / config.goal;
    glow += (share - glow) * ease;
    pulse *= Math.exp(-5 * dt);

    // the moon climbs with every chop; at the feast it rises in full
    const { low, high, radius } = SHOTS[mode].moon;
    const moonGoal = mode === "run" ? low + share * (high - low) : high;
    moonY = calm ? moonGoal : moonY + (moonGoal - moonY) * (1 - Math.exp(-(mode === "run" ? 1.5 : 0.95) * dt));
    moon.place(camera, moonY, radius);
    moonlight.intensity = mode === "run" ? 0.9 + glow * 0.7 : 1.9;
    warmLight.intensity = mode === "run" ? 5 + glow * 14 : 20;

    if (mode === "run") {
      if (!calm) distance += dt * runSpeed;
      roadside.scroll(distance);
      backdrop.scroll(distance);
      leader.glow(Math.min(1.3, glow + pulse * 0.5));
      leader.group.scale.setScalar(1.3 + pulse * 0.12);
    } else {
      lamb.glow(0.25); // the moon is already behind it: stay clear, not blown out
    }

    if (!calm) {
      const drift = mode === "run" ? runSpeed * 0.35 : 0; // snow streams past while they run
      for (let i = 0; i < SNOW_COUNT; i++) {
        const y = snowPos[i * 3 + 1] - dt * (0.5 + (i % 5) * 0.09);
        snowPos[i * 3 + 1] = y < 0 ? 12 : y;
        snowPos[i * 3] += Math.sin(time * 0.8 + i) * dt * 0.12;
        const z = snowPos[i * 3 + 2] + drift * dt;
        snowPos[i * 3 + 2] = z > 5 ? z - 17 : z;
      }
      snowGeo.attributes.position.needsUpdate = true;
      table.flames.forEach((f, i) => f.scale.set(1, 1.7 + Math.sin(time * 11 + i * 2) * 0.2, 1));
      (mode === "run" ? leader : lamb).wave(time * (mode === "run" ? 2.2 : 1));
      if (mode === "run") leader.gallop(time * 11);
      gate.lanterns.forEach((l, i) => { l.rotation.z = Math.sin(time * 1.3 + i * 0.7) * 0.07; });
      launchFireworks(dt);
    }

    renderer.render(scene, camera);
  });

  return {
    layout,
    chopNear(x, y) {
      let best = null, bestDist = Math.max(TAP_RADIUS, Math.min(innerWidth, innerHeight) * 0.16);
      for (const s of falling) {
        const p = screenOf(s);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestDist) { bestDist = d; best = s; }
      }
      return best;
    },
    lowestChop() {
      const visible = falling.filter((s) => screenOf(s).y > 0);
      return visible.reduce((low, s) => (!low || s.position.y < low.position.y ? s : low), null);
    },
    collect(chop) {
      falling = falling.filter((s) => s !== chop);
      flying.push({ chop, from: chop.position.clone(), t: 0 });
    },
    reset() {
      clearChops();
      collected = 0;
      finale = null;
      glow = 0;
      moonY = SHOTS.run.moon.low;
      roadside.light(0);
      setMode("run");
    },
  };
}
