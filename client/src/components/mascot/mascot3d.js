// Litrova 3D mascot engine (framework-free, built on three.js).
//
//   import { createMascot } from './mascot3d.js';
//   const mascot = createMascot(document.getElementById('mascot'));
//   mascot.react('happy', 2000);      // temporary reaction, then back to the base mood
//   mascot.setMood('think');          // stay in a mood until changed
//   mascot.lookAtElement(inputEl);    // eyes + head turn toward an element
//   mascot.dispose();                 // when you remove it
//
// Needs: npm i three

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const MOOD_NAMES = [
  'idle',
  'wave',
  'happy',
  'think',
  'confused',
  'shy',
  'sleepy',
  'surprised',
  'waking',
  'reading',
  'loading',
  'speaking'
];

// Two colour sets. 'litrova' (default) is a deep forest green that sits on the dark app theme.
// 'lito' is the brighter olive + gold look of the original character art.
const PALETTES = {
  lito: {
  canopy: 0x3D5420,
  forest: 0x293D17,
  leaf: 0x496322,
  leafLight: 0x688137,
  scarf: 0x354C1D,

  cream: 0xF2E8CD,
  creamDeep: 0xD8C69A,
  creamLight: 0xF7EEDB,

  brass: 0xA9822D,
  brassLight: 0xC5A347,
  blush: 0xD9947D,

  irisHi: 0x9DBD45,
  irisMid: 0x5C7F24,
  irisLo: 0x263F12,
  pupil: 0x17270D,

  mouth: 0xC8453D,
  tongue: 0xE58A7B,
  ink: 0x3B3020,
  sweat: 0xBFD7E6,
},
  litrova: {
    canopy: 0x42602d, forest: 0x2c4320, leaf: 0x587a3a, leafLight: 0x7f9c5c, scarf: 0x395a2b,
    cream: 0xeee2c2, creamDeep: 0xcdbb8e, creamLight: 0xf6eed6,
    brass: 0xd4a93a, brassLight: 0xeacb72, blush: 0xd99a86,
    irisHi: 0x9cc060, irisMid: 0x5f8f2c, irisLo: 0x1f3a14, pupil: 0x10200a,
    mouth: 0xc8453d, tongue: 0xe58a7b, ink: 0x3b3020, sweat: 0xbfd7e6,
  },
};

// Arm poses for the RIGHT arm (the left arm mirrors them).
// rz = rotation around z (0 = pointing up, negative = swings out to the right), pz = how far forward the arm sits.
const ARM_POSES = {
  down: { rz: -2.75, pz: 0.3 },
  up: { rz: -0.55, pz: 0.3 },
  wave: { rz: -0.6, pz: 0.3 },
  hide: { rz: 1.1, pz: 0.8 },
  chin: { rz: 1.9, pz: 0.8 },
  hold: { rz: 2.35, pz: 0.9 },
  explain: { rz: -1.15, pz: 0.45 },
};

// Every mood is just a set of target values. The engine eases toward them.
const BASE = {
  eye: 1, // eye openness (0 closed, 1 normal, >1 wide)
  browY: 0, // brow height
  browTilt: 0, // + = angry (inner ends down), - = worried (inner ends up)
  browAsym: 0, // one brow higher than the other
  mouthOpen: 0, // 0 closed line, 1 wide open
  mouthW: 1, // mouth width
  curve: 0.9, // smile (+) / frown (-)
  cheek: 0.55, // blush strength
  armR: 'down',
  armL: 'down',
  waveAmp: 0, // 1 = arm waving
  bounce: 0, // happy hopping
  shake: 0, // head shake ("no no no")
  sway: 0.15, // gentle side-to-side
  tilt: 0, // head tilt
  lean: 0, // forward lean (sleepy)
  follow: 1, // how much the head/eyes follow the cursor
  lookX: 0, // mood-specific gaze
  lookY: 0,
  sparkle: 0,
  sweat: 0,
  slow: 1, // time scale for bobbing (sleepy is slow)
  gazeOrbit: 0,
  scan: 0,
  book: 0,
  dots: 0,
  spin: 1,
  talk: 0,
};

const MOODS = {
  idle: {},
  wave: { armR: 'wave', waveAmp: 1, mouthOpen: 0.3, curve: 1, cheek: 0.8 },
  happy: {
    eye: 0.62, browY: 0.08, mouthOpen: 0.85, mouthW: 1.25, curve: 1, cheek: 1,
    armR: 'up', armL: 'up', bounce: 1, sparkle: 1, sway: 0.4,
  },
  think: {
    eye: 0.9, browY: 0.08, browAsym: 0.09, curve: 0.1, cheek: 0.4, armR: 'chin',
    follow: 0.15, lookX: -0.6, lookY: 0.7, tilt: 0.18, sway: 0.5,
  },
  confused: {
    eye: 1, browY: 0.04, browTilt: -0.35, curve: -0.6, mouthOpen: 0.12, mouthW: 0.7, cheek: 0.3,
    shake: 1, tilt: -0.14, follow: 0.1, lookX: 0.4, lookY: -0.5, sweat: 1, sway: 0.05,
  },
  shy: {
    eye: 0.9, curve: 0.8, mouthOpen: 0.1, mouthW: 0.8, cheek: 1,
    armR: 'hide', armL: 'hide', follow: 0, tilt: 0.06,
  },
  sleepy: {
    eye: 0.06, browY: -0.05, curve: 0.3, mouthOpen: 0.18, mouthW: 0.6, cheek: 0.5,
    lean: 0.2, follow: 0, sway: 0.05, slow: 0.45,
  },
  waking: {
  eye: 0.75, browY: 0.08, mouthOpen: 0.12, mouthW: 0.85, curve: 0.8, cheek: 0.65,
   armR: 'up', armL: 'up', sway: 0.2, slow: 0.65, follow: 0.4,
},
  surprised: {
    eye: 1.25, browY: 0.2, curve: 0, mouthOpen: 0.9, mouthW: 0.55, cheek: 0.25,
    armR: 'up', armL: 'up', follow: 0.6,
  },
  reading: {
    eye: 0.82, browY: 0.02, curve: 0.55, mouthOpen: 0, mouthW: 0.8, cheek: 0.7, armR: 'hold', armL: 'hold',
book: 1, follow: 0, lookY: -0.85, scan: 1, lean: 0.1, tilt: 0.03, sway: 0.2,
},

loading: {
  eye: 1, browY: 0.03, curve: 0.1, mouthOpen: 0.35, mouthW: 0.45, cheek: 0.45,
follow: 0, gazeOrbit: 1, dots: 1, spin: 4, bounce: 0.18, sway: 0.5, tilt: 0.04,
},

speaking: {
  eye: 1, browY: 0.03, curve: 0.45, mouthOpen: 0.06, mouthW: 1.15, cheek: 0.7,
  armR: 'explain', talk: 1, follow: 0.5, sway: 0.35, spin: 1.5, sparkle: 0.2, 
},
};

