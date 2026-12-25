import * as THREE from '../vendor/three.module.min.js';
import { KINDS } from './kinds.js';
import { rng, makeFlesh, bruise, pushOutside } from './shape.js';
import { Peel } from './peel.js';
import { Pith } from './pith.js';
import { scoreOf, LONG_CM, LONG_BONUS } from './score.js';
import { online, topRanks, addRank, topOnline, submitOnline } from './rank.js';
import { makeStory, shareImage } from './share.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';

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
scene.fog = new THREE.Fog('#2a1710', 15, 32);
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

let kindIndex = Math.min(KINDS.length - 1, Math.max(0, Number(localStorage.getItem('gyulak.kind')) || 0));
let nick = '';
let story = null; // 공유 이미지 파일
let game = null;
let input = null; // { id, mode: 'spin' | 'peel' | 'pith', ... }
let hover = null;
const spin = new THREE.Vector2(); // 손을 놓은 뒤 남는 회전 속도 (라디안/초)
const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// 고른 귤을 식탁에 올린다. phase는 home → peel → pith → done 순서다.
function load() {
  if (game) {
    shell.remove(game.peel.group); fruit.remove(game.flesh); scene.remove(game.pith.mesh);
    game.peel.dispose(); game.pith.dispose(); game.flesh.geometry.dispose(); game.flesh.material.dispose();
  }
  const kind = KINDS[kindIndex];
  const random = rng(Math.floor(Math.random() * 2 ** 32));
  fruit.quaternion.identity();
  shell.rotation.y = 0;
  spin.set(0, 0);
  hover = null;
  input = null;
  const peel = new Peel(kind, random, CENTER_Y);
  const table = {
    heightAt: (x, z) => peel.heightAt(x, z),
    collide(p) {
      if (p.distanceToSquared(fruit.position) > 1.7) return false;
      fruit.worldToLocal(p);
      const hit = pushOutside(p, kind, 0.02);
      fruit.localToWorld(p);
      return hit;
    },
  };
  game = {
    kind, phase: 'home', flesh: makeFlesh(kind), peel, pith: new Pith(kind, random, table),
    longest: 0, longs: 0, snaps: 0, bursts: 0, began: 0, yaw: 0, pitch: 0, level: false, tornSound: 0, idle: 0, goal: null,
  };
  fruit.add(game.flesh);
  shell.add(game.peel.group);
  scene.add(game.pith.mesh);
  game.pith.mesh.visible = false;
  $('name').textContent = '';
  $('hint').textContent = '';
  $('hud').hidden = $('home').hidden = $('result').hidden = true;
  showEyes();
  updateHud();
}

// 처음 온 사람에게 붙이는 이름. 한 번 정해지면 이 브라우저에서 계속 쓴다. (10자 이내)
function guestNick() {
  let g = localStorage.getItem('gyulak.guest');
  if (!g) {
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    g = pick(['말랑한', '새콤한', '달콤한', '느긋한', '포근한', '졸린', '동그란', '수줍은']) + pick(['감귤', '한라봉', '귤락', '귤껍질', '천혜향']) + (10 + Math.floor(Math.random() * 90));
    localStorage.setItem('gyulak.guest', g);
  }
  return g;
}

function home() {
  load();
  $('nick').value = localStorage.getItem('gyulak.nick') || guestNick();
  $('home').hidden = false;
  paintRanks();
  resize();
}

function begin() {
  game.phase = 'peel';
  $('home').hidden = true;
  $('name').textContent = game.kind.name;
  $('hint').textContent = '아래로 끌면 껍질이 벗겨지고, 옆으로 끌면 귤이 돌아가요.';
  $('hud').hidden = false;
  $('live').classList.add('only-time');
  game.began = performance.now();
  $('finish').textContent = '나가기';
  resize();
}

