import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const HORIZON = 0x1c2b4d;
const SNOW_COUNT = 700;
const TAP_RADIUS = 90; // px, at least: collect the nearest piece to the finger, not only a pixel-perfect hit
const MAX_PIXEL_RATIO = 2.5; // sharp on phone screens; lowered while running if the device struggles

const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
const rand = (min, max) => min + Math.random() * (max - min);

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
    new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, depthWrite: false })
  ));

  const STARS = 900, at = new Float32Array(STARS * 3), shade = new Float32Array(STARS * 3);
  for (let i = 0; i < STARS; i++) {
    const turn = rand(-1.5, 1.5), lift = Math.random() ** 1.4 * 1.1 + 0.03, b = Math.random() ** 3 * 0.95 + 0.12;
    at.set([Math.sin(turn) * Math.cos(lift) * 84, Math.sin(lift) * 84, -Math.cos(turn) * Math.cos(lift) * 84], i * 3);
    shade.set(Math.random() < 0.25 ? [b, b * 0.86, b * 0.68] : [b * 0.82, b * 0.9, b], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(at, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  g.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
    map: softDot(), size: 0.62, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  })));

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
function makeMoon(src) {
  const g = new THREE.Group();
  let loaded = false;
  // NASA's map of the real near side; until it arrives, a plain warm disc
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1, 96),
    new THREE.MeshBasicMaterial({ color: 0xf2d9a2, transparent: true, fog: false })
  );
  new THREE.TextureLoader().load(src, (map) => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    disc.material.map = map;
    loaded = true;
    disc.material.needsUpdate = true;
  });
  const glow = halo(0xffe2a8, 5.2);
  glow.material.fog = false;
  glow.material.opacity = 0.42;
  glow.position.z = -0.1;
  g.add(glow, disc);
  return {
    group: g,
    place(camera, y, radius, brightness) {
      if (loaded) disc.material.color.setScalar(brightness);
      glow.material.opacity = 0.42 * brightness ** 3;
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
    const size = rand(0.8, 1.7) * (Math.abs(x) < 4.2 ? 0.3 : Math.abs(x) < 7 ? 0.72 : 1); // low in the middle: nothing stands behind the cross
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

/* ---------- New Year gate ---------- */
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

function makeGate() {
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

  // a string of lanterns under the beam, clear of the cross
  const body = new THREE.SphereGeometry(0.15, 28, 20).scale(1, 0.88, 1);
  const trim = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.07, 0.035, 16).translate(0, 0.135, 0),
    new THREE.CylinderGeometry(0.07, 0.07, 0.035, 16).translate(0, -0.135, 0),
    new THREE.CylinderGeometry(0.012, 0.028, 0.13, 8).translate(0, -0.215, 0),
  ]);
  const COUNT = 9;
  const at = (x) => new THREE.Vector3(x, beamY - 0.5 + (x / w) ** 2 * 0.16, 0.1);
  const cord = new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((k) => at(k * w).add(new THREE.Vector3(0, 0.17, 0))));
  g.add(mesh(new THREE.TubeGeometry(cord, 30, 0.008, 5), gold));
  const lanterns = Array.from({ length: COUNT }, (_, i) => {
    const l = mesh(body, std(LANTERN_OFF, { roughness: 0.5 }));
    l.position.copy(at(((i + 0.5) / COUNT - 0.5) * (w * 2 - 0.16)));
    l.castShadow = false;
    const trimming = mesh(trim, gold);
    trimming.castShadow = false;
    l.userData.halo = halo(0xff7a2a, 0.85);
    l.add(trimming, l.userData.halo);
    setLantern(l, true);
    g.add(l);
    return l;
  });
  g.position.set(0, 0, -1.7);
  return { group: g, lanterns };
}

function setLantern(l, lit) {
  l.material.color.set(lit ? LANTERN_ON : LANTERN_OFF);
  l.material.emissive.set(lit ? 0xff2000 : 0x000000);
  l.material.emissiveIntensity = 0.6;
  l.userData.halo.visible = lit;
}

/* ---------- the Lamb, laid down on the altar before the cross ---------- */
const ALTAR_Y = 1.15;