const NUMERIC_KEYS = Object.keys(BASE).filter((k) => typeof BASE[k] === 'number');
const damp = THREE.MathUtils.damp;
const clamp = THREE.MathUtils.clamp;

function mood(name) {
  return { ...BASE, ...(MOODS[name] || MOODS.idle) };
}


// ---------- geometry helpers ----------

// A chubby leaf. `bend` curls it sideways (used for the big bookmark swoop).
function leafGeometry(len = 1, wid = 0.3, depth = 0.06, bend = 0) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(wid, len * 0.25, wid * 0.9, len * 0.7, 0, len);
  s.bezierCurveTo(-wid * 0.9, len * 0.7, -wid, len * 0.25, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.45,
    bevelSize: depth * 0.45,
    bevelSegments: 4,
    curveSegments: 24,
  });
  g.translate(0, 0, -depth / 2);
  if (bend) {
    const p = g.attributes.position;
    const r = 1 / bend;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const a = y * bend;
      p.setX(i, x - r * (1 - Math.cos(a)));
      p.setY(i, r * Math.sin(a));
    }
    g.computeVertexNormals();
  }
  return g;
}

// Rounded rectangle slab with a soft bevel (used for the face panel).
function panelGeometry(w, h, r, depth, bevel = 0.03) {
  const hw = w / 2 - bevel;
  const hh = h / 2 - bevel;
  const rr = Math.min(r, hw, hh);
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 14,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

// A soft cloth ribbon swept along a curve. `twist(t)` rolls it around its path.
function ribbonGeometry(points, { width, offset = () => 0, thick = 0.05, twist = () => 0, steps = 40 }) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const n0 = new THREE.Vector3(0, 0, 1);
  const c = new THREE.Vector3();
  const T = new THREE.Vector3();
  const L = new THREE.Vector3();
  const N = new THREE.Vector3();
  const pos = [];
  const idx = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPoint(t, c);
    curve.getTangent(t, T);
    L.crossVectors(n0, T).normalize().applyAxisAngle(T, twist(t));
    N.crossVectors(T, L).normalize();
    const hw = width(t) / 2;
    const hn = thick / 2;
    const off = offset(t);
    corners.forEach(([a, b]) => {
      const l = off + a * hw;
      pos.push(c.x + L.x * l + N.x * b * hn, c.y + L.y * l + N.y * b * hn, c.z + L.z * l + N.z * b * hn);
    });
  }
  for (let i = 0; i < steps; i++) {
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      const c2 = (i + 1) * 4 + k;
      const d = (i + 1) * 4 + ((k + 1) % 4);
      idx.push(a, c2, b, b, c2, d);
    }
  }
  const last = steps * 4;
  idx.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A curved page with real thickness that sweeps up and away from the spine.
function sheetGeometry(w, d, curl) {
  const pts = [];
  for (let i = 0; i <= 6; i++) {
    const u = i / 6;
    pts.push([u * w, curl * u * u, 0]);
  }
  return ribbonGeometry(pts, {
    width: (t) => d * (1 - 0.28 * t * t),
    thick: 0.075,
    twist: () => Math.PI / 2,
    steps: 22,
  });
}

// A soft mitten for the arms, 0.85 long, pointing up.
function mittenGeometry() {
  const pts = [
    [0.0, 0.0], [0.075, 0.015], [0.095, 0.1], [0.105, 0.26], [0.125, 0.42],
    [0.165, 0.57], [0.18, 0.67], [0.15, 0.77], [0.08, 0.84], [0.0, 0.86],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const smooth = new THREE.SplineCurve(pts).getPoints(36).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  const g = new THREE.LatheGeometry(smooth, 28);
  g.scale(1, 1, 0.78);
  return g;
}

function starGeometry(r = 1, inner = 0.24) {
  const s = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * inner;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false });
  g.translate(0, 0, -0.015);
  return g;
}

// A glowing orbit arc that fades out at both ends.
function orbitGeometry(radius, tube, arc) {
  const radial = 8;
  const tubular = 120;
  const g = new THREE.TorusGeometry(radius, tube, radial, tubular, arc);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) {
    const i = k % (tubular + 1);
    const f = Math.pow(Math.sin(Math.PI * (i / tubular)), 0.7);
    col[k * 4] = 1;
    col[k * 4 + 1] = 1;
    col[k * 4 + 2] = 1;
    col[k * 4 + 3] = f;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return g;
}

function hexCss(n) {
  return '#' + n.toString(16).padStart(6, '0');
}

