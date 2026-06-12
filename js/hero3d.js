/* ============================================================
   SOMA — hero: real-time 3D robotic hand
   Ivory ceramic shell, graphite joints, ultramarine sensor hub.
   Tracks the cursor (rotation + drift + reach), breathes at idle,
   closes into a fist as the hero scrolls away.

   Bridge to main.js (classic script) via globals:
     window.__somaHeroScroll  — scroll progress in  (set by ScrollTrigger)
     window.__somaHeroWrist   — fingertip screen px out (read by HUD label)
   Falls back to the 2D canvas hand if WebGL is unavailable.
   ============================================================ */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const canvas = document.getElementById('hero-canvas');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function fallback2D() {
  if (window.SomaParticles && window.SomaParticles.initHero) {
    const api = window.SomaParticles.initHero(canvas);
    if (reduceMotion) { api.renderOnce(); return; }
    api.start();
    (function bridge() {
      api.setScroll(window.__somaHeroScroll || 0);
      window.__somaHeroWrist = api.wrist();
      requestAnimationFrame(bridge);
    })();
  }
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  fallback2D();
  throw e;
}

renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
camera.position.set(0, 0, 20);

/* studio lighting: neutral room reflections + warm key + cool rim */
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const key = new THREE.DirectionalLight(0xfcfaf4, 1.6);
key.position.set(-6, 9, 10);
scene.add(key);
const rim = new THREE.DirectionalLight(0xb9c4ff, 0.9);
rim.position.set(9, 3, -7);
scene.add(rim);
scene.add(new THREE.AmbientLight(0xf1f0ec, 0.35));

/* materials */
const ivory = new THREE.MeshPhysicalMaterial({
  color: 0xf4f3ef, roughness: 0.34, metalness: 0.05,
  clearcoat: 0.65, clearcoatRoughness: 0.25
});
const graphite = new THREE.MeshStandardMaterial({
  color: 0x232220, roughness: 0.42, metalness: 0.75
});
const accentMat = new THREE.MeshStandardMaterial({
  color: 0x2b3fd8, emissive: 0x2b3fd8, emissiveIntensity: 0.65,
  roughness: 0.3, metalness: 0.2
});

/* ============ hand construction ============ */

const hand = new THREE.Group();
scene.add(hand);

function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(len - r * 2, 0.05), 6, 18), mat);
  return m;
}

function hingePin(r) {
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, r * 2.5, 20), graphite);
  pin.rotation.z = Math.PI / 2;
  return pin;
}

/* palm */
const palm = new THREE.Mesh(new RoundedBoxGeometry(5.4, 6.4, 2.15, 6, 1.0), ivory);
hand.add(palm);

/* graphite back-plate inset with the sensor hub */
const plate = new THREE.Mesh(new RoundedBoxGeometry(3.9, 4.6, 0.5, 5, 0.24), graphite);
plate.position.set(0, -0.15, 1.05);
hand.add(plate);
const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.10, 14, 40), ivory);
hubRing.position.set(0, 0.1, 1.36);
hand.add(hubRing);
const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 26), accentMat);
hub.rotation.x = Math.PI / 2;
hub.position.set(0, 0.1, 1.36);
hand.add(hub);

/* wrist + forearm, running off the bottom of frame */
const wristJoint = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 1.0, 28), graphite);
wristJoint.position.set(0, -3.85, 0);
hand.add(wristJoint);
const forearm = capsule(1.42, 7.5, ivory);
forearm.position.set(0, -8.0, 0);
hand.add(forearm);
const forearmSeam = new THREE.Mesh(new THREE.CylinderGeometry(1.46, 1.46, 0.18, 28), graphite);
forearmSeam.position.set(0, -5.6, 0);
hand.add(forearmSeam);

/* fingers — hierarchy of joint groups so curls cascade naturally.
   +Y along the finger, curl rotates around -X (tips fold toward the palm,
   which faces away from the camera's resting 3/4 view). */
const FINGERS = [
  { x: -1.95, y: 3.0, r: 0.56, len: 2.55, splay:  0.07, curlMul: 0.80 }, // index
  { x: -0.66, y: 3.2, r: 0.60, len: 2.85, splay:  0.02, curlMul: 1.00 },
  { x:  0.66, y: 3.15, r: 0.57, len: 2.65, splay: -0.03, curlMul: 1.05 },
  { x:  1.95, y: 2.95, r: 0.48, len: 2.0,  splay: -0.09, curlMul: 1.10 }  // pinky
];
const fingerJoints = [];   // [ [j0,j1,j2], ... ] rotation drivers
const fingerTips = [];

