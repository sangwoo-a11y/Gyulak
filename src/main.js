import * as THREE from '../vendor/three.module.min.js';
import { rng, makeFlesh, bruise } from './shape.js';
import { Peel } from './peel.js';
import { Pith } from './pith.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

const KINDS = [
  { name: '노지 감귤', squash: 0.82, skin: '#f0801a', flesh: '#f47a10', pale: '#ffc070', strength: 1.1, density: 4 },
  { name: '타이벡 감귤', squash: 0.78, skin: '#ee6a12', flesh: '#f0640c', pale: '#ffae5e', strength: 0.92, density: 5 },
  { name: '한라봉', squash: 0.95, skin: '#f39a26', flesh: '#f78f1c', pale: '#ffd083', strength: 0.8, density: 6 },
];
const CENTER_Y = 0.98;
const $ = (id) => document.getElementById(id);
const canvas = $('view');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a1710');
scene.fog = new THREE.Fog('#2a1710', 9, 20);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
scene.add(new THREE.HemisphereLight('#ffe6c4', '#7a3e1c', 1.3));
const lamp = new THREE.DirectionalLight('#ffe2b8', 3);
lamp.position.set(-3, 6, 3);
lamp.castShadow = true;
lamp.shadow.mapSize.set(2048, 2048);
Object.assign(lamp.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 1, far: 14 });
lamp.shadow.normalBias = 0.02;
lamp.shadow.radius = 5;
scene.add(lamp);
const moon = new THREE.DirectionalLight('#9dbcff', 0.7);
moon.position.set(4, 3, -4);
scene.add(moon);

function woodTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const random = rng(7);
  for (let p = 0; p < 4; p++) {
    g.fillStyle = ['#6b4a35', '#71503b', '#644430', '#6e4c37'][p];
    g.fillRect(0, p * 256, 1024, 256);
    for (let i = 0; i < 70; i++) {
      const y = p * 256 + random() * 256, a = random() * 6, h = 2 + random() * 7;
      g.strokeStyle = `rgba(50,22,8,${0.05 + random() * 0.14})`;
      g.lineWidth = 0.6 + random() * 2;
      g.beginPath();
      for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin((x / 1024) * Math.PI * 2 + a) * h);
      g.stroke();
    }
    g.fillStyle = 'rgba(30,12,4,.6)';
    g.fillRect(0, p * 256, 1024, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  t.anisotropy = 8;
  return t;
}
const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.65 }));
table.rotation.x = -Math.PI / 2;
table.receiveShadow = true;
scene.add(table);

// 과즙
const DROPS = 60;
const drops = [];
const juice = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffab3d', roughness: 0.15 }), DROPS);
juice.frustumCulled = false;
scene.add(juice);

const fruit = new THREE.Group(); // 알맹이 + 귤락 좌표계
fruit.position.y = CENTER_Y;
scene.add(fruit);
const shell = new THREE.Group(); // 껍질은 세로축으로만 돈다
shell.position.y = CENTER_Y;
scene.add(shell);

let round = 0;
let game = null;
let input = null; // { id, mode: 'spin' | 'peel' | 'pith', ... }
let hover = null;
const spin = new THREE.Vector2();
const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function start() {
  if (game) {
    shell.remove(game.peel.group); fruit.remove(game.flesh); scene.remove(game.pith.mesh);
    game.peel.dispose(); game.pith.dispose(); game.flesh.geometry.dispose(); game.flesh.material.dispose();
  }
  const kind = KINDS[round % KINDS.length];
  const random = rng(20261225 + round * 977);
  fruit.quaternion.identity();
  shell.rotation.y = 0;
  spin.set(0, 0);
  hover = null;
  input = null;
  game = {
    kind, phase: 'peel', flesh: makeFlesh(kind), peel: new Peel(kind, random, CENTER_Y), pith: new Pith(kind, random),
    longest: 0, snaps: 0, bursts: 0, began: 0, tilt: 0, tornSound: 0,
  };
  fruit.add(game.flesh);
  shell.add(game.peel.group);
  scene.add(game.pith.mesh);
  game.pith.mesh.visible = false;
  $('name').textContent = kind.name;
  $('hint').textContent = '껍질을 잡고 끌어내려 벗기세요. 빈 곳을 끌면 귤이 돌아가요.';
  $('hud').hidden = $('finish').hidden = $('result').hidden = true;
  updateHud();
}

function toPith() {
  game.phase = 'pith';
  game.began = performance.now();
  game.tilt = 0.75; // 꼭지 쪽이 보이게 기울인다
  $('hint').textContent = '귤락 끝을 잡고 천천히 당기세요. 결을 따라 접어 넘기면 길게 떨어져요.';
  $('hud').hidden = false;
}