// Painted iris: dark rim, bright body, warm glow at the bottom, soft shade under the lid.
function irisTexture(p) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const base = x.createRadialGradient(64, 60, 6, 64, 64, 64);
  base.addColorStop(0, hexCss(p.irisMid));
  base.addColorStop(0.6, hexCss(p.irisMid));
  base.addColorStop(0.9, hexCss(p.irisLo));
  base.addColorStop(1, hexCss(p.irisLo));
  x.fillStyle = base;
  x.fillRect(0, 0, 128, 128);
  const glow = x.createRadialGradient(64, 106, 2, 64, 100, 48);
  glow.addColorStop(0, hexCss(p.irisHi) + 'ff');
  glow.addColorStop(1, hexCss(p.irisHi) + '00');
  x.fillStyle = glow;
  x.fillRect(0, 0, 128, 128);
  const shade = x.createLinearGradient(0, 0, 0, 72);
  shade.addColorStop(0, 'rgba(10,24,4,0.5)');
  shade.addColorStop(1, 'rgba(10,24,4,0)');
  x.fillStyle = shade;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rbox(w, h, d, r, seg = 4) {
  return new RoundedBoxGeometry(w, h, d, seg, r);
}

function gloss(color, o = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, metalness: 0, ...o });
}

// ---------- the mascot ----------