function makeAltar() {
  const g = new THREE.Group();
  const stone = std(0xb9b2a8, { roughness: 0.8 });
  const linen = std(0xfffaf0, { roughness: 0.95 });
  const crimson = std(0x9c1220, { roughness: 0.9 });
  const gold = std(0xe0a93a, { emissive: 0xd98a12, emissiveIntensity: 0.4, roughness: 0.3 });
  const wood = std(0xffffff, { map: woodGrain(), color: 0xa98a70, roughness: 0.85 });

  const box = (w, h, d, material, x, y, z) => g.add(mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z));
  box(2.7, ALTAR_Y - 0.1, 0.85, stone, 0, (ALTAR_Y - 0.1) / 2, 0);
  box(3, 0.1, 1.05, stone, 0, ALTAR_Y - 0.06, 0);
  box(3.1, 0.12, 1.5, stone, 0, 0.06, 0.1); // step
  // white linen over the altar, a crimson cloth beneath the Lamb
  box(2.74, 0.02, 1.09, linen, 0, ALTAR_Y, 0);
  box(2.74, 0.4, 0.02, linen, 0, ALTAR_Y - 0.19, 0.545);
  box(1.3, 0.022, 1.11, crimson, 0, ALTAR_Y + 0.004, 0);
  box(1.3, 0.72, 0.022, crimson, 0, ALTAR_Y - 0.35, 0.552);
  box(1.3, 0.03, 0.026, gold, 0, ALTAR_Y - 0.68, 0.554);

  // the cross
  box(0.17, 3.2, 0.15, wood, 0, 1.6, -0.66);
  box(1.5, 0.17, 0.15, wood, 0, 2.62, -0.66);

  const lamb = makeLamb(gold);
  lamb.position.set(-0.12, ALTAR_Y + 0.01, 0.04);
  lamb.scale.setScalar(1.28);
  g.add(lamb);
  const light = halo(0xffdca0, 4.4);
  light.material.opacity = 0.1;
  light.position.set(0, ALTAR_Y + 0.5, -0.45);
  g.add(light);

  // a shaft of light that comes down on the Lamb
  const beam = canvasTexture(128, 256, (c) => {
    const px = c.createImageData(128, 256);
    for (let y = 0; y < 256; y++) {
      const half = 0.16 + 0.3 * (y / 255); // widens on the way down
      const along = Math.min(1, y / 90) * (1 - Math.max(0, (y - 215) / 40));
      for (let x = 0; x < 128; x++) {
        const across = Math.max(0, 1 - Math.abs(x / 127 - 0.5) / half);
        px.data.set([255, 255, 255, 255 * along * across ** 1.6], (y * 128 + x) * 4);
      }
    }
    c.putImageData(px, 0, 0);
  });
  const shaft = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 5.4), new THREE.MeshBasicMaterial({
    map: beam, color: 0xffe3a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  shaft.position.set(0, ALTAR_Y + 2.45, -0.78); // behind the cross, so cross and Lamb stay clear
  g.add(shaft);

  // the bread and the cup
  g.add(mesh(new THREE.SphereGeometry(0.15, 24, 16).scale(1, 0.55, 0.9), std(0xc98a3f), 0.9, ALTAR_Y + 0.08, 0.4));
  const cup = new THREE.LatheGeometry([[0, 0], [0.075, 0], [0.07, 0.015], [0.02, 0.04], [0.018, 0.13], [0.06, 0.17], [0.085, 0.23], [0.088, 0.3], [0.076, 0.3], [0.07, 0.25]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  const gilt = std(0xe0a93a, { roughness: 0.3, side: THREE.DoubleSide });
  const chalice = mesh(cup, gilt, 1.2, ALTAR_Y + 0.01, 0.3);
  chalice.scale.setScalar(1.25);
  chalice.add(mesh(new THREE.CircleGeometry(0.076, 24).rotateX(-Math.PI / 2), std(0x6d0a1c, { roughness: 0.2 }), 0, 0.28, 0));
  g.add(chalice);

  const flames = [-1.3, 1.3].map((x) => {
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.42, 12), std(0xfef3c7), x, ALTAR_Y + 0.21, -0.2));
    const flame = mesh(new THREE.SphereGeometry(0.05, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffc35a }), x, ALTAR_Y + 0.5, -0.2);
    flame.castShadow = false;
    const glow = halo(0xff9a3c, 0.9);
    glow.position.copy(flame.position);
    g.add(flame, glow);
    return flame;
  });
  g.position.set(0, 0, -0.75);
  return { group: g, flames, shaft };
}