FINGERS.forEach(f => {
  const joints = [];
  let parent = hand;
  let attach = new THREE.Vector3(f.x, f.y, 0);
  for (let s = 0; s < 3; s++) {
    const segLen = f.len * [1, 0.72, 0.55][s];
    const segR = f.r * [1, 0.88, 0.78][s];
    const joint = new THREE.Group();
    joint.position.copy(attach);
    if (s === 0) joint.rotation.z = f.splay;
    parent.add(joint);

    const ph = capsule(segR, segLen, ivory);
    ph.position.y = segLen / 2;
    joint.add(ph);

    const pin = hingePin(segR);
    joint.add(pin);

    if (s === 2) {
      const tipPad = new THREE.Mesh(new THREE.SphereGeometry(segR * 0.5, 16, 16), graphite);
      tipPad.position.set(0, segLen - segR * 0.25, -segR * 0.35);
      joint.add(tipPad);
      const tip = new THREE.Object3D();
      tip.position.y = segLen;
      joint.add(tip);
      fingerTips.push(tip);
    }

    joints.push(joint);
    parent = joint;
    attach = new THREE.Vector3(0, segLen, 0);
  }
  fingerJoints.push(joints);
});

/* thumb — two segments on a ball mount at the palm edge */
const thumbRoot = new THREE.Group();
thumbRoot.position.set(-2.6, -0.4, -0.25);
const THUMB_REST = { x: 0.15, y: 0.55, z: 1.0 };
thumbRoot.rotation.set(THUMB_REST.x, THUMB_REST.y, THUMB_REST.z);
hand.add(thumbRoot);
const thumbBall = new THREE.Mesh(new THREE.SphereGeometry(0.78, 22, 22), graphite);
thumbRoot.add(thumbBall);
const thumbJoints = [];
{
  let parent = thumbRoot;
  let attach = new THREE.Vector3(0, 0.4, 0);
  [2.3, 1.7].forEach((len, s) => {
    const joint = new THREE.Group();
    joint.position.copy(attach);
    parent.add(joint);
    const ph = capsule(0.64 * (1 - s * 0.12), len, ivory);
    ph.position.y = len / 2;
    joint.add(ph);
    if (s === 1) joint.add(hingePin(0.6));
    thumbJoints.push(joint);
    parent = joint;
    attach = new THREE.Vector3(0, len, 0);
  });
}

/* knuckle guard — a slim graphite bar across the knuckle line */
const guard = new THREE.Mesh(new RoundedBoxGeometry(4.5, 0.5, 1.5, 4, 0.22), graphite);
guard.position.set(0, 2.95, 0.15);
hand.add(guard);

/* ambient mocap dots — sparse drifting points behind the hand */
const DOTN = 90;
const dotGeo = new THREE.BufferGeometry();
const dotPos = new Float32Array(DOTN * 3);
const dotVel = new Float32Array(DOTN * 3);
for (let i = 0; i < DOTN; i++) {
  dotPos[i * 3] = (Math.random() - 0.5) * 36;
  dotPos[i * 3 + 1] = (Math.random() - 0.5) * 20;
  dotPos[i * 3 + 2] = -6 - Math.random() * 10;
  dotVel[i * 3] = (Math.random() - 0.5) * 0.008;
  dotVel[i * 3 + 1] = (Math.random() - 0.5) * 0.008;
}
dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3));
const dotTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#1A1916';
  g.beginPath(); g.arc(16, 16, 7, 0, Math.PI * 2); g.fill();
  return new THREE.CanvasTexture(c);
})();
const dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({
  size: 0.14, map: dotTex, transparent: true, opacity: 0.5,
  alphaTest: 0.1, sizeAttenuation: true
}));
scene.add(dots);

/* ============ pose + interaction ============ */

const BASE = { rotX: 0.16, rotY: 0.5, rotZ: -0.06, x: 3.4, y: -0.3, scale: 0.55 };
const pose = { rotX: BASE.rotX, rotY: BASE.rotY, x: BASE.x, y: BASE.y };
const mouse = { x: null, y: null, at: -1e9 };
let curl = 0.16;
let clock = 0;
let W = 0, H = 0;

function layout() {
  W = canvas.clientWidth || canvas.parentElement.clientWidth;
  H = canvas.clientHeight || canvas.parentElement.clientHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  if (W < 700) {
    BASE.x = 1.5; BASE.y = -3.6; BASE.scale = 0.34;
    BASE.roamX = 0.9; BASE.roamY = 0.8;
  } else if (W < 1100) {
    BASE.x = 2.4; BASE.y = -0.8; BASE.scale = 0.48;
    BASE.roamX = 2.6; BASE.roamY = 1.8;
  } else {
    BASE.x = 3.4; BASE.y = -0.3; BASE.scale = 0.55;
    BASE.roamX = 4.6; BASE.roamY = 2.6;
  }
  hand.scale.setScalar(BASE.scale);
}
layout();
window.addEventListener('resize', layout);

window.addEventListener('pointermove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = clock;
}, { passive: true });

/* click → grab: snap closed, hold a beat, ease open */
let grabAt = -1e9;
window.addEventListener('pointerdown', e => {
  if (e.target.closest('a, button')) return;
  if ((window.__somaHeroScroll || 0) > 0.85) return;   // hand already gone
  grabAt = clock;
  mouse.at = clock;                                     // stay in live mode
}, { passive: true });