export function createMascot(container, options = {}) {
  const {
    mood: initialMood = 'idle',
    followPointer = true,
    sleepAfter = 30000, // ms of no activity before dozing off (0 = never)
    intro = true, // wave hello on load
    onPoke = null, // called when the user clicks the mascot
    maxPixelRatio = 2,
    palette = 'litrova', // 'litrova' (deep forest green, default) or 'lito' (bright olive like the art)
  } = options;

  const COLORS = PALETTES[palette] || PALETTES.litrova;

  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = reduceMotion ? 0.3 : 1;

  // renderer / scene / camera
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(-0.1, 0.2, 9.9);
  camera.lookAt(-0.1, 0.1, 0);

  // soft studio reflections make the gold and the glossy cover look real
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.4;

  scene.add(new THREE.HemisphereLight(0xfff8ea, 0x3a4a22, 0.6));
  const key = new THREE.DirectionalLight(0xfff6e2, 2.0);
  key.position.set(2.5, 3.5, 5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xfff2d8, 0.55);
  fill.position.set(-3, -2, 4);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xe4f2b8, 1.1);
  rim.position.set(-4, 2, -3);
  scene.add(rim);

  // ----- build the character -----
  const root = new THREE.Group(); // bobbing / hopping
  const rig = new THREE.Group(); // head turn, tilt, lean, squash
  root.add(rig);
  scene.add(root);

  const mCover = gloss(COLORS.canopy, { roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.28 });
  const mForest = gloss(COLORS.forest, { roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.35 });
  const mLeaf = gloss(COLORS.leaf, { roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const mLeafLight = gloss(COLORS.leafLight, { roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const mScarf = gloss(COLORS.scarf, { roughness: 0.6, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(COLORS.leafLight) });
  const mCream = gloss(COLORS.cream, { roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 });
  const mCreamDeep = gloss(COLORS.creamDeep, { roughness: 0.6, clearcoat: 0.2 });
  const mCreamLight = gloss(COLORS.creamLight, { roughness: 0.6 });
  const mPage = new THREE.MeshStandardMaterial({ color: COLORS.creamLight, roughness: 0.8, side: THREE.DoubleSide });
  const mPageB = new THREE.MeshStandardMaterial({ color: COLORS.cream, roughness: 0.8, side: THREE.DoubleSide });
  const mPageC = new THREE.MeshStandardMaterial({ color: COLORS.creamDeep, roughness: 0.8, side: THREE.DoubleSide });
  const mBrass = gloss(COLORS.brass, { roughness: 0.24, metalness: 0.9 });
  const mBrassSoft = gloss(COLORS.brassLight, { roughness: 0.3, metalness: 0.6 });
  const mInk = gloss(COLORS.ink, { roughness: 0.45 });
  const mWhite = gloss(0xffffff, { roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08 });
  const irisTex = irisTexture(COLORS);
  const mIris = new THREE.MeshStandardMaterial({
    map: irisTex, emissive: 0xffffff, emissiveMap: irisTex, emissiveIntensity: 0.4, roughness: 0.25,
  });
  const mPupil = new THREE.MeshBasicMaterial({ color: COLORS.pupil });
  const mShine = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const mMouth = gloss(COLORS.mouth, { roughness: 0.4, clearcoat: 0.6, side: THREE.DoubleSide });
  const mTongue = gloss(COLORS.tongue, { roughness: 0.45 });
  const mBlush = new THREE.MeshStandardMaterial({
    color: COLORS.blush, roughness: 0.9, transparent: true, opacity: 0.7, depthWrite: false,
  });
  const mSweat = new THREE.MeshStandardMaterial({
    color: COLORS.sweat, roughness: 0.2, transparent: true, opacity: 0,
  });
  const mStar = new THREE.MeshBasicMaterial({ color: COLORS.brassLight, transparent: true, toneMapped: false });
  const mDash = new THREE.MeshStandardMaterial({ color: COLORS.cream, roughness: 0.6, transparent: true, opacity: 0 });
  const mRing = new THREE.MeshBasicMaterial({
    color: COLORS.brassLight, vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false,
  });
  const mRingSoft = mRing.clone();
  mRingSoft.opacity = 0.4;

  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // petal "feet" fanning out under the body
  [[-0.42, Math.PI + 0.32, 0.52, mCreamDeep], [-0.14, Math.PI + 0.1, 0.66, mCream], [0.14, Math.PI - 0.1, 0.66, mCream], [0.42, Math.PI - 0.32, 0.52, mCreamDeep]]
    .forEach(([x, rz, len, mat]) => {
      const p = add(rig, leafGeometry(len, 0.19, 0.12), mat, x, -0.86, -0.02);
      p.rotation.z = rz;
    });

  // pages fanning out of the top
  add(rig, rbox(1.7, 0.2, 0.9, 0.06, 3), mCreamDeep, 0.0, 0.93, 0);
  [
    [mPageC, 0.08, 0.0, -0.06, 0.0, 1.55, 0.84, 0.3],
    [mPageB, 0.17, 0.05, -0.03, 0.02, 1.5, 0.84, 0.32],
    [mPage, 0.26, 0.1, 0.0, 0.04, 1.42, 0.84, 0.32],
    [mPageB, 0.35, 0.15, 0.03, 0.06, 1.3, 0.8, 0.3],
  ].forEach(([mat, rz, dy, ry, dz, w, d, curl]) => {
    const s = add(rig, sheetGeometry(w, d, curl), mat, -0.7, 0.98 + dy, dz);
    s.rotation.z = rz;
    s.rotation.y = ry;
  });

  // cover, panel and gold trim
  add(rig, rbox(1.84, 1.9, 1.0, 0.2, 6), mCover);
  add(rig, panelGeometry(1.46, 1.64, 0.17, 0.04, 0.03), mCreamDeep, 0.1, 0.02, 0.505);
  add(rig, panelGeometry(1.36, 1.54, 0.14, 0.05, 0.03), mCream, 0.1, 0.02, 0.52);
  add(rig, rbox(0.05, 1.82, 0.08, 0.02, 2), mBrass, -0.7, 0, 0.5);
  // gold corner cap, top right
  add(rig, rbox(0.4, 0.08, 0.1, 0.035, 3), mBrass, 0.72, 0.93, 0.49);
  add(rig, rbox(0.08, 0.4, 0.1, 0.035, 3), mBrass, 0.88, 0.77, 0.49);
  add(rig, rbox(0.17, 0.17, 0.13, 0.06, 3), mBrass, 0.84, 0.89, 0.49);

  // round spine with two gold bands
  const spineGeo = new THREE.CapsuleGeometry(0.24, 1.5, 10, 28);
  const spine = add(rig, spineGeo, mForest, -0.92, 0, 0);
  spine.scale.set(1, 1, 2.25);
  [0.45, -0.15].forEach((y) => {
    const band = add(rig, new THREE.TorusGeometry(0.255, 0.04, 12, 48), mBrass, -0.92, y, 0);
    band.rotation.x = Math.PI / 2;
    band.scale.set(1, 2.25, 1);
  });

  // big bookmark leaf swooping up and over to the left
  const bookmark = new THREE.Group();
  bookmark.position.set(-0.76, 0.96, 0.02);
  bookmark.rotation.y = -0.15;
  rig.add(bookmark);
  add(bookmark, leafGeometry(1.72, 0.36, 0.14, 1.1), mLeaf);
  add(bookmark, leafGeometry(1.5, 0.22, 0.1, 1.1), mLeafLight, 0.07, 0, 0.09);

  // face
  const face = new THREE.Group();
  face.position.set(0.1, 0.02, 0.575);
  rig.add(face);

  const ES = 1.04; // eye size
  const EYE_Y = 0.12;
  function makeEye(x) {
    const g = new THREE.Group();
    g.position.set(x, EYE_Y, 0);
    const white = add(g, new THREE.SphereGeometry(0.25 * ES, 40, 28), mWhite);
    white.scale.set(1, 1.2, 0.5);
    const lid = add(g, new THREE.TorusGeometry(0.262 * ES, 0.038, 10, 40, Math.PI * 1.04), mInk, 0, 0, 0.012);
    lid.geometry.rotateZ(Math.PI / 2 - (Math.PI * 1.04) / 2);
    lid.scale.y = 1.2;
    const look = new THREE.Group();
    look.position.z = 0.13;
    g.add(look);
    add(look, new THREE.CircleGeometry(0.185 * ES, 40), mIris);
    add(look, new THREE.CircleGeometry(0.095 * ES, 32), mPupil, 0, -0.005, 0.004);
    add(look, new THREE.CircleGeometry(0.052 * ES, 20), mShine, -0.062, 0.078, 0.009);
    add(look, new THREE.CircleGeometry(0.026 * ES, 16), mShine, 0.066, -0.07, 0.009);
    face.add(g);

    // closed eye (blinking / sleepy): a soft curved lash line
    const closed = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.034, 8, 24, Math.PI * 0.8), mInk);
    closed.geometry.rotateZ(-Math.PI / 2 - (Math.PI * 0.8) / 2);
    closed.scale.set(1, 0.5, 1);
    closed.position.set(x, EYE_Y + 0.07, 0.03);
    closed.visible = false;
    face.add(closed);
    return { group: g, look, closed };
  }
  const eyeL = makeEye(-0.38);
  const eyeR = makeEye(0.38);

  const BROW_Y = 0.5;
  function makeBrow(x) {
    const arc = Math.PI * 0.72;
    const geo = new THREE.TorusGeometry(0.2, 0.026, 8, 28, arc);
    geo.rotateZ(Math.PI / 2 - arc / 2);
    const m = add(face, geo, mInk, x, BROW_Y, 0.02);
    m.scale.set(1, 0.45, 1);
    return m;
  }
  const browL = makeBrow(-0.38);
  const browR = makeBrow(0.38);

  // sprout on the forehead
  const sprout = new THREE.Group();
  sprout.position.set(0, 0.6, 0.03);
  face.add(sprout);
  add(sprout, rbox(0.03, 0.1, 0.03, 0.014, 2), mForest, 0, -0.04, 0);
  const sl = add(sprout, leafGeometry(0.21, 0.08, 0.04), mForest, 0, 0.0, 0.005);
  sl.rotation.z = 0.9;
  const sr = add(sprout, leafGeometry(0.21, 0.08, 0.04), mLeaf, 0, 0.0, 0.005);
  sr.rotation.z = -0.9;

  const cheekL = add(face, new THREE.SphereGeometry(0.13, 20, 14), mBlush, -0.57, -0.27, 0.0);
  cheekL.scale.set(1.15, 0.7, 0.18);
  const cheekR = add(face, new THREE.SphereGeometry(0.13, 20, 14), mBlush, 0.57, -0.27, 0.0);
  cheekR.scale.set(1.15, 0.7, 0.18);

  // mouth: a smile/frown arc + an open mouth that grows
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.3, 0.02);
  face.add(mouth);
  const smile = add(mouth, new THREE.TorusGeometry(0.17, 0.03, 10, 28, Math.PI), mInk, 0, 0.0, 0);
  smile.rotation.z = Math.PI;
  // "O" mouth (surprised, confused) and "D" mouth (happy, wave): a flat half-ellipse
  const mouthO = add(mouth, new THREE.SphereGeometry(1, 28, 20), mMouth, 0, -0.04, 0);
  const mouthD = add(mouth, new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mMouth, 0, 0.0, 0);
  const tongue = add(mouth, new THREE.SphereGeometry(1, 20, 14), mTongue, 0, -0.09, 0.012);

  // scarf: wrapped band, a second fold, a knot, a flowing tail with gold trim
  add(rig, rbox(2.0, 0.42, 1.2, 0.18, 6), mScarf, -0.02, -0.76, 0);
  const fold = add(rig, rbox(1.9, 0.26, 1.26, 0.12, 5), mLeaf, 0.02, -0.67, 0);
  fold.rotation.z = 0.045;
  const knot = add(rig, new THREE.SphereGeometry(0.2, 24, 18), mScarf, 0.42, -0.8, 0.62);
  knot.scale.set(1.25, 1, 0.7);

  const tailPath = [[0, 0, 0], [-0.2, -0.05, 0.1], [-0.44, -0.2, 0.2], [-0.66, -0.44, 0.18], [-0.72, -0.7, 0.06], [-0.6, -0.88, -0.04]];
  const tailW = (t) => 0.3 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.15));
  const tailTwist = (t) => 0.15 + 1.2 * Math.pow(t, 1.6);
  const tail1 = new THREE.Group();
  tail1.position.set(-0.86, -0.7, 0.46);
  rig.add(tail1);
  add(tail1, ribbonGeometry(tailPath, { width: tailW, thick: 0.07, twist: tailTwist }), mScarf).material.side = THREE.DoubleSide;
  add(tail1, ribbonGeometry(tailPath, { width: () => 0.05, offset: (t) => tailW(t) / 2, thick: 0.095, twist: tailTwist }), mBrass);

  // medallion with a three-leaf sprout
  const medallion = new THREE.Group();
  medallion.position.set(0.42, -0.76, 0.7);
  rig.add(medallion);
  const mCyl = add(medallion, new THREE.CylinderGeometry(0.18, 0.18, 0.07, 40), mBrass);
  mCyl.rotation.x = Math.PI / 2;
  const mRim = add(medallion, new THREE.TorusGeometry(0.175, 0.03, 12, 44), mBrass, 0, 0, 0.03);
  mRim.scale.z = 0.8;
  const mIn = add(medallion, new THREE.CylinderGeometry(0.135, 0.135, 0.06, 36), mBrassSoft, 0, 0, 0.015);
  mIn.rotation.x = Math.PI / 2;
  [[0, 0.17], [0.75, 0.13], [-0.75, 0.13]].forEach(([rz, len]) => {
    const l = add(medallion, leafGeometry(len, 0.052, 0.025), mForest, 0, -0.07, 0.055);
    l.rotation.z = rz;
  });

  // the leaf hanging from the knot
  const tail2 = new THREE.Group();
  tail2.position.set(0.4, -0.92, 0.62);
  rig.add(tail2);
  const t2 = add(tail2, leafGeometry(0.66, 0.21, 0.08), mLeaf);
  t2.rotation.z = Math.PI;
  const vein = add(tail2, rbox(0.016, 0.5, 0.02, 0.008, 2), mLeafLight, 0, -0.3, 0.05);
  vein.rotation.z = 0;

  // arms: soft cream mittens
  const mittenGeo = mittenGeometry();
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.98, -0.1, 0.3);
    rig.add(pivot);
    add(pivot, mittenGeo, mCream);
    return pivot;
  }
  const armR = makeArm(1);
  const armL = makeArm(-1);

  // "hello" dashes beside the waving hand
  const dashGeo = new THREE.CapsuleGeometry(0.05, 0.2, 6, 10);
  const dashes = [[1.62, 1.04, -0.5], [1.92, 0.8, -1.0], [2.04, 0.44, -1.35]].map(([x, y, rz]) => {
    const d = add(rig, dashGeo, mDash, x, y, 0.4);
    d.rotation.z = rz;
    d.raycast = () => {};
    return d;
  });

  // Little reading book
