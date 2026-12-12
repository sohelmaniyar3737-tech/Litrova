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

export const MOOD_NAMES = ['idle', 'wave', 'happy', 'think', 'confused', 'shy', 'sleepy', 'surprised'];

// Litrova palette (sampled from the landing page + mascot art)
const COLORS = {
  canopy: 0x4e6b4f,
  forest: 0x2f4630,
  leaf: 0x5b7a56,
  leafLight: 0x8fa683,
  cream: 0xefe3c6,
  creamDeep: 0xcfc09a,
  creamLight: 0xf6efdd,
  brass: 0xc9ae72,
  brassLight: 0xe3d3a3,
  blush: 0xd99a86,
  iris: 0x7fa06f,
  pupil: 0x14210f,
  mouth: 0xc8554b,
  tongue: 0xe58a7b,
  ink: 0x3b3425,
  sweat: 0xbfd7e6,
};

// Arm poses for the RIGHT arm (the left arm mirrors them).
// rz = rotation around z (0 = pointing up, negative = swings out to the right), pz = how far forward the arm sits.
const ARM_POSES = {
  down: { rz: -2.75, pz: 0.3 },
  up: { rz: -0.55, pz: 0.3 },
  wave: { rz: -0.6, pz: 0.3 },
  hide: { rz: 1.1, pz: 0.8 },
  chin: { rz: 1.9, pz: 0.8 },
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
  surprised: {
    eye: 1.25, browY: 0.2, curve: 0, mouthOpen: 0.9, mouthW: 0.55, cheek: 0.25,
    armR: 'up', armL: 'up', follow: 0.6,
  },
};

const NUMERIC_KEYS = Object.keys(BASE).filter((k) => typeof BASE[k] === 'number');
const damp = THREE.MathUtils.damp;
const clamp = THREE.MathUtils.clamp;

function mood(name) {
  return { ...BASE, ...(MOODS[name] || MOODS.idle) };
}

// ---------- geometry helpers ----------