function finish() {
  if (game.phase !== 'pith') return;
  release();
  game.phase = 'done';
  const clean = Math.round(game.pith.clean * 100);
  const cm = game.longest;
  const score = clean - game.bursts * 6 - game.snaps * 0.7 + Math.min(cm, 12);
  const [title, text] = score > 98 ? ['귤락의 장인', '이 귤은 아까워서 못 먹겠어요.']
    : score > 85 ? ['아주 말끔해요', '한입에 넣기 딱 좋은 귤이에요.']
    : score > 68 ? ['제법인데요', '조금 남은 귤락은 몸에 좋대요.']
    : ['그래도 귤은 맛있어요', '다음 귤은 조금 더 천천히 당겨 보세요.'];
  let best = Number(localStorage.getItem('gyulak.longest')) || 0;
  if (cm > best) { best = cm; localStorage.setItem('gyulak.longest', String(cm)); }
  const sec = Math.round((performance.now() - game.began) / 1000);
  $('verdict').textContent = title;
  $('comment').textContent = text;
  $('stats').innerHTML = [['깨끗함', `${clean}%`], ['가장 긴 귤락', `${cm.toFixed(1)}cm`], ['최고 기록', `${best.toFixed(1)}cm`],
    ['끊어짐', `${game.snaps}번`], ['터진 과육', `${game.bursts}곳`], ['시간', `${Math.floor(sec / 60)}분 ${sec % 60}초`]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('hud').hidden = true;
  $('hint').textContent = '';
  $('result').hidden = false;
  $('next').focus({ preventScroll: true });
  sfx.done();
}

function updateHud() {
  $('clean').textContent = `${Math.floor(game.pith.clean * 100)}%`;
  $('long').textContent = `${game.longest.toFixed(1)}cm`;
  $('snaps').textContent = game.snaps;
  $('finish').hidden = game.pith.clean < 0.7;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 1100);
}

function setPointer(e) {
  pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(pointer, camera);
}

const _v = new THREE.Vector3(), _n = new THREE.Vector3();
function pickPith(x, y, radius) {
  let best = null, bestD = radius;
  for (const n of game.pith.nodes) {
    if (n.gone || !n.edges.some((e) => e.alive)) continue;
    _v.copy(n.p).applyMatrix4(fruit.matrixWorld);
    _n.copy(n.p).applyQuaternion(fruit.quaternion).normalize();
    if (_n.dot(_v.clone().sub(camera.position).normalize()) > -0.12) continue; // 뒷면
    _v.project(camera);
    let d = Math.hypot(((_v.x + 1) / 2) * innerWidth - x, ((1 - _v.y) / 2) * innerHeight - y);
    if (n.edges.filter((e) => e.alive).length === 1 || !n.attached) d *= 0.6; // 끝을 잡기 쉽게
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

canvas.addEventListener('pointerdown', (e) => {
  if (input || e.button > 0) return;
  unlock();
  setPointer(e);
  canvas.setPointerCapture(e.pointerId);
  input = { id: e.pointerId, mode: 'spin', x: e.clientX, y: e.clientY };
  if (game.phase === 'peel') {
    const hit = ray.intersectObjects(game.peel.petals.map((p) => p.mesh), false)[0];
    const petal = hit?.object.userData.petal;
    if (petal && !petal.done) Object.assign(input, { mode: 'peel', petal, from: petal.target, sx: e.clientX, sy: e.clientY });
  } else if (game.phase === 'pith') {
    const node = pickPith(e.clientX, e.clientY, e.pointerType === 'touch' ? 38 : 26);
    if (node) {
      const at = node.p.clone().applyMatrix4(fruit.matrixWorld);
      const normal = camera.getWorldDirection(new THREE.Vector3()).negate();
      Object.assign(input, { mode: 'pith', at, normal, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, at), target: node.p.clone(), offset: null });
      game.tilt = 0;
      game.pith.grab(node);
      input.offset = at.clone().sub(ray.ray.intersectPlane(input.plane, new THREE.Vector3()));
      sfx.pop(0.2);
      $('grip').classList.add('on');
      moveGrip(e);
    }
  }
  canvas.classList.toggle('hold', input.mode === 'pith');
});

function moveGrip(e) { $('grip').style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }

canvas.addEventListener('pointermove', (e) => {
  if (!input) {
    if (game.phase === 'pith' && e.pointerType !== 'touch') {
      hover = pickPith(e.clientX, e.clientY, 26);
      canvas.classList.toggle('near', !!hover);
    }
    return;
  }
  if (e.pointerId !== input.id) return;
  setPointer(e);
  if (input.mode === 'spin') {
    const k = 0.0062;
    spin.set((e.clientX - input.x) * k, (e.clientY - input.y) * k);
    rotate(spin.x, spin.y);
  } else if (input.mode === 'peel') {
    const d = Math.hypot(e.clientX - input.sx, e.clientY - input.sy) / (Math.min(innerWidth, innerHeight) * 0.42);
    input.petal.target = Math.max(input.petal.target, Math.min(1, input.from + d));
  } else {
    const p = ray.ray.intersectPlane(input.plane, new THREE.Vector3());
    if (p) {
      p.add(input.offset);
      // 멀리 끌수록 카메라 쪽으로 들어 올려 표면에서 떼어낸다.
      p.addScaledVector(input.normal, Math.min(0.55, p.distanceTo(input.at) * 0.6));
      p.y = Math.max(0.1, p.y);
      input.target.copy(fruit.worldToLocal(p));
    }
    moveGrip(e);
  }
  input.x = e.clientX;
  input.y = e.clientY;
});

function rotate(dx, dy) {
  if (game.phase === 'peel') { shell.rotation.y += dx; fruit.rotation.y = shell.rotation.y; return; }
  game.tilt = 0;
  const q = new THREE.Quaternion();
  fruit.quaternion.premultiply(q.setFromAxisAngle(_v.set(0, 1, 0), dx)).premultiply(q.setFromAxisAngle(_v.set(1, 0, 0), dy)).normalize();
}

function release() {
  if (input?.mode === 'pith') game.pith.drop(fruit.matrixWorld);
  if (input && input.mode !== 'spin') spin.set(0, 0);
  input = null;
  $('grip').classList.remove('on');
  canvas.classList.remove('hold');
}
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => { if (input && e.pointerId === input.id) release(); });