function makeLamb(gold) {
  const g = new THREE.Group();
  const wool = std(0xfff3dc, { emissive: 0xffc98a, emissiveIntensity: 0.16, roughness: 0.9 });
  const skin = std(0xf0d6ba, { emissive: 0xffb060, emissiveIntensity: 0.1, roughness: 0.7 });
  const dark = std(0x3a241b, { roughness: 0.5 });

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

  g.add(mesh(fleece(140, 0.52, 0.26, 0.31, 0.082), wool, 0.12, 0.28, -0.02)); // lying on its side
  g.add(mesh(fleece(40, 0.24, 0.17, 0.19, 0.066), wool, -0.38, 0.22, 0.05)); // neck, sunk down
  g.add(mesh(new THREE.SphereGeometry(0.09, 14, 10), wool, 0.7, 0.2, 0));

  // legs stretched out together, at rest
  for (const [x, y, z, turn] of [[-0.16, 0.07, 0.3, 0.5], [-0.1, 0.16, 0.28, 0.32], [0.34, 0.07, 0.3, -0.3], [0.42, 0.16, 0.27, -0.14]]) {
    const leg = new THREE.Group();
    leg.position.set(x, y, z);
    leg.rotation.set(0, turn - Math.PI / 2 - 0.5, 0);
    leg.add(mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 12).rotateZ(Math.PI / 2), skin, 0.14, 0, 0));
    leg.add(mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.08, 14).rotateZ(Math.PI / 2), dark, 0.36, 0, 0));
    g.add(leg);
  }

  // the head laid on the cloth, eyes closed
  const head = new THREE.Group();
  head.add(mesh(new THREE.SphereGeometry(0.17, 24, 18).scale(0.92, 1.1, 1), skin));
  head.add(mesh(new THREE.SphereGeometry(0.115, 20, 14).scale(0.95, 0.85, 1.15), skin, 0, -0.07, 0.13));
  head.add(mesh(fleece(46, 0.17, 0.16, 0.16, 0.06, (x, y, z) => y > 0.1 && z < 0.72), wool, 0, 0.075, -0.03));
  for (const side of [-1, 1]) {
    const ear = mesh(new THREE.SphereGeometry(0.1, 14, 10).scale(1.25, 0.42, 0.6), skin, side * 0.235, -0.01, -0.02);
    ear.rotation.z = side * -0.6;
    head.add(ear);
    const lid = mesh(new THREE.TorusGeometry(0.036, 0.0085, 8, 16, Math.PI), dark, side * 0.082, 0.035, 0.158);
    lid.rotation.set(0.1, side * 0.45, Math.PI);
    head.add(lid);
    head.add(mesh(new THREE.SphereGeometry(0.011, 8, 6), dark, side * 0.028, -0.055, 0.258));
  }
  head.position.set(-0.66, 0.2, 0.16);
  head.rotation.set(0.12, -0.15, 0.5);
  g.add(head);

  const ring = new THREE.Group(); // the halo
  ring.add(mesh(new THREE.TorusGeometry(0.34, 0.018, 12, 56), gold));
  for (const [w, h, x, y] of [[0.045, 0.32, 0, 0.18], [0.32, 0.045, 0.18, 0], [0.32, 0.045, -0.18, 0]]) ring.add(mesh(new THREE.BoxGeometry(w, h, 0.018), gold, x, y, 0));
  ring.position.set(-0.64, 0.34, -0.06);
  g.add(ring);
  return g;
}

/* ---------- lamb chops: what falls from the sky ---------- */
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