const clock = () => {
  const s = Math.floor((performance.now() - game.began) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// 온라인이면 전체 랭킹, 안 되면 이 기기 기록. 반환값: { list, note }
async function fetchRanks(name, n) {
  if (!online) return { list: topRanks(name, n), here: true };
  try { return { list: await topOnline(name, n) }; } catch (e) {
    console.warn(e);
    return { list: topRanks(name, n), here: true, empty: '온라인 랭킹에 연결하지 못했어요.' };
  }
}

async function paintRanks() {
  const { name } = KINDS[kindIndex];
  $('ranktitle').textContent = `${name} 랭킹`;
  fillRanks($('ranks'), [], '불러오는 중이에요.');
  const { list, here, empty } = await fetchRanks(name, 3);
  if (KINDS[kindIndex].name !== name) return; // 그사이 다른 귤을 골랐다
  if (here) $('ranktitle').textContent += ' (이 기기)';
  fillRanks($('ranks'), list, empty);
}

async function paintAllRanks() {
  const name = $('rankkind').value;
  fillRanks($('allranks'), [], '불러오는 중이에요.');
  const { list, here, empty } = await fetchRanks(name, 100);
  if ($('rankkind').value !== name) return;
  $('ranknote').textContent = here ? '이 기기에 남은 기록이에요.' : `상위 ${list.length}명`;
  $('ranknote').hidden = !list.length;
  fillRanks($('allranks'), list, empty);
}

function fillRanks(ol, list, empty = '아직 기록이 없어요. 첫 기록을 남겨 보세요.') {
  const me = $('nick').value.trim();
  ol.replaceChildren(...(list.length ? list : [null]).map((r, i) => {
    const li = document.createElement('li');
    if (!r) { li.textContent = empty; return li; }
    li.classList.toggle('me', r.nick === me);
    for (const [tag, text] of [['b', i + 1], ['span', r.nick], ['strong', `${r.score}점`]]) {
      li.append(Object.assign(document.createElement(tag), { textContent: text }));
    }
    return li;
  }));
}

// 알맹이의 눈은 그 자리 껍질이 벗겨진 뒤에만 보인다. (미리 두면 껍질을 뚫고 비친다)
function showEyes() { game.flesh.children.forEach((eye, i) => (eye.visible = game.peel.eyePetals[i].p > 0.2)); }

function toPith() {
  game.phase = 'pith';
  game.level = true; // 결이 세로로 서도록 살짝 눕힌다
  $('hint').textContent = '귤락을 잡고 천천히 당기세요. 귤락이 없는 곳을 끌면 귤이 돌아가요.';
  $('live').classList.remove('only-time');
  $('finish').textContent = '여기까지 까기';
}

function finish() {
  if (game.phase === 'peel') { release(); home(); return; }
  if (game.phase !== 'pith') return;
  release();
  game.phase = 'done';
  const clean = game.pith.percent;
  const { snaps, bursts, longs, kind } = game;
  const longest = Math.round(game.longest * 10) / 10;
  const sec = Math.round((performance.now() - game.began) / 1000);
  const score = scoreOf({ clean, longest, longs, seconds: sec, snaps, bursts });
  const [title, text] = score >= 1550 ? ['귤락의 장인', '이 귤은 아까워서 못 먹겠어요.']
    : score >= 1250 ? ['아주 말끔해요', '한입에 넣기 딱 좋은 귤이에요.']
    : score >= 750 ? ['제법인데요', '조금 남은 귤락은 몸에 좋대요.']
    : ['그래도 귤은 맛있어요', '다음 귤은 조금 더 천천히 당겨 보세요.'];
  const { isBest, place } = score > 0 ? addRank({ kind: kind.name, nick, score, clean, longest }) : {};
  $('verdict').textContent = `${score}점`;
  $('comment').textContent = place && isBest ? `${nick}님, 이 기기에서 ${place}위 기록이에요!` : text;
  $('stats').innerHTML = [['깨끗함', `${clean}%`], ['최장', `${longest.toFixed(1)}cm`], [`${LONG_CM}cm 이상`, `${longs}개`], ['시간', clock()]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('hud').hidden = true;
  $('name').textContent = $('hint').textContent = '';
  $('result').hidden = false;
  // 공유는 누른 즉시 열려야 하므로 이미지를 미리 만든다.
  story = null;
  const mine = game;
  if (online && clean > 0) {
    $('comment').textContent = '온라인 랭킹에 올리는 중이에요.';
    submitOnline({ kind: kind.name, nick, clean, longest, longs, snaps, bursts, seconds: sec }).then(
      (r) => (r.best ? `${nick}님, 전체 ${r.place}위 기록이에요!` : `내 최고 기록은 전체 ${r.place}위예요.`),
      (e) => { console.warn(e); return '온라인 랭킹에 올리지 못했어요. 기록은 이 기기에 남겼어요.'; },
    ).then((msg) => { if (game === mine) $('comment').textContent = msg; });
  }
  $('share').disabled = true;
  makeStory(photograph(), { nick, kindName: kind.name, title, score, clean, longest, snaps }).then((file) => {
    if (game !== mine) return;
    story = file;
    $('share').disabled = !file;
  });
  resize();
  sfx.done();
}

// 세로 스토리 비율로 한 장 찍는다. 화면 크기는 뒤이은 resize()가 되돌린다.
function photograph() {
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(1080, 1920, false);
  aim(1080, 1920, 0, 0, 1);
  renderer.render(scene, camera);
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1920;
  c.getContext('2d').drawImage(canvas, 0, 0);
  renderer.setPixelRatio(ratio);
  return c;
}

function updateHud() {
  $('clean').textContent = `${game.pith.percent}%`;
  $('long').textContent = `${game.longest.toFixed(1)}cm`;
  $('snaps').textContent = game.snaps;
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
    _n.copy(n.attached ? n.n : n.p).applyQuaternion(fruit.quaternion).normalize();
    if (_n.dot(_v.clone().sub(camera.position).normalize()) > -0.12) continue; // 뒷면
    _v.project(camera);
    let d = Math.hypot(((_v.x + 1) / 2) * innerWidth - x, ((1 - _v.y) / 2) * innerHeight - y);
    if (n.edges.filter((e) => e.alive).length === 1 || !n.attached) d *= 0.6; // 끝을 잡기 쉽게
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

// 귤락으로 치는 거리(px). 이보다 멀면 과육을 잡은 것으로 보고 귤을 돌린다. 귤락 끝은 1.7배까지 잡힌다.
const reach = (e) => (e.pointerType === 'touch' ? 12 : 13);

canvas.addEventListener('pointerdown', (e) => {
  // 두 번째 손가락이나 오른쪽 버튼은 언제나 돌리기
  const turn = e.button === 2 || (input && e.pointerType === 'touch');
  if ((input && !turn) || e.button === 1) return;
  if (input) release();
  unlock();
  setPointer(e);
  canvas.setPointerCapture(e.pointerId);
  spin.set(0, 0); // 돌던 귤은 손을 대면 멈춘다
  input = { id: e.pointerId, mode: 'spin', x: e.clientX, y: e.clientY };
  if (turn) {
    if (game.phase === 'pith') { game.goal = null; game.idle = 0; }
  } else if (game.phase === 'peel') {
    const hit = ray.intersectObjects(game.peel.petals.map((p) => p.mesh), false)[0];
    const petal = hit?.object.userData.petal;
    if (petal && !petal.done) Object.assign(input, { mode: 'choose', petal, from: petal.target, sx: e.clientX, sy: e.clientY });
  } else if (game.phase === 'pith') {
    game.goal = null;
    game.idle = 0;
    const node = pickPith(e.clientX, e.clientY, reach(e));
    if (node) {
      const at = node.p.clone().applyMatrix4(fruit.matrixWorld);
      const normal = camera.getWorldDirection(new THREE.Vector3()).negate();
      Object.assign(input, { mode: 'pith', at, normal, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, at), target: node.p.clone(), world: at.clone(), offset: null });
      game.turned = false; // 직접 돌린 뒤에는 다음 귤락을 잡을 때까지 저절로 돌리지 않는다
      game.pith.grab(node);
      input.offset = at.clone().sub(ray.ray.intersectPlane(input.plane, new THREE.Vector3()));
      sfx.pop(0.2);
    }
  }
  canvas.classList.toggle('hold', input.mode === 'pith');
});

canvas.addEventListener('pointermove', (e) => {
  if (!input) {
    if (game.phase === 'pith' && e.pointerType !== 'touch') {
      hover = pickPith(e.clientX, e.clientY, reach(e));
      canvas.classList.toggle('near', !!hover);
    }
    return;
  }
  if (e.pointerId !== input.id) return;
  setPointer(e);
  if (input.mode === 'choose') {
    // 껍질 위에서는 옆으로 끌면 돌리기, 위아래로 끌면 벗기기
    const dx = Math.abs(e.clientX - input.sx), dy = Math.abs(e.clientY - input.sy);
    if (Math.hypot(dx, dy) < 8) return;
    input.mode = dx > dy ? 'spin' : 'peel';
  }
  if (input.mode === 'spin') {
    drag(e);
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
      input.world.copy(p);
    }
  }
  input.x = e.clientX;
  input.y = e.clientY;
});

// 책상 위 지구본처럼 돈다. 좌우(yaw)는 귤 자신의 꼭지 축, 위아래(pitch)는 화면 가로축이라
// 돌리는 동안 보이는 기울기가 그대로 유지된다.
const PITCH_MIN = -1.5, PITCH_MAX = 0.4, PITCH_LEVEL = -0.25;
function rotate(dx, dy) {
  game.yaw += dx;
  if (game.phase === 'peel' || game.phase === 'home') shell.rotation.y = game.yaw; // 껍질은 식탁에 놓인 채 돈다
  else game.pitch = THREE.MathUtils.clamp(game.pitch + dy, PITCH_MIN, PITCH_MAX);
  fruit.rotation.set(game.pitch, game.yaw, 0, 'XYZ');
}

// 표면이 손끝에 붙어 따라오도록, 화면에 보이는 귤 크기로 각도를 정한다.
function drag(e) {
  const dist = camera.position.distanceTo(fruit.position);
  const radius = (0.93 / dist / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * (innerHeight / 2);
  // 꼭지가 이쪽을 향할수록 앞면이 축에 가까워 덜 움직이므로 그만큼 더 돌린다.
  const lean = Math.cos(Math.asin((camera.position.y - fruit.position.y) / dist) + game.pitch);
  const dx = (e.clientX - input.x) / radius / Math.max(0.6, lean);
  const dy = (e.clientY - input.y) / radius;
  rotate(dx, dy);
  const dt = Math.max(0.004, (e.timeStamp - (input.t ?? e.timeStamp - 16)) / 1000);
  input.t = e.timeStamp;
  spin.lerp(_flick.set(dx / dt, dy / dt), Math.min(1, dt * 25));
  game.level = false;
  game.turned = true;
}
const _flick = new THREE.Vector2();

function release(e) {
  if (input?.mode === 'pith') game.pith.drop(fruit.matrixWorld);
  // 멈췄다가 놓으면 미끄러지지 않고, 튕기듯 놓으면 조금 더 돈다.
  if (input && (input.mode !== 'spin' || (e?.timeStamp ?? Infinity) - (input.t ?? 0) > 80)) spin.set(0, 0);
  spin.clampLength(0, 8);
  input = null;
  canvas.classList.remove('hold');
}
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => { if (input && e.pointerId === input.id) release(e); });

let zoom = 1;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom = THREE.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.0008), 0.62, 1.25);
  resize();
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

$('finish').onclick = finish;
$('again').onclick = home;
KINDS.forEach((k) => $('rankkind').append(new Option(k.name)));
$('more').onclick = () => {
  $('rankkind').value = KINDS[kindIndex].name;
  $('rankbox').showModal();
  paintAllRanks();
};
$('rankkind').onchange = paintAllRanks;
$('rankclose').onclick = () => $('rankbox').close();
$('rankbox').onclick = (e) => { if (e.target === $('rankbox')) $('rankbox').close(); }; // 바깥을 누르면 닫는다
$('nick').onfocus = () => $('nick').select(); // 바로 새 이름을 적을 수 있게
$('home').onsubmit = (e) => {
  e.preventDefault();
  unlock();
  nick = $('nick').value.trim() || guestNick();
  localStorage.setItem('gyulak.nick', nick);
  $('nick').blur();
  begin();
};
// 시작 화면에서 고르는 귤 그림
const dots = (...list) => list.map(([x, y, q]) => `M${x - q} ${y}a${q} ${q} 0 1 1 ${2 * q} 0a${q} ${q} 0 1 1 ${-2 * q} 0z`).join('');
const ART = { // [몸통, 잎이 달리는 높이]
  '하트 귤': ['M50 36C44 17 11 18 11 47c0 21 27 34 39 47 12-13 39-26 39-47C89 18 56 17 50 36z', 36],
'눈사람 귤': [dots([50, 34, 18], [50, 67, 26]), 17],
  '티라노 귤': [dots([44, 60, 20], [58, 46, 14], [70, 32, 14], [83, 35, 10], [27, 65, 13], [15, 62, 8], [7, 57, 5], [38, 80, 10], [54, 80, 10], [45, 87, 6], [61, 87, 6], [67, 58, 4]), 24],
};
const EYES = { '눈사람 귤': [[44, 33], [56, 33]], '티라노 귤': [[72, 29]] };
function drawing(k) {
  const ry = 38 * k.squash, t = 56 - ry;
  const [body, y] = ART[k.name] || (k.neck
    ? [`M50 ${t - 7}c9 0 10 8 17 12 13 6 23 17 23 ${ry - 4}a40 ${ry} 0 0 1-80 0c0-${ry - 21} 10-${ry - 10} 23-${ry - 4} 7-4 8-12 17-12z`, t - 7]
    : [`M50 ${t + 2}c26-6 40 14 40 ${ry - 2}a40 ${ry} 0 0 1-80 0c0-${ry - 16} 14-${ry + 4} 40-${ry - 2}z`, t + 2]);
  const pores = [[42, 72], [58, 66], [50, 54], [37, 60], [62, 77], [51, 80]];
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="body" stroke-linejoin="round" d="${body}"/>`
    + `<ellipse cx="36" cy="${ART[k.name] ? 45 : t + 21}" rx="9" ry="5" transform="rotate(-32 36 ${ART[k.name] ? 45 : t + 21})" fill="#fff" opacity=".45"/>`
    + (EYES[k.name] || []).map(([x, ey]) => `<circle cx="${x}" cy="${ey}" r="3" fill="#1c0f08"/>`).join('')
    + pores.map(([x, py]) => `<circle cx="${x}" cy="${py}" r="1.4" fill="#8a3c00" opacity=".35"/>`).join('')
    + `<path d="M50 ${y + 1}q-1-6 1-9" stroke="#5d6d2c" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M52 ${y - 4}q12-13 27-6-10 13-27 6z" fill="#6f9138"/></svg>`;
}
KINDS.forEach((k, i) => {
  const label = document.createElement('label');
  label.style.cssText = `--skin:${k.skin}`;
  label.innerHTML = `<input type="radio" name="kind" value="${i}" ${i === kindIndex ? 'checked' : ''}>${drawing(k)}${k.name.replace(/ (감귤|귤)$/, '')}<small>${k.level}</small>`;
  label.firstChild.onchange = () => {
    kindIndex = i;
    localStorage.setItem('gyulak.kind', String(i));
    const typed = $('nick').value;
    home();
    $('nick').value = typed;
    label.firstChild.focus();
  };
  $('kinds').append(label);
});
$('share').onclick = async () => {
  const how = await shareImage(story, '귤락 까기 한 판 어때요?');
  if (how === 'saved') toast('이미지를 저장했어요. 스토리에 올려 보세요');
};
const paintMute = () => { $('mute').textContent = isMuted() ? '소리 켜기' : '소리 끄기'; };
$('mute').onclick = () => { unlock(); setMuted(!isMuted()); paintMute(); };
paintMute();

// sx, sy: 귤을 화면 중심에서 옮길 비율 (오른쪽, 위가 양수)
function aim(w, h, sx, sy, scale, near = 5.2) {
  camera.aspect = w / h;
  const dist = Math.max(6.2, near / camera.aspect) * scale * (game?.kind.view || 1); // view: 옆으로 긴 귤은 조금 멀리서
  camera.position.set(0, 0.85 + dist * 0.5, dist * 0.866); // 30도 위에서 내려다본다
  camera.lookAt(0, 0.85, 0);
  camera.setViewOffset(w, h, -sx * w, sy * h, w, h);
  camera.updateMatrixWorld();
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const panel = game && (game.phase === 'home' || game.phase === 'done'); // 카드가 귤을 가리지 않게 비켜 둔다
  if (!panel) aim(innerWidth, innerHeight, 0, 0, zoom, 3.9); // 깔 때는 세로 화면에서 귤을 크게
  else if (innerWidth <= 760) aim(innerWidth, innerHeight, 0, 0.32, 1.25);
  else aim(innerWidth, innerHeight, 0.2, 0, 1.1);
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
    if (ev.length >= LONG_CM) {
      game.longs++;
      toast(`${ev.length.toFixed(1)}cm! +${LONG_BONUS}점`);
    }
  }
  updateHud();
}

const _view = new THREE.Vector3(), _dir = new THREE.Vector3();
// 알맹이의 dir(로컬) 쪽이 카메라를 향하도록 최대 step 라디안만큼 돌리고, 남은 각도를 돌려준다.
function turnToward(dir, step) {
  const side = Math.hypot(dir.x, dir.z); // 꼭지에 가까울수록 좌우 회전은 의미가 없다
  const yaw = Math.atan2(-dir.x, dir.z) - game.yaw;
  const dYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)) * side;
  const pitch = Math.atan2(dir.y, side) - Math.asin(_view.y);
  const dPitch = THREE.MathUtils.clamp(pitch, PITCH_MIN, PITCH_MAX) - game.pitch;
  const angle = Math.hypot(dYaw, dPitch);
  if (angle > 1e-4) { const k = Math.min(1, step / angle); rotate(dYaw * k, dPitch * k); }
  return angle;
}

// 떨어지는 자리가 뒤로 넘어가면 귤을 같이 돌리고, 앞면을 다 까면 남은 쪽을 보여준다.
function follow(dt) {
  _view.copy(camera.position).sub(fruit.position).normalize();
  if (input?.mode === 'pith') {
    const dir = game.pith.frontDirection();
    if (!dir || game.level) return;
    const angle = _dir.copy(dir).applyQuaternion(fruit.quaternion).angleTo(_view);
    if (angle > 0.75) turnToward(dir, dt * Math.min(1.8, (angle - 0.75) * 3));
    return;
  }
  if (input || spin.lengthSq() > 0 || game.level || game.turned) { game.idle = 0; game.goal = null; return; }
  game.idle += dt;
  if (!game.goal && game.idle > 0.5) {
    game.idle = 0;
    game.goal = game.pith.hiddenDirection(_dir.copy(_view).applyQuaternion(fruit.quaternion.clone().invert()));
  }
  if (game.goal && turnToward(game.goal, dt * 1.6) < 0.25) game.goal = null;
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
    showEyes();
    if (game.peel.finished) { release(); toPith(); }
  }
  if (!input) {
    if (spin.lengthSq() > 1e-3) { rotate(spin.x * dt, spin.y * dt); spin.multiplyScalar(Math.exp(-dt * 4)); } else spin.set(0, 0);
    if (game.phase === 'done') rotate(dt * 0.4, 0);
    if (game.phase === 'home') rotate(dt * 0.25, 0);
  }
  if (game.phase === 'pith') follow(dt);
  if (game.level) {
    rotate(0, (PITCH_LEVEL - game.pitch) * (1 - Math.exp(-dt * 6)));
    if (Math.abs(PITCH_LEVEL - game.pitch) < 0.005) game.level = false;
  }
  fruit.updateMatrixWorld();

  if (input?.mode === 'pith') input.target.copy(fruit.worldToLocal(_v.copy(input.world)));
  acc += dt;
  const events = [];
  const gravity = new THREE.Vector3(0, -1, 0).applyQuaternion(fruit.quaternion.clone().invert());
  while (acc >= STEP) {
    acc -= STEP;
    game.pith.step(STEP, input?.mode === 'pith' ? input.target : null, gravity, events);
  }
  if (events.length) game.pith.shed(fruit.matrixWorld);
  events.forEach(handle);
  if (game.phase === 'peel' || game.phase === 'pith') $('time').textContent = clock();
  if (game.phase === 'pith' && game.pith.percent === 100 && !input) finish();

  game.pith.draw(fruit.matrixWorld, hover);
  drawJuice(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

$('public').hidden = !online;
home();
requestAnimationFrame(frame);

// 자동 테스트와 손맛 조절용
window.gyulak = { get game() { return game; }, fruit, camera };