let zoom = 1;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom = THREE.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.0008), 0.62, 1.25);
  resize();
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

$('finish').onclick = finish;
$('next').onclick = () => { round++; start(); };
const paintMute = () => { $('mute').textContent = isMuted() ? '소리 켜기' : '소리 끄기'; };
$('mute').onclick = () => { unlock(); setMuted(!isMuted()); paintMute(); };
paintMute();

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  const dist = Math.max(6.2, 5.2 / camera.aspect) * zoom;
  camera.position.set(0, 0.85 + dist * 0.66, dist * 0.75);
  camera.lookAt(0, 0.85, 0);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function splash(at) {
  for (let i = 0; i < 14; i++) {
    const dir = at.clone().sub(fruit.position).normalize();
    dir.x += (Math.random() - 0.5) * 1.2; dir.y += Math.random() * 0.9; dir.z += (Math.random() - 0.5) * 1.2;
    drops.push({ p: at.clone(), v: dir.multiplyScalar(0.8 + Math.random() * 1.4), r: 0.012 + Math.random() * 0.022, life: 1.4 });
  }
  while (drops.length > DROPS) drops.shift();
}

const _m = new THREE.Matrix4();
function drawJuice(dt) {
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.life -= dt;
    if (d.life <= 0) { drops.splice(i, 1); continue; }
    if (d.p.y > 0.02) { d.v.y -= 6 * dt; d.p.addScaledVector(d.v, dt); }
  }
  for (let i = 0; i < DROPS; i++) {
    const d = drops[i];
    if (d) { const r = d.r * Math.min(1, d.life * 3); _m.makeScale(r, r, r).setPosition(d.p); } else _m.makeScale(0, 0, 0);
    juice.setMatrixAt(i, _m);
  }
  juice.instanceMatrix.needsUpdate = true;
}

function handle(ev) {
  if (ev.type === 'pop') return sfx.pop(ev.k);
  if (ev.type === 'snap') {
    game.snaps++;
    sfx.snap();
    navigator.vibrate?.(18);
    if (ev.hard) {
      game.bursts++;
      bruise(game.flesh, ev.at);
      splash(ev.at.clone().applyMatrix4(fruit.matrixWorld));
      sfx.squish();
      toast('앗, 과육이 터졌어요');
    }
  } else if (ev.type === 'free') {
    if (ev.length > game.longest) game.longest = ev.length;
    if (ev.length > 1) sfx.free(ev.length);
    if (ev.length >= 4) toast(`${ev.length.toFixed(1)}cm!`);
  }
  updateHud();
}

const STEP = 1 / 120;
let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game.phase === 'peel') {
    const torn = game.peel.update(dt);
    game.tornSound += torn;
    if (game.tornSound > 0.035) { game.tornSound = 0; sfx.tear(); }
    if (torn) game.pith.mesh.visible = true;
    if (game.peel.finished) { release(); toPith(); }
  }
  if (!input) {
    if (spin.lengthSq() > 1e-7) { rotate(spin.x, spin.y); spin.multiplyScalar(Math.exp(-dt * 5)); }
    if (game.phase === 'done') fruit.rotateOnWorldAxis(_v.set(0, 1, 0), dt * 0.4);
  }
  if (game.tilt > 0) {
    const d = Math.min(game.tilt, dt * 1.2);
    game.tilt -= d;
    fruit.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(_v.set(1, 0, 0), d));
  }
  fruit.updateMatrixWorld();

  acc += dt;
  const events = [];
  const gravity = new THREE.Vector3(0, -1, 0).applyQuaternion(fruit.quaternion.clone().invert());
  while (acc >= STEP) {
    acc -= STEP;
    game.pith.step(STEP, input?.mode === 'pith' ? input.target : null, gravity, events);
  }
  events.forEach(handle);
  if (game.phase === 'pith' && game.pith.clean > 0.995 && !input) finish();

  const t = game.pith.tension;
  $('grip').style.setProperty('--t', t.toFixed(3));
  $('grip').style.setProperty('--c', t > 0.7 ? '#ff6a4a' : '#fff3dc');
  game.pith.draw(fruit.matrixWorld, hover);
  drawJuice(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
start();
requestAnimationFrame(frame);

// 자동 테스트와 손맛 조절용
window.gyulak = { get game() { return game; }, fruit, camera };