/* ---------- small bright particles: snow from their feet, sparks from a catch ---------- */
function makeSpray(count, size) {
  const position = new Float32Array(count * 3).fill(-99), color = new Float32Array(count * 3);
  const bits = Array.from({ length: count }, () => ({ v: new THREE.Vector3(), c: new THREE.Color(), age: 1, life: 1, fall: 0 }));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    map: softDot(), size, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  points.frustumCulled = false;
  let next = 0;
  return {
    points,
    emit(at, { vx = 0, vy = 0, vz = 0, color: c, life, fall }) {
      const b = bits[next];
      position.set([at.x, at.y, at.z], next * 3);
      b.v.set(vx, vy, vz);
      b.c.set(c);
      Object.assign(b, { age: 0, life, fall });
      next = (next + 1) % count;
    },
    update(dt) {
      bits.forEach((b, i) => {
        if (b.age >= b.life) return;
        b.age += dt;
        b.v.y -= b.fall * dt;
        position[i * 3] += b.v.x * dt;
        position[i * 3 + 1] = Math.max(0.03, position[i * 3 + 1] + b.v.y * dt);
        position[i * 3 + 2] += b.v.z * dt;
        const fade = Math.max(0, 1 - b.age / b.life);
        color.set([b.c.r * fade, b.c.g * fade, b.c.b * fade], i * 3);
      });
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    },
  };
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
    map, size: 0.42, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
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
      mat.opacity = Math.min(1, age / 0.22) ** 2 * (1 - THREE.MathUtils.smoothstep(age, LIFE * 0.45, LIFE)); // not while all sparks sit on one point
      flash.scale.setScalar(2 + age * 9);
      flash.material.opacity = Math.max(0, 0.75 - age * 1.6);
      group.visible = age < LIFE;
    },
  };
}

/* ---------- Garrosh + Butcher: run down the road, then stand before the altar ---------- */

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
  let planted = ""; // which foot carries the weight; a change is a footfall
  function watchFeet(onStep) {
    const left = bone("LeftToeBase").getWorldPosition(l), right = bone("RightToeBase").getWorldPosition(r);
    const now = left.y < right.y ? "left" : "right";
    if (planted && now !== planted) onStep(now === "left" ? left : right);
    planted = now;
  }

  // While running, the arm nearer the partner can be raised on top of the clip:
  // 0 = the clip's own swing, about 1.5 = straight out sideways, more = up high.
  const inner = spec.run.x < 0 ? { name: "Right", sign: 1 } : { name: "Left", sign: -1 };
  const arm = bone(`${inner.name}Arm`), forearm = bone(`${inner.name}ForeArm`), hand = bone(`${inner.name}Hand`);
  const clipArm = new THREE.Quaternion(), clipForearm = new THREE.Quaternion(), parentTurn = new THREE.Quaternion(), axis = new THREE.Vector3();
  const hanging = (b) => pose.find(([one]) => one === b)[2];
  let reach = 0, reachGoal = 0, raised = false;
  function dropArm() { // hand the bones back to the clip exactly as it left them
    if (!raised) return;
    arm.quaternion.copy(clipArm);
    forearm.quaternion.copy(clipForearm);
    raised = false;
  }
  function raiseArm(dt) {
    reach += (reachGoal - reach) * (1 - Math.exp(-15 * dt));
    if (reach < 0.02) return;
    clipArm.copy(arm.quaternion);
    clipForearm.copy(forearm.quaternion);
    raised = true;
    holder.updateMatrixWorld(true);
    axis.set(0, 0, inner.sign).applyQuaternion(arm.parent.getWorldQuaternion(parentTurn).invert());
    const steady = Math.min(1, reach); // ease out of the running swing, arm hanging and elbow straight, then lift
    arm.quaternion.slerp(hanging(arm), steady).premultiply(delta.setFromAxisAngle(axis, reach));
    forearm.quaternion.slerp(hanging(forearm), steady);
  }

  function stand({ x, z }, facing, bow = 0) {
    standing = true;
    dropArm();
    reach = reachGoal = 0;
    mixer.stopAllAction();
    for (const [b, position, quaternion] of pose) {
      b.position.copy(position);
      b.quaternion.copy(quaternion);
    }
    for (const [name, share] of [["Spine", 0.35], ["Spine01", 0.3], ["neck", 0.5], ["Head", 0.6]]) {
      bone(name)?.quaternion.multiply(delta.setFromAxisAngle(X, bow * share));
    }
    for (const part of breath) part[1].copy(part[0].quaternion);
    holder.position.set(x, 0, z);
    holder.rotation.y = facing;
  }

  return {
    holder,
    runSpeed,
    stand,
    reachFor(angle) { reachGoal = angle; },
    pace(speed) { mixer.timeScale = speed; },
    handAt: (out) => hand.getWorldPosition(out),
    run({ x, z }, phase) {
      standing = false;
      run.reset().play();
      run.time = phase * clip("Running").duration;
      holder.position.set(x, 0, z);
      holder.rotation.y = DOWN_THE_ROAD;
    },
    update(dt, onStep) {
      time += dt;
      if (!standing) {
        dropArm();
        mixer.update(dt);
        raiseArm(dt);
        watchFeet(onStep);
        return;
      }
      for (const [b, rest, amount] of breath) {
        b.quaternion.copy(rest).multiply(delta.setFromAxisAngle(X, Math.sin(time * 1.9) * amount));
      }
    },
  };
}