const readBook = new THREE.Group();

readBook.position.set(0, -0.76, 0.86);
readBook.rotation.x = -0.5;
readBook.visible = false;

rig.add(readBook);

add(readBook, rbox(1.02, 0.6, 0.06, 0.03, 3), mCover, 0, 0, -0.04);

[-1, 1].forEach((sd) => {
  const pg = add(
    readBook,
    rbox(0.46, 0.52, 0.045, 0.02, 3),
    mCreamLight,
    sd * 0.235,
    0,
    0.005
  );

  pg.rotation.y = -sd * 0.1;

  for (let i = 0; i < 5; i++) {
    const w = i === 4 ? 0.18 : 0.33;

    const ln = add(
      readBook,
      rbox(w, 0.028, 0.012, 0.006, 2),
      mCreamDeep,
      sd * (0.235 + (i === 4 ? -0.07 : 0)),
      0.17 - i * 0.075,
      0.04
    );

    ln.rotation.y = -sd * 0.1;
  }
});

add(readBook, rbox(0.045, 0.56, 0.07, 0.02, 3), mBrass, 0, 0, 0.02);

add(readBook, rbox(0.05, 0.2, 0.012, 0.005, 2), mScarf, 0.05, -0.37, 0.03);

// Animated page
const flip = new THREE.Group();