function grabEnv(dt) {
  if (dt < 0) return 0;
  if (dt < 0.13) return easeOutCubicLocal(dt / 0.13);   // fast close
  if (dt < 0.5) return 1;                               // hold
  if (dt < 1.1) return 1 - easeInOutLocal((dt - 0.5) / 0.6); // ease open
  return 0;
}
function easeOutCubicLocal(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOutLocal(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

const tipWorld = new THREE.Vector3();

function setPose(t) {
  const scrollP = window.__somaHeroScroll || 0;
  const live = mouse.x !== null && clock - mouse.at < 5;

  /* normalized pointer, idle sway otherwise */
  let nx, ny;
  if (live) {
    const rect = canvas.getBoundingClientRect();
    nx = ((mouse.x - rect.left) / W - 0.5) * 2;
    ny = ((mouse.y - rect.top) / H - 0.5) * 2;
  } else {
    nx = Math.sin(t * 0.32) * 0.55;
    ny = Math.sin(t * 0.21 + 1.3) * 0.4;
  }

  /* the hand turns and roams a wide patch of the hero with the pointer */
  const targetRotY = BASE.rotY + nx * 0.58;
  const targetRotX = BASE.rotX + ny * 0.38;
  const targetX = BASE.x + nx * (BASE.roamX || 4.6);
  const targetY = BASE.y - ny * (BASE.roamY || 2.6) + Math.sin(t * 0.9) * 0.18 - scrollP * 9;

  pose.rotY += (targetRotY - pose.rotY) * 0.055;
  pose.rotX += (targetRotX - pose.rotX) * 0.055;
  pose.x += (targetX - pose.x) * 0.06;
  pose.y += (targetY - pose.y) * 0.06;

  hand.rotation.set(pose.rotX, pose.rotY, BASE.rotZ + Math.sin(t * 0.4) * 0.03 + scrollP * 0.35);
  hand.position.set(pose.x, pose.y, 0);

  /* master curl: open alert when tracking, soft breathe at idle,
     fist as the hero scrolls out */
  let curlT = live ? 0.10 : 0.18 + 0.06 * Math.sin(t * 1.0);
  curlT = Math.min(curlT + scrollP * 1.05, 1);
  curl += (curlT - curl) * 0.06;

  /* click-grab envelope rides on top of the smoothed curl so the
     snap stays snappy; it also flexes the wrist and dips the hand */
  if (typeof window.__somaHeroDebugCurl === 'number') curl = window.__somaHeroDebugCurl;
  const grab = grabEnv(t - grabAt);
  const curlEff = Math.min(curl + grab * (1 - curl) * 0.97, 1);
  hand.rotation.x += grab * 0.12;
  hand.position.y -= grab * 0.5;

  /* idle finger ripple (suppressed mid-grab) */
  const rippleOn = (live ? 0 : Math.max(0, Math.sin(t * 0.55)) * 0.5) * (1 - grab);

  fingerJoints.forEach((joints, fi) => {
    const mul = FINGERS[fi].curlMul;
    const wave = rippleOn * Math.max(0, Math.sin(t * 2.4 - fi * 0.6)) * 0.28;
    const c = Math.min(curlEff * mul + wave, 1);
    joints[0].rotation.x = -(c * 1.15 + 0.04);
    joints[1].rotation.x = -(c * 1.35);
    joints[2].rotation.x = -(c * 0.95);
  });
  /* thumb: the root adducts across the palm while both segments fold,
     so a grab visibly closes the thumb over the fingers */
  thumbRoot.rotation.set(
    THUMB_REST.x + curlEff * 0.35,
    THUMB_REST.y - curlEff * 0.45,
    THUMB_REST.z + curlEff * 0.6
  );
  thumbJoints[0].rotation.x = -(curlEff * 0.95 + 0.05);
  thumbJoints[1].rotation.x = -(curlEff * 1.15);

  /* dots drift */
  const arr = dotGeo.attributes.position.array;
  for (let i = 0; i < DOTN; i++) {
    arr[i * 3] += dotVel[i * 3];
    arr[i * 3 + 1] += dotVel[i * 3 + 1];
    if (arr[i * 3] > 20) arr[i * 3] = -20; if (arr[i * 3] < -20) arr[i * 3] = 20;
    if (arr[i * 3 + 1] > 11) arr[i * 3 + 1] = -11; if (arr[i * 3 + 1] < -11) arr[i * 3 + 1] = 11;
  }
  dotGeo.attributes.position.needsUpdate = true;

  /* publish the index fingertip in screen px for the HUD label */
  fingerTips[0].getWorldPosition(tipWorld);
  tipWorld.project(camera);
  window.__somaHeroWrist = {
    x: (tipWorld.x * 0.5 + 0.5) * W,
    y: (-tipWorld.y * 0.5 + 0.5) * H
  };
}

/* ============ loop ============ */

if (reduceMotion) {
  setPose(2);
  curl = 0.18;
  setPose(2);
  renderer.render(scene, camera);
} else {
  let running = true;
  const io = new IntersectionObserver(entries => {
    running = entries[0].isIntersecting;
  }, { threshold: 0 });
  io.observe(canvas);

  renderer.setAnimationLoop(() => {
    if (!running) return;
    clock += 1 / 60;
    setPose(clock);
    renderer.render(scene, camera);
  });
}