/* ---------- the world: first the run, then the Lamb under the moon ---------- */
// What the camera must fit in, how high it stands (which is also where the
// horizon falls), and the moon: low = start, high = fully risen.
const SHOTS = {
  run: { halfWidth: 2.9, height: 4.9, midY: 2.15, cameraY: 2.9, moon: { low: 1.9, high: 3.7, radius: 0.95, brightness: 1.15 } },
  feast: { halfWidth: 3.75, height: 7, midY: 3.05, cameraY: 2.05, moon: { low: -1.5, high: 4.05, radius: 2.4, brightness: 0.72 } },
};
const SWEEP_SECONDS = 3.2;
const FLASH_SECONDS = 0.5; // the light covers the screen, then the feast is revealed
const MOON_SECONDS = 6; // a quiet moment before the words and the fireworks

export function createWorld({ canvas, config, freeRegion, onProgress, onModelsSettled, onCatch, onFirework, onFinale, onArrived }) {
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

  const backdrop = makeBackdrop(), moon = makeMoon(`${config.assetBase}moon.webp`);
  scene.add(backdrop.group, moon.group);

  const roadside = makeRoadside(config.goal);
  const runSet = roadside.group;

  const gate = makeGate(), altar = makeAltar();
  const feastSet = new THREE.Group();
  feastSet.add(makeForest(), gate.group, altar.group);
  scene.add(runSet, feastSet);

  const snowSpray = makeSpray(260, 0.3), sparks = makeSpray(90, 0.16);
  scene.add(snowSpray.points, sparks.points);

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
  let sweep = 0; // 0 = title screen, then the camera sweeps up over SWEEP_SECONDS
  let started = false; // false while the title screen shows
  let collected = 0, finale = null; // finale: seconds since the last chop landed

  /* ----- camera: fit the action into the space the text leaves free ----- */
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  const view = { dist: 0, x: 0, y: 0, cameraY: 0 }, target = { ...view };

  // The glow: bright things (moon, lanterns, flames, fireworks) bleed light, as they do to the eye.
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.75, 0.86));
  composer.addPass(new OutputPass());
  let bloom = true;

  function applyView() {
    camera.position.set(0, view.cameraY, view.dist); // level, so posts and pillars stay upright
    camera.setViewOffset(innerWidth, innerHeight, view.x, view.y, innerWidth, innerHeight);
    camera.updateMatrixWorld();
    scene.fog.near = view.dist + 5;
    scene.fog.far = view.dist + 34;
  }

  // The title screen: low behind their heels, the moon ahead.
  const titleView = () => ({ dist: 8.6, x: 0, y: innerHeight * -0.2, cameraY: 0.62 });
  function moveCamera(dt) {
    if (mode === "run" && sweep < 1) {
      const from = titleView(), k = THREE.MathUtils.smootherstep(sweep, 0, 1);
      for (const key in view) view[key] = THREE.MathUtils.lerp(from[key], target[key], k);
    } else {
      // at the altar the camera draws near slowly; elsewhere it just keeps up with the layout
      const rate = mode === "feast" ? 0.55 : 4;
      for (const key in view) view[key] += (target[key] - view[key]) * (1 - Math.exp(-rate * dt));
    }
    applyView();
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
    composer.setPixelRatio(pixelRatio);
    composer.setSize(innerWidth, innerHeight);
    layout({ snap: true });
  }

  /* ----- characters ----- */
  const characters = [];
  let runSpeed = 5;

  function setMode(next) {
    mode = next;
    runSet.visible = mode === "run";
    feastSet.visible = mode === "feast";
    if (mode === "run") warmLight.position.set(0, 3, -1); // the lanterns over the road
    else warmLight.position.set(0, 2.6, 1.3);
    for (const c of characters) place(c);
    layout({ snap: true });
  }
  function place(c) {
    if (mode === "feast") c.stand(c.spec.feast, DOWN_THE_ROAD + Math.sign(c.spec.feast.x) * 0.38, 0.2); // heads bowed toward the Lamb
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
  let spawnTimer = 0;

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

  function updateChops(dt) {
    spawnTimer -= dt;
    if (mode === "run" && finale === null && sweep > 0.55 && spawnTimer <= 0 && falling.length < 9) {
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
    updatePasses(dt);
  }

  // A tapped chop drops into Garrosh's hand, and he tosses it across to Butcher.
  const CATCH_SECONDS = 0.5, TOSS_SECONDS = 0.62;
  const handOf = (i, out) => {
    const spec = config.models[i], c = characters.find((one) => one.spec === spec);
    return c ? c.handAt(out) : out.set(spec.run.x * 0.6, spec.height * 0.7, spec.run.z); // model missing: where it would be
  };
  const garroshHand = new THREE.Vector3(), butcherHand = new THREE.Vector3();
  let sinceToss = Infinity, sinceCatch = Infinity;
  function updatePasses(dt) {
    sinceToss += dt;
    sinceCatch += dt;
    handOf(0, garroshHand);
    handOf(1, butcherHand);
    flying = flying.filter((f) => {
      const { chop } = f;
      f.t += dt / (f.tossed ? TOSS_SECONDS : CATCH_SECONDS);
      const k = Math.min(1, f.t);
      if (!f.tossed) {
        chop.position.lerpVectors(f.from, garroshHand, k * k * (3 - 2 * k));
        chop.rotation.z += dt * 5;
        chop.scale.setScalar(1 - 0.15 * k);
        if (k < 1) return true;
        f.tossed = true;
        f.t = 0;
        f.from.copy(garroshHand);
        sinceToss = 0;
        return true;
      }
      chop.position.lerpVectors(f.from, butcherHand, k);
      chop.position.y += Math.sin(k * Math.PI) * 1.05; // a good high lob
      chop.rotation.z -= dt * 13;
      if (k < 1) return true;
      scene.remove(chop);
      sinceCatch = 0;
      strikeSparks(butcherHand);
      land();
      return false;
    });
    const coming = flying.some((f) => !f.tossed && f.t > 0.15), crossing = flying.some((f) => f.tossed && f.t > 0.2);
    for (const c of characters) {
      if (c.spec === config.models[0]) c.reachFor(coming ? 2.3 : sinceToss < 0.2 ? 1.35 : 0); // up to catch, then a swing across
      else c.reachFor(crossing || sinceCatch < 0.12 ? 1.75 : 0);
    }
  }

  function clearChops() {
    [...falling, ...flying.map((f) => f.chop)].forEach((s) => scene.remove(s));
    falling = [];
    flying = [];
  }

  function land() {
    collected++;
    roadside.light(collected);
    onCatch(collected);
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
      if (!calm) {
        view.dist *= 1.5;
        view.cameraY = 1.5;
      }
    }
    if (passed(FLASH_SECONDS + MOON_SECONDS)) onArrived();
  }

  /* ----- loop ----- */
  // Start with everything on; step down only if this device cannot keep up:
  // first some sharpness, then the glow, then more sharpness.
  let sampled = 0, frames = 0;
  function adaptResolution(seconds) {
    if (seconds > 1 || characters.length < config.models.length) return; // tab was hidden, or still loading
    sampled += seconds;
    if (++frames < 50) return;
    if (sampled / frames > 1 / 40) {
      if (pixelRatio > 1.5) pixelRatio = Math.max(1.5, pixelRatio * 0.8);
      else if (bloom) bloom = false;
      else pixelRatio = Math.max(1, pixelRatio * 0.8);
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
    }
    sampled = frames = 0;
  }

  function kickSnow(foot) {
    for (let i = 0; i < 16; i++) {
      snowSpray.emit(foot, { vx: rand(-0.9, 0.9), vy: rand(0.9, 2.6), vz: rand(0.6, 2.8), color: 0xb4c6f0, life: rand(0.4, 0.85), fall: 6.5 });
    }
  }
  function strikeSparks(at) {
    for (let i = 0; i < 22; i++) {
      const a = rand(0, 6.28), v = rand(0.8, 3);
      sparks.emit(at, { vx: Math.cos(a) * v, vy: Math.sin(a) * v + 0.8, vz: rand(-1, 1), color: i % 3 ? 0xffb545 : 0xfff0c0, life: rand(0.3, 0.8), fall: 3.5 });
    }
  }

  const clock = new THREE.Clock();
  let time = 0, distance = 0, glow = 0, moonY = SHOTS.run.moon.low, nextFirework = 0;

  function launchFireworks(dt) {
    fireworks.forEach((f) => f.update(dt));
    if (mode !== "feast" || finale < FLASH_SECONDS + MOON_SECONDS || (nextFirework -= dt) > 0) return;
    nextFirework = rand(0.35, 0.8);
    const r = freeRegion();
    const rocket = fireworks.find((f) => f.idle);
    if (!rocket) return;
    onFirework();
    rocket.burst(worldAt(rand(r.left + 30, r.right - 30), rand(20, innerHeight * 0.34), -9));
  }

  renderer.setAnimationLoop(() => {
    const elapsed = clock.getDelta();
    adaptResolution(elapsed);
    const dt = Math.min(elapsed, 0.05);
    time += dt;
    const ease = 1 - Math.exp(-4 * dt);

    updateFinale(dt);
    if (started) sweep = Math.min(1, sweep + dt / SWEEP_SECONDS);
    moveCamera(dt);
    const pace = mode === "run" ? 0.94 + glow * 0.36 : 1; // they quicken as the moon climbs
    for (const c of characters) {
      c.pace(pace);
      c.update(dt, kickSnow);
    }
    snowSpray.update(dt);
    sparks.update(dt);
    updateChops(dt);

    const share = collected / config.goal;
    glow += (share - glow) * ease;

    // the moon climbs with every chop; at the feast it rises in full
    const { low, high, radius, brightness } = SHOTS[mode].moon;
    const moonGoal = mode === "run" ? low + share * (high - low) : high;
    moonY = calm ? moonGoal : moonY + (moonGoal - moonY) * (1 - Math.exp(-(mode === "run" ? 1.5 : 0.95) * dt));
    moon.place(camera, moonY, radius, brightness);
    moonlight.intensity = mode === "run" ? 0.9 + glow * 0.7 : 1.9;
    warmLight.intensity = mode === "run" ? 5 + glow * 14 : 20;

    if (mode === "run") {
      if (!calm) distance += dt * runSpeed * pace;
      roadside.scroll(distance);
      backdrop.scroll(distance);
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
      altar.shaft.material.opacity = finale === null ? 0 : THREE.MathUtils.smoothstep(finale, 1.6, 4.5) * (0.2 + Math.sin(time * 0.9) * 0.02);
      altar.flames.forEach((f, i) => f.scale.set(1, 1.7 + Math.sin(time * 11 + i * 2) * 0.2, 1));
      gate.lanterns.forEach((l, i) => { l.rotation.z = Math.sin(time * 1.3 + i * 0.7) * 0.07; });
      launchFireworks(dt);
    }

    if (bloom) composer.render();
    else renderer.render(scene, camera);
  });

  return {
    layout,
    begin() {
      started = true;
      if (calm) sweep = 1;
      layout();
    },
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
      flying.push({ chop, from: chop.position.clone(), tossed: false, t: 0 });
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