flip.position.set(0, 0, 0.04);
readBook.add(flip);

add(flip, rbox(0.43, 0.5, 0.012, 0.01, 2), mCream, 0.225, 0, 0);

flip.visible = false;

readBook.traverse((o) => {
  o.raycast = () => {};
});

// Loading dots beside the head
const loadDots = new THREE.Group();

loadDots.position.set(1.15, 0.9, 0.5);
loadDots.visible = false;

rig.add(loadDots);

const dotGeo = new THREE.SphereGeometry(0.075, 16, 12);

const dotMeshes = [0, 1, 2].map((i) => {
  const d = add(
    loadDots,
    dotGeo,
    mBrassSoft,
    i * 0.24,
    0,
    0
  );

  d.raycast = () => {};

  return d;
});

  // glowing orbit arcs
  const orbitA = new THREE.Group();
  orbitA.position.set(0, -0.15, 0);
  orbitA.rotation.set(0.52, 0, -0.32);
  root.add(orbitA);
  const ringA = add(orbitA, orbitGeometry(1.78, 0.026, Math.PI * 1.55), mRing);
  ringA.rotation.x = Math.PI / 2;
  const orbitB = new THREE.Group();
  orbitB.position.set(0, -0.35, 0);
  orbitB.rotation.set(0.85, 0, 0.5);
  root.add(orbitB);
  const ringB = add(orbitB, orbitGeometry(1.5, 0.018, Math.PI * 1.2), mRingSoft);
  ringB.rotation.x = Math.PI / 2;

  // sparkles: a few are always twinkling, the rest join in when happy
  const starGeo = starGeometry(1);
  const sparkles = [];
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Mesh(starGeo, mStar);
    s.raycast = () => {};
    sparkles.push({
      mesh: s, a: (i / 7) * Math.PI * 2, r: 1.45 + (i % 3) * 0.2, y: -0.5 + (i % 4) * 0.55,
      sp: 0.5 + (i % 3) * 0.25, size: 0.14 + (i % 3) * 0.04, ambient: i < 4,
    });
    root.add(s);
  }

  // sweat drop (confused)
  const sweat = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), mSweat);
  sweat.scale.set(1, 1.4, 0.7);
  sweat.raycast = () => {};
  rig.add(sweat);

  // soft ground shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -1.66, 0);
  scene.add(shadow);

  // facing the viewer (raise BASE_YAW, e.g. 0.28, for a 3/4 turn)
  const BASE_YAW = 0;
  const BASE_ROLL = 0;

  // ----- state -----
  const cur = mood('idle'); // animated values
  let target = mood(initialMood);
  let baseMood = initialMood;
  let moodBeforeSpeaking = initialMood;
  let tempMood = null;
  let tempUntil = 0;
  let effective = initialMood;
  let moodTime = 0;
  let jump = 0;
  let wakeStretch = 0;
  let lastY = 0;

  const armCur = { rR: ARM_POSES.down.rz, zR: ARM_POSES.down.pz, rL: -ARM_POSES.down.rz, zL: ARM_POSES.down.pz };

  const pointer = { x: 0, y: 0 };
  let manualLook = null; // {x,y} or null
  let lastActivity = performance.now();
  let asleep = false;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function wake() {
  lastActivity = performance.now();

  if (asleep) {
    asleep = false;

    if (!tempMood && baseMood === 'idle') {
      react('shy', 1800);
    }
  }
}

  function applyEffective() {
    const now = performance.now();
    if (tempMood && now > tempUntil) tempMood = null;
    let next = tempMood || baseMood;
    if (!tempMood && baseMood === 'idle' && asleep) next = 'sleepy';
    if (next !== effective) {
      effective = next;
      target = mood(next);
      moodTime = 0;
      if (next === 'happy' || next === 'surprised') jump = 1;
    }
  }

  function setMood(name) {
    if (!MOODS[name]) return;
    tempMood = null;
    tempUntil = 0;
    baseMood = name;
    wake();
    applyEffective();
  }

  // Keep the previous mood so Voice Studio can return to it after speech ends.
  function startSpeaking() {
    if (baseMood !== 'speaking') moodBeforeSpeaking = baseMood;
    setMood('speaking');
  }

  function stopSpeaking() {
    if (baseMood === 'speaking') setMood(moodBeforeSpeaking || 'idle');
  }

  function react(name, ms = 1800) {
    if (!MOODS[name]) return;
    tempMood = name;
    tempUntil = performance.now() + ms;
    wake();
    applyEffective();
  }

  function look(x, y) {
    manualLook = x == null ? null : { x: clamp(x, -1, 1), y: clamp(y ?? 0, -1, 1) };
    wake();
  }

  function lookAtElement(el) {
    if (!el) return look(null);
    const a = container.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    look(dx / (window.innerWidth * 0.4), -dy / (window.innerHeight * 0.4));
  }

  function poke() {
    react(Math.random() < 0.5 ? 'happy' : 'surprised', 1300);
    if (onPoke) onPoke();
  }

  // ----- events -----
  function onPointerMove(e) {
    const r = container.getBoundingClientRect();
    pointer.x = clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth * 0.5), -1, 1);
    pointer.y = clamp(-(e.clientY - (r.top + r.height / 2)) / (window.innerHeight * 0.5), -1, 1);
    wake();
  }
  function onKey() {
    lastActivity = performance.now();
    if (asleep) wake();
  }
  function onClick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.intersectObject(rig, true).length) poke();
  }
  if (followPointer) window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('keydown', onKey, { passive: true });
  renderer.domElement.addEventListener('click', onClick);

  // ----- sizing / visibility -----
  function resize() {
    const w = container.clientWidth || 260;
    const h = container.clientHeight || 260;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 38 : 30; // keep it in frame in tall boxes
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let visible = true;
  let docVisible = !document.hidden;
  const io = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
  });
  io.observe(container);
  const onVis = () => {
    docVisible = !document.hidden;
  };
  document.addEventListener('visibilitychange', onVis);

  // ----- animation loop -----
  let lastTick = performance.now();
  let ringSpin = 0;
  let elapsed = 0;
  let blinkT = 2 + Math.random() * 2;
  let blinkPhase = -1;
  let raf = 0;
  let disposed = false;

  function frame() {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const nowMs = performance.now();
    const dt = Math.min((nowMs - lastTick) / 1000, 0.05);
    lastTick = nowMs;
    if (!visible || !docVisible) return;
    elapsed += dt;
    const t = elapsed;
    moodTime += dt;

    // fall asleep when nothing happens
    if (sleepAfter && !asleep && baseMood === 'idle' && !tempMood && performance.now() - lastActivity > sleepAfter) {
      asleep = true;
    }
    applyEffective();

    // ease every numeric value toward its target
    for (const k of NUMERIC_KEYS) cur[k] = damp(cur[k], target[k], 9, dt);

    // Wake-up stretch: extend, hold briefly, then relax
  const isWaking = effective === 'waking';
  const wakeProgress = isWaking
    ? Math.min(moodTime / 1.8, 1)
    : 0;

  const stretchTarget = isWaking
    ? Math.sin(wakeProgress * Math.PI) * 0.12
    : 0;

    wakeStretch = damp(wakeStretch, stretchTarget, 5, dt);

    // arms
    const pR = ARM_POSES[target.armR];
    const pL = ARM_POSES[target.armL];
    armCur.rR = damp(armCur.rR, pR.rz, 10, dt);
    armCur.zR = damp(armCur.zR, pR.pz, 10, dt);
    armCur.rL = damp(armCur.rL, -pL.rz, 10, dt);
    armCur.zL = damp(armCur.zL, pL.pz, 10, dt);

    // gaze
    const src = manualLook || pointer;
    const gx =
    src.x * cur.follow +
      cur.lookX +
      Math.cos(t * 3.2) * 0.75 * cur.gazeOrbit +
      Math.sin(t * 0.9) * 0.4 * cur.scan;

    const gy =
      src.y * cur.follow +
      cur.lookY +
      Math.sin(t * 3.2) * 0.6 * cur.gazeOrbit;

    // blink
    blinkT -= dt;
    if (blinkT <= 0 && blinkPhase < 0) {
      blinkPhase = 0;
      blinkT = 2.2 + Math.random() * 3.5;
    }
    let blink = 1;
    if (blinkPhase >= 0) {
      blinkPhase += dt / 0.15;
      blink = 1 - Math.sin(Math.min(blinkPhase, 1) * Math.PI);
      if (blinkPhase >= 1) blinkPhase = -1;
    }

    // body motion
    jump = Math.max(0, jump - dt * 1.6);
    const bob = Math.sin(t * 1.7 * cur.slow) * 0.045 * motion;
    const hop = cur.bounce * Math.abs(Math.sin(t * 7.5)) * 0.26 * motion;
    const jumpY = Math.sin(clamp(jump, 0, 1) * Math.PI) * 0.35 * motion;
    root.position.y = bob + hop + jumpY;
    const vy = (root.position.y - lastY) / Math.max(dt, 0.001);
    lastY = root.position.y;
    const stretch = clamp(vy * 0.012, -0.08, 0.08) + wakeStretch;

rig.scale.set( 1 - stretch * 0.6, 1 + stretch, 1 - stretch * 0.6);


    const shakeEnv = Math.exp(-moodTime * 1.6);
    const shakeAng = Math.sin(moodTime * 26) * 0.38 * shakeEnv * cur.shake * motion;
    const sway = Math.sin(t * 1.3 * cur.slow) * 0.07 * cur.sway * motion;

    rig.rotation.y = BASE_YAW + gx * 0.32 + shakeAng;
    rig.rotation.x = -gy * 0.2 + cur.lean;
    rig.rotation.z = BASE_ROLL + cur.tilt + sway;
    root.position.x = Math.sin(t * 0.9 * cur.slow) * 0.02 * motion;

    // eyes
    const lid = Math.max(0.04, cur.eye * blink);
    const eyesOpen = lid >= 0.2;
    [eyeL, eyeR].forEach((e) => {
      e.group.scale.set(1 + Math.max(0, cur.eye - 1) * 0.15, lid, 1);
      e.group.visible = eyesOpen;
      e.closed.visible = !eyesOpen;
      e.look.position.x = clamp(gx, -1, 1) * 0.06;
      e.look.position.y = clamp(gy, -1, 1) * 0.05;
    });

    // brows
    browL.position.y = BROW_Y + cur.browY + cur.browAsym;
    browR.position.y = BROW_Y + cur.browY - cur.browAsym;
    browL.rotation.z = -cur.browTilt;
    browR.rotation.z = cur.browTilt;

    // cheeks
    mBlush.opacity = clamp(cur.cheek, 0, 1) * 0.85;

    // mouth
const talkK = clamp(cur.talk, 0, 1);

// Natural speech rhythm
const talkWave = talkK > 0
  ? Math.max(0, Math.sin(t * 10.5) * 0.65 + Math.sin(t * 6.2) * 0.35)
  : 0;

const open = clamp(
  cur.mouthOpen + talkWave * 0.65 * talkK,
  0,
  1.2
);

const happyShape = cur.curve > 0.5;
const mw = 0.15 * cur.mouthW * (0.75 + open * 0.3);

mouthO.visible = open > 0.04 && !happyShape;
mouthO.scale.set(mw, Math.max(0.001, 0.14 * open), 0.05);

mouthD.visible = open > 0.04 && happyShape;
mouthD.position.y = 0.01;
mouthD.scale.set(mw * 1.15, Math.max(0.001, 0.2 * open), 0.05);

tongue.visible = open > 0.4;
tongue.position.y = happyShape ? -0.12 : -0.09;
tongue.scale.set(0.09 * cur.mouthW, 0.05 * open, 0.03);

smile.visible = open < 0.3;
const sc = Math.abs(cur.curve) < 0.04 ? 0.04 : cur.curve;
smile.scale.set(cur.mouthW * 0.95, sc, 1);

    // arms
    const waveSwing = Math.sin(t * 11) * 0.32 * cur.waveAmp;
    armR.rotation.z = armCur.rR + waveSwing;
    armR.position.z = armCur.zR;
    armL.rotation.z = armCur.rL;
    armL.position.z = armCur.zL;
    // idle arm swing
    const idleSwing = Math.sin(t * 1.7 * cur.slow) * 0.04 * motion;
    armR.rotation.z += idleSwing;
    armL.rotation.z -= idleSwing;

    // Reading book animation
const bookK = clamp(cur.book, 0, 1);

readBook.visible = bookK > 0.03;

readBook.scale.setScalar(0.4 + 0.6 * bookK);

readBook.position.y =
  -0.76 + Math.sin(t * 1.7) * 0.012 * motion;

const fp = (t % 3.6) / 0.7;

flip.visible = bookK > 0.8 && fp < 1;

if (flip.visible) {
  const e = fp * fp * (3 - 2 * fp);
  flip.rotation.y = -Math.PI * e * 0.97;
}

// Loading dots animation
const dotK = clamp(cur.dots, 0, 1);

loadDots.visible = dotK > 0.03;

dotMeshes.forEach((d, i) => {
  const ph = Math.sin(t * 5.5 - i * 0.8);

  d.position.y = Math.max(0, ph) * 0.2 * dotK;

  d.scale.setScalar(
    Math.max(0.001, dotK * (0.8 + 0.35 * Math.max(0, ph)))
  );
});

    // accessories
    bookmark.rotation.z = Math.sin(t * 1.4) * 0.05 + sway * 0.8 - stretch * 1.5;
    tail1.rotation.z = 0.12 + Math.sin(t * 2.2) * 0.09 * motion - stretch * 2;
    tail2.rotation.z = Math.sin(t * 2 + 1) * 0.08 * motion + stretch * 2;

    // "hello" dashes pulse while waving
    const dashK = clamp(cur.waveAmp, 0, 1);
    mDash.opacity = dashK * (0.55 + 0.45 * Math.sin(t * 11));
    dashes.forEach((d, i) => {
      d.visible = dashK > 0.03;
      d.scale.setScalar(0.85 + 0.25 * Math.sin(t * 11 - i * 0.9));
    });

    // orbit arcs drift slowly and glow a bit more when happy
    ringSpin += dt * cur.spin;

ringA.rotation.z = ringSpin * 0.45 * motion;
ringB.rotation.z = -ringSpin * 0.32 * motion + 2;

const spinGlow = 0.1 * clamp(cur.spin - 1, 0, 3);

mRing.opacity =
  0.6 + 0.3 * clamp(cur.sparkle, 0, 1) + spinGlow;

mRingSoft.opacity =
  0.4 + 0.3 * clamp(cur.sparkle, 0, 1) + spinGlow;


    // sparkles: four-point stars that always face the camera
    sparkles.forEach((s, i) => {
      s.a += dt * s.sp * 1.1;
      s.mesh.position.set(Math.cos(s.a) * s.r, s.y + Math.sin(t * 1.6 + s.a) * 0.1, Math.sin(s.a) * s.r * 0.6);
      s.mesh.quaternion.copy(camera.quaternion);
      s.mesh.rotateZ(Math.sin(t * 0.8 + i) * 0.35);
      const presence = s.ambient ? Math.max(cur.sparkle, 0.55) : cur.sparkle;
      const k = s.size * presence * (0.65 + 0.35 * Math.sin(t * 3.2 + s.a * 3));
      s.mesh.scale.set(k, k, k);
      s.mesh.visible = presence > 0.02;
    });

    // sweat drop
    mSweat.opacity = clamp(cur.sweat, 0, 1) * 0.9;
    const drip = (t * 0.45) % 1;
    sweat.position.set(-0.78, 0.7 - drip * 0.5, 0.62);

    // shadow follows the hop
    const h = clamp(root.position.y, 0, 0.6);
    shadow.scale.setScalar(1 - h * 0.45);
    shadow.material.opacity = 1 - h * 0.7;

    renderer.render(scene, camera);
  }
  frame();

  // wave hello on load
  if (intro && initialMood === 'idle') setTimeout(() => !disposed && react('wave', 2400), 450);

  function dispose() {
    disposed = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('keydown', onKey);
    renderer.domElement.removeEventListener('click', onClick);
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (m.map) m.map.dispose();
          if (m.emissiveMap) m.emissiveMap.dispose();
          m.dispose();
        });
      }
    });
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  return {
    setMood,
    startSpeaking,
    stopSpeaking,
    react,
    look,
    lookAtElement,
    poke,
    resize,
    dispose,
    get mood() {
      return effective;
    },
    moods: MOOD_NAMES,
  };
}