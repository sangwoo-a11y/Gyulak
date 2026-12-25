import * as THREE from '../vendor/three.module.min.js';
import { form } from './kinds.js';
import { makeEye } from './shape.js';

const NU = 20; // 너비 방향 칸
const NS = 48; // 바닥 → 꼭지 방향 칸
const THICK = 0.05;
export const PETALS = 7;

function poreTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#999';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(20,20,20,${0.15 + Math.random() * 0.4})`;
    g.beginPath();
    g.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 1.8, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class Peel {
  constructor(kind, random, centerY) {
    this.group = new THREE.Group();
    this.kind = kind;
    this.squash = kind.squash;
    this.centerY = centerY;
    this.floor = -centerY + 0.015;
    // 껍질은 꼭대기에서 바닥으로 벌어지며 꽃 모양으로 남는다.
    this.len = Math.PI / NS;
    const pores = poreTexture();
    const mats = [
      new THREE.MeshPhysicalMaterial({ color: kind.skin, roughness: 0.45, clearcoat: 0.25, clearcoatRoughness: 0.5, bumpMap: pores, bumpScale: 1.2 }),
      new THREE.MeshStandardMaterial({ color: '#fbe8c4', roughness: 0.95 }),
    ];
    const cuts = Array.from({ length: PETALS }, () => [random() * 6, random() * 6, 0.05 + random() * 0.05]);
    this.cut = (i, s) => {
      const [a, b, w] = cuts[i % PETALS];
      const fade = Math.sin(Math.PI * s);
      return (i / PETALS) * Math.PI * 2 + fade * w * (Math.sin(s * 9 + a) + 0.5 * Math.sin(s * 23 + b));
    };
    this.petals = Array.from({ length: PETALS }, (_, i) => this.makePetal(i, mats));
    // 껍질에 붙은 눈은 껍질을 따라 움직인다.
    this.eyePetals = [];
    for (const [theta, phi] of kind.eyes || []) {
      const t = (theta + Math.PI * 2) % (Math.PI * 2), s = 1 - phi / Math.PI;
      const index = this.petals.findIndex((_, i) => t >= this.cut(i, s) && t < this.cut(i + 1, s));
      const petal = this.petals[Math.max(0, index)];
      const u = (t - this.cut(petal.index, s)) / (this.cut(petal.index + 1, s) - this.cut(petal.index, s));
      const eye = makeEye();
      petal.mesh.add(eye);
      this.eyePetals.push(petal);
      petal.eyes.push([eye, Math.round(s * NS) * (NU + 1) + Math.round(u * NU)]);
    }
    this.petals.forEach((p) => this.shape(p));

    this.stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 0.05, 6), new THREE.MeshStandardMaterial({ color: '#6d7d35', roughness: 0.9 }));
    this.stem.castShadow = true;
    this.petals[0].mesh.add(this.stem);
    this.placeStem();
  }

  makePetal(index, mats) {
    const W = NU + 1;
    const grid = W * (NS + 1);
    const outerIdx = [];
    const innerIdx = [];
    const uv = [];
    for (let k = 0; k < 2; k++)
      for (let j = 0; j <= NS; j++) for (let i = 0; i <= NU; i++) uv.push((index + i / NU) * 0.9, (j / NS) * 3);
    for (let j = 0; j < NS; j++)
      for (let i = 0; i < NU; i++) {
        const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
        outerIdx.push(a, c, b, b, c, d);
        innerIdx.push(a + grid, b + grid, c + grid, b + grid, d + grid, c + grid);
      }
    // 옆면: 정점을 따로 두어 단면이 또렷하게 보이게 한다.
    const rim = [];
    for (let j = 0; j <= NS; j++) rim.push(j * W);
    for (let i = 1; i <= NU; i++) rim.push(NS * W + i);
    for (let j = NS - 1; j >= 0; j--) rim.push(j * W + NU);
    const base = grid * 2;
    rim.forEach((r) => uv.push(0, 0, 0, 0));
    for (let k = 0; k < rim.length - 1; k++) {
      const a = base + k * 2;
      innerIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((base + rim.length * 2) * 3), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex([...outerIdx, ...innerIdx]);
    geo.addGroup(0, outerIdx.length, 0);
    geo.addGroup(outerIdx.length, innerIdx.length, 1);
    const mesh = new THREE.Mesh(geo, mats.map((m) => { const c = m.clone(); c.side = THREE.DoubleSide; return c; }));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const petal = { index, mesh, geo, rim, grid, p: 0, target: 0, done: false, eyes: [] };
    mesh.userData.petal = petal;
    this.group.add(mesh);
    return petal;
  }

  mid(index) { return ((index + 0.5) / PETALS) * Math.PI * 2; }

  // 껍질 반지름. neck은 한라봉처럼 솟은 꼭지
  radius(theta, phi) { return form(this.kind, theta, phi) * (1 + (this.kind.neck || 0) * Math.exp(-((phi / 0.36) ** 2))); }

  // 다 벗겨진 껍질이 깔린 식탁의 높이 (월드 좌표)
  heightAt(x, z) {
    const t = Math.atan2(z, x) + this.group.parent.rotation.y;
    const slot = (Math.PI * 2) / PETALS;
    const index = Math.floor((((t / slot) % PETALS) + PETALS) % PETALS);
    this.flat ??= Array.from({ length: PETALS }, (_, i) => this.profile(1, i));
    const flat = this.flat[index];
    const dt = t - (Math.floor(t / slot) + 0.5) * slot;
    const r = Math.hypot(x, z) * Math.cos(dt), side = Math.abs(Math.hypot(x, z) * Math.sin(dt));
    const j = flat.findIndex((q) => q.x >= r);
    if (j < 0) return 0;
    const s = j / NS;
    const phi = Math.PI * (1 - s);
    const rho = Math.sin(phi) * this.radius(this.mid(index), phi);
    const half = (this.cut(index + 1, s) - this.cut(index, s)) / 2;
    if (side > rho * Math.sin(half)) return 0;
    return this.centerY + flat[j].y + 0.45 * (rho - Math.sqrt(Math.max(0, rho * rho - side * side)));
  }

  // 단면 곡선: 붙어 있는 부분은 구를 따라가고, 떨어진 부분은 바깥으로 말린다.
  profile(p, index) {
    const mid = this.mid(index);
    const front = (1 - p) * NS;
    const pts = [];
    const surf = (s) => {
      const phi = Math.PI * (1 - s / NS);
      const k = this.radius(mid, phi);
      return [Math.sin(phi) * k, Math.cos(phi) * this.squash * k];
    };
    let [x, y] = surf(front);
    const f2 = surf(Math.min(NS, front + 0.01)), f1 = surf(Math.max(0, front - 0.01));
    const a0 = Math.atan2(f2[1] - f1[1], f2[0] - f1[0]);
    let last = front;
    for (let j = 0; j <= NS; j++) {
      if (j <= front) {
        const [sx, sy] = surf(j);
        const n = surf(j + 0.01), m = surf(j - 0.01);
        pts.push({ x: sx, y: sy, a: Math.atan2(n[1] - m[1], n[0] - m[0]), free: 0 });
        continue;
      }
      const d = (j - front) * this.len;
      const a = Math.max(0.05 + 0.25 * (j / NS) ** 3, a0 - d * 2.6);
      const step = (j - last) * this.len;
      last = j;
      x += Math.cos(a) * step;
      y = Math.max(this.floor + THICK + 0.1 * (j / NS) ** 4, y + Math.sin(a) * step);
      pts.push({ x, y, a, free: Math.min(1, d / 0.25) });
    }
    return pts;
  }

  shape(petal) {
    const { index, geo, rim, grid, p } = petal;
    const pos = geo.attributes.position;
    const pts = this.profile(p, index);
    for (let j = 0; j <= NS; j++) {
      const q = pts[j];
      const s = j / NS;
      const t0 = this.cut(index, s);
      const t1 = this.cut(index + 1, s);
      const mid = this.mid(index);
      const phi = Math.PI * (1 - s);
      const rho = Math.sin(phi) * this.radius(mid, phi);
      const nx = Math.sin(q.a), ny = -Math.cos(q.a); // 바깥 법선
      for (let i = 0; i <= NU; i++) {
        const dt = t0 + ((t1 - t0) * i) / NU - mid;
        const sag = rho * (1 - Math.cos(dt));
        const side = rho * Math.sin(dt);
        const free = q.free;
        const curl = sag * 0.45;
        const radial = q.x - nx * curl;
        const h = Math.max(this.floor + THICK, q.y - ny * curl);
        // 붙어 있는 곳은 귤 모양 그대로, 떨어진 곳은 펴진 모양으로
        const skin = free < 1 ? this.radius(mid + dt, phi) : 0;
        const put = (k, off) => {
          const r = radial - nx * off;
          const w = side * (1 - off * 0.8);
          const R = skin * (1 - off), on = 1 - free;
          pos.setXYZ(k,
            on * R * Math.sin(phi) * Math.cos(mid + dt) + free * (r * Math.cos(mid) - w * Math.sin(mid)),
            Math.max(this.floor, on * R * Math.cos(phi) * this.squash + free * (h - ny * off)),
            on * R * Math.sin(phi) * Math.sin(mid + dt) + free * (r * Math.sin(mid) + w * Math.cos(mid)));
        };
        const k = j * (NU + 1) + i;
        put(k, 0);
        put(k + grid, THICK);
      }
    }
    rim.forEach((r, k) => {
      const b = grid * 2 + k * 2;
      pos.setXYZ(b, pos.getX(r), pos.getY(r), pos.getZ(r));
      pos.setXYZ(b + 1, pos.getX(r + grid), pos.getY(r + grid), pos.getZ(r + grid));
    });
    pos.needsUpdate = true;
    for (const [eye, k] of petal.eyes) eye.position.fromBufferAttribute(pos, k);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    if (index === 0 && this.stem) this.placeStem();
  }

  placeStem() {
    const q = this.profile(this.petals[0].p, 0)[NS];
    const mid = this.mid(0);
    const nx = Math.sin(q.a), ny = -Math.cos(q.a);
    this.stem.position.set((q.x + nx * 0.02) * Math.cos(mid), q.y + ny * 0.02, (q.x + nx * 0.02) * Math.sin(mid));
    this.stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx * Math.cos(mid), ny, nx * Math.sin(mid)).normalize());
  }

  // 반환값: 이번 프레임에 뜯긴 양
  update(dt) {
    let torn = 0;
    for (const p of this.petals) {
      if (!p.done && p.p > 0.72) { p.done = true; p.target = 1; }
      const d = Math.min(p.target - p.p, dt * (p.done ? 1.6 : 2.2));
      if (d < 1e-4) continue;
      p.p += d;
      torn += d;
      this.shape(p);
    }
    return torn;
  }

  get finished() { return this.petals.every((p) => p.p > 0.995); }

  dispose() {
    this.petals.forEach((p) => { p.geo.dispose(); p.mesh.material.forEach((m) => m.dispose()); });
  }
}