function leafGeometry(len = 1, wid = 0.3, depth = 0.06, bend = 0) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(wid, len * 0.25, wid * 0.9, len * 0.7, 0, len);
  s.bezierCurveTo(-wid * 0.9, len * 0.7, -wid, len * 0.25, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: depth * 0.35,
    bevelSegments: 2,
    curveSegments: 18,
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

function std(color, roughness = 0.55, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function rbox(w, h, d, r, seg = 4) {
  return new RoundedBoxGeometry(w, h, d, seg, r);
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

// ---------- the mascot ----------

export function createMascot(container, options = {}) {
  const {
    mood: initialMood = 'idle',
    followPointer = true,
    sleepAfter = 25000, // ms of no activity before dozing off (0 = never)
    intro = true, // wave hello on load
    onPoke = null, // called when the user clicks the mascot
    maxPixelRatio = 2,
  } = options;

  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = reduceMotion ? 0.3 : 1;

  // renderer / scene / camera
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'manipulation';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0.1, 9.2);
  camera.lookAt(0, -0.02, 0);

  scene.add(new THREE.HemisphereLight(0xe6eddc, 0x1a2418, 1.5));
  const key = new THREE.DirectionalLight(0xfff0d4, 2.6);
  key.position.set(2.5, 3.5, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xa8b49a, 1.6);
  rim.position.set(-4, 2, -3);
  scene.add(rim);

  // ----- build the character -----
  const root = new THREE.Group(); // bobbing / hopping
  const rig = new THREE.Group(); // head turn, tilt, lean, squash
  root.add(rig);
  scene.add(root);

  const mCover = std(COLORS.canopy, 0.5);
  const mForest = std(COLORS.forest, 0.6);
  const mLeaf = std(COLORS.leaf, 0.55);
  const mLeafLight = std(COLORS.leafLight, 0.55);
  const mCream = std(COLORS.cream, 0.7);
  const mCreamDeep = std(COLORS.creamDeep, 0.75);
  const mCreamLight = std(COLORS.creamLight, 0.75);
  const mBrass = std(COLORS.brass, 0.32, 0.65);
  const mInk = std(COLORS.ink, 0.6);
  const mWhite = std(0xffffff, 0.25);
  const mIris = std(COLORS.iris, 0.3);
  const mPupil = std(COLORS.pupil, 0.3);
  const mMouth = std(COLORS.mouth, 0.5);
  const mTongue = std(COLORS.tongue, 0.5);
  const mBlush = new THREE.MeshStandardMaterial({
    color: COLORS.blush, roughness: 0.9, transparent: true, opacity: 0.7, depthWrite: false,
  });
  const mSparkle = new THREE.MeshStandardMaterial({
    color: COLORS.brassLight, emissive: COLORS.brass, emissiveIntensity: 0.9, roughness: 0.3, transparent: true,
  });
  const mSweat = new THREE.MeshStandardMaterial({
    color: COLORS.sweat, roughness: 0.2, transparent: true, opacity: 0,
  });

  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // cover + spine + face panel
  add(rig, rbox(1.7, 1.9, 1.0, 0.18), mCover);
  const spine = new THREE.Group();
  spine.position.set(-0.85, 0, 0);
  rig.add(spine);
  add(spine, rbox(0.36, 1.96, 1.06, 0.13), mForest);
  add(spine, rbox(0.42, 0.1, 1.12, 0.04, 2), mBrass, 0, 0.5, 0);
  add(spine, rbox(0.42, 0.1, 1.12, 0.04, 2), mBrass, 0, -0.22, 0);
  add(rig, rbox(1.42, 1.5, 0.1, 0.05), mCream, 0.06, 0.02, 0.52);
  // brass corner trim, top right
  add(rig, rbox(0.34, 0.07, 0.07, 0.03, 2), mBrass, 0.66, 0.9, 0.52);
  add(rig, rbox(0.07, 0.34, 0.07, 0.03, 2), mBrass, 0.82, 0.76, 0.52);

  // pages peeking out of the top
  const pages = [
    [mCreamDeep, 0.0, 0.98, -0.05, 0.07, 1.34],
    [mCream, 0.04, 1.02, 0.0, -0.05, 1.3],
    [mCreamLight, 0.02, 1.06, 0.05, 0.1, 1.2],
  ];
  pages.forEach(([mat, x, y, z, rz, w]) => {
    const p = add(rig, rbox(w, 0.14, 0.84, 0.045, 2), mat, x, y, z);
    p.rotation.z = rz;
  });

  // bookmark leaf sprouting from the top-left
  const bookmark = new THREE.Group();
  bookmark.position.set(-0.62, 0.92, 0.05);
  rig.add(bookmark);
  const bmBack = add(bookmark, leafGeometry(1.15, 0.3, 0.07, 0.85), mLeaf);
  bmBack.rotation.z = 0.05;
  const bmFront = add(bookmark, leafGeometry(0.95, 0.2, 0.05, 0.85), mLeafLight, 0.03, 0, 0.05);
  bmFront.rotation.z = 0.05;

  // feet (page flaps) under the cover
  const flapL = add(rig, rbox(0.5, 0.34, 0.55, 0.1, 3), mCreamDeep, -0.4, -1.04, 0.05);
  flapL.rotation.z = 0.15;
  const flapR = add(rig, rbox(0.5, 0.34, 0.55, 0.1, 3), mCreamDeep, 0.42, -1.04, 0.05);
  flapR.rotation.z = -0.15;

  // face
  const face = new THREE.Group();
  face.position.set(0.06, 0, 0.56);
  rig.add(face);

  function makeEye(x) {
    const g = new THREE.Group();
    g.position.set(x, 0.18, 0);
    const white = add(g, new THREE.SphereGeometry(0.24, 32, 24), mWhite);
    white.scale.set(1, 1.2, 0.5);
    const look = new THREE.Group();
    look.position.z = 0.07;
    g.add(look);
    const iris = add(look, new THREE.SphereGeometry(0.17, 28, 20), mIris, 0, 0, 0.03);
    iris.scale.set(1, 1.05, 0.45);
    const pupil = add(look, new THREE.SphereGeometry(0.1, 24, 16), mPupil, 0, 0, 0.065);
    pupil.scale.set(1, 1.05, 0.4);
    add(look, new THREE.SphereGeometry(0.048, 16, 12), mWhite, -0.055, 0.075, 0.1);
    add(look, new THREE.SphereGeometry(0.025, 12, 10), mWhite, 0.06, -0.07, 0.1);
    face.add(g);
    return { group: g, look };
  }
  const eyeL = makeEye(-0.38);
  const eyeR = makeEye(0.38);

  const browL = add(face, rbox(0.32, 0.06, 0.06, 0.028, 2), mInk, -0.38, 0.52, 0.02);
  const browR = add(face, rbox(0.32, 0.06, 0.06, 0.028, 2), mInk, 0.38, 0.52, 0.02);

  // sprout on the forehead
  const sprout = new THREE.Group();
  sprout.position.set(0, 0.66, 0.03);
  face.add(sprout);
  const sl = add(sprout, leafGeometry(0.2, 0.07, 0.03), mForest);
  sl.rotation.z = 0.85;
  const sr = add(sprout, leafGeometry(0.2, 0.07, 0.03), mLeaf);
  sr.rotation.z = -0.85;

  const cheekL = add(face, new THREE.SphereGeometry(0.13, 20, 14), mBlush, -0.6, -0.14, 0.0);
  cheekL.scale.set(1.1, 0.7, 0.18);
  const cheekR = add(face, new THREE.SphereGeometry(0.13, 20, 14), mBlush, 0.6, -0.14, 0.0);
  cheekR.scale.set(1.1, 0.7, 0.18);

  // mouth: a smile/frown arc + an open mouth that grows
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.28, 0.02);
  face.add(mouth);
  const smile = add(mouth, new THREE.TorusGeometry(0.17, 0.028, 10, 28, Math.PI), mInk, 0, 0.0, 0);
  smile.rotation.z = Math.PI;
  mMouth.side = THREE.DoubleSide;
  // "O" mouth (surprised, confused) and "D" mouth (happy, wave): a flat half-ellipse
  const mouthO = add(mouth, new THREE.SphereGeometry(1, 28, 20), mMouth, 0, -0.04, 0);
  const mouthD = add(mouth, new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mMouth, 0, 0.0, 0);
  const tongue = add(mouth, new THREE.SphereGeometry(1, 20, 14), mTongue, 0, -0.09, 0.012);

  // scarf, medallion and tails
  add(rig, rbox(1.92, 0.34, 1.16, 0.13), mForest, 0, -0.76, 0);
  add(rig, rbox(1.94, 0.05, 1.18, 0.02, 2), mBrass, 0, -0.91, 0);
  const medallion = new THREE.Group();
  medallion.position.set(0.42, -0.76, 0.6);
  rig.add(medallion);
  const mCyl = add(medallion, new THREE.CylinderGeometry(0.18, 0.18, 0.06, 36), mBrass);
  mCyl.rotation.x = Math.PI / 2;
  const mIn = add(medallion, new THREE.CylinderGeometry(0.13, 0.13, 0.05, 32), std(COLORS.brassLight, 0.35, 0.4), 0, 0, 0.012);
  mIn.rotation.x = Math.PI / 2;
  const ml1 = add(medallion, leafGeometry(0.13, 0.05, 0.02), mForest, 0, -0.07, 0.04);
  ml1.rotation.z = 0.7;
  const ml2 = add(medallion, leafGeometry(0.13, 0.05, 0.02), mForest, 0, -0.07, 0.04);
  ml2.rotation.z = -0.7;

  const tail1 = new THREE.Group();
  tail1.position.set(-0.7, -0.8, 0.58);
  rig.add(tail1);
  add(tail1, rbox(0.32, 0.66, 0.06, 0.04, 2), mForest, 0, -0.33, 0);
  add(tail1, rbox(0.34, 0.05, 0.075, 0.02, 2), mBrass, 0, -0.66, 0);

  const tail2 = new THREE.Group();
  tail2.position.set(0.42, -0.92, 0.6);
  rig.add(tail2);
  const t2 = add(tail2, leafGeometry(0.55, 0.19, 0.05), mLeaf);
  t2.rotation.z = Math.PI;

  // arms
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.95, -0.1, 0.3);
    rig.add(pivot);
    add(pivot, new THREE.CapsuleGeometry(0.12, 0.36, 6, 14), mCream, 0, 0.3, 0);
    add(pivot, new THREE.SphereGeometry(0.16, 20, 16), mCream, 0, 0.64, 0);
    return pivot;
  }
  const armR = makeArm(1);
  const armL = makeArm(-1);

  // sparkles orbiting the mascot (happy)
  const sparkles = [];
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), mSparkle);
    s.scale.set(0.7, 1.4, 0.7);
    sparkles.push({ mesh: s, a: (i / 7) * Math.PI * 2, r: 1.35 + (i % 3) * 0.18, y: -0.4 + (i % 4) * 0.5, sp: 0.8 + (i % 3) * 0.3 });
    root.add(s);
  }

  // sweat drop (confused)
  const sweat = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), mSweat);
  sweat.scale.set(1, 1.4, 0.7);
  rig.add(sweat);

  // soft ground shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 2.4),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -1.38, 0);
  scene.add(shadow);

  // ----- state -----
  const cur = mood('idle'); // animated values
  let target = mood(initialMood);
  let baseMood = initialMood;
  let tempMood = null;
  let tempUntil = 0;
  let effective = initialMood;
  let moodTime = 0;
  let jump = 0;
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
      if (!tempMood && baseMood === 'idle') react('surprised', 700);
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
    baseMood = name;
    wake();
    applyEffective();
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

    // arms
    const pR = ARM_POSES[target.armR];
    const pL = ARM_POSES[target.armL];
    armCur.rR = damp(armCur.rR, pR.rz, 10, dt);
    armCur.zR = damp(armCur.zR, pR.pz, 10, dt);
    armCur.rL = damp(armCur.rL, -pL.rz, 10, dt);
    armCur.zL = damp(armCur.zL, pL.pz, 10, dt);

    // gaze
    const src = manualLook || pointer;
    const gx = src.x * cur.follow + cur.lookX;
    const gy = src.y * cur.follow + cur.lookY;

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
    const stretch = clamp(vy * 0.012, -0.08, 0.08);
    rig.scale.set(1 - stretch * 0.6, 1 + stretch, 1 - stretch * 0.6);

    const shakeEnv = Math.exp(-moodTime * 1.6);
    const shakeAng = Math.sin(moodTime * 26) * 0.38 * shakeEnv * cur.shake * motion;
    const sway = Math.sin(t * 1.3 * cur.slow) * 0.07 * cur.sway * motion;

    rig.rotation.y = gx * 0.32 + shakeAng;
    rig.rotation.x = -gy * 0.2 + cur.lean;
    rig.rotation.z = cur.tilt + sway;
    root.position.x = Math.sin(t * 0.9 * cur.slow) * 0.02 * motion;

    // eyes
    const lid = Math.max(0.04, cur.eye * blink);
    [eyeL, eyeR].forEach((e) => {
      e.group.scale.set(1 + Math.max(0, cur.eye - 1) * 0.15, lid, 1);
      e.look.position.x = clamp(gx, -1, 1) * 0.075;
      e.look.position.y = clamp(gy, -1, 1) * 0.06;
    });

    // brows
    browL.position.y = 0.52 + cur.browY + cur.browAsym;
    browR.position.y = 0.52 + cur.browY - cur.browAsym;
    browL.rotation.z = -cur.browTilt;
    browR.rotation.z = cur.browTilt;

    // cheeks
    mBlush.opacity = clamp(cur.cheek, 0, 1) * 0.85;

    // mouth
    const open = clamp(cur.mouthOpen, 0, 1.2);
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

    // accessories
    bookmark.rotation.z = Math.sin(t * 1.4) * 0.05 + sway * 0.8 - stretch * 1.5;
    tail1.rotation.z = 0.12 + Math.sin(t * 2.2) * 0.09 * motion - stretch * 2;
    tail2.rotation.z = Math.sin(t * 2 + 1) * 0.08 * motion + stretch * 2;

    // sparkles
    sparkles.forEach((s) => {
      s.a += dt * s.sp * 1.2;
      s.mesh.position.set(Math.cos(s.a) * s.r, s.y + Math.sin(t * 2 + s.a) * 0.1, Math.sin(s.a) * s.r * 0.6);
      s.mesh.rotation.y += dt * 2;
      const k = cur.sparkle * (0.6 + 0.4 * Math.sin(t * 5 + s.a * 3));
      s.mesh.scale.set(0.7 * k, 1.4 * k, 0.7 * k);
      s.mesh.visible = cur.sparkle > 0.02;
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
          m.dispose();
        });
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
  }

  return {
    setMood,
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
