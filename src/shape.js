import * as THREE from '../vendor/three.module.min.js';
import { form } from './kinds.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SEGMENTS = 10;
export const FLESH_R = 0.93;

// 알맹이 사이 골. 0이면 골 한가운데, 1이면 알맹이 등
const ridge = (theta) => Math.abs(Math.sin((SEGMENTS * theta) / 2));

// phi: 꼭지(0) → 바닥(PI), theta: 둘레
export function fleshRadius(theta, phi, kind) {
  const groove = Math.pow(1 - ridge(theta), 2.6) * 0.085 * Math.sqrt(Math.max(0, Math.sin(phi)));
  const dimple = 0.13 * Math.exp(-((phi / 0.3) ** 2)) + 0.08 * Math.exp(-(((Math.PI - phi) / 0.3) ** 2));
  return FLESH_R * (1 - groove - dimple) * form(kind, theta, phi);
}

export function fleshPoint(theta, phi, kind, lift = 0, out = new THREE.Vector3()) {
  const r = fleshRadius(theta, phi, kind) + lift;
  return out.set(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * kind.squash, r * Math.sin(phi) * Math.sin(theta));
}

export function fleshNormal(theta, phi, kind) {
  const h = 0.02;
  const a = fleshPoint(theta + h, phi, kind).sub(fleshPoint(theta - h, phi, kind));
  const b = fleshPoint(theta, phi + h, kind).sub(fleshPoint(theta, phi - h, kind));
  return b.cross(a).multiplyScalar(-1).normalize();
}

// p가 알맹이 안으로 들어갔으면 표면 밖으로 밀어낸다. 밀었으면 true
export function pushOutside(p, kind, lift) {
  const y = p.y / kind.squash;
  const d = Math.hypot(p.x, y, p.z);
  if (d > 1.3 || d < 1e-5) return false;
  const r = fleshRadius(Math.atan2(p.z, p.x), Math.acos(THREE.MathUtils.clamp(y / d, -1, 1)), kind) + lift;
  if (d >= r) return false;
  p.multiplyScalar(r / d);
  return true;
}

export function makeFlesh(kind) {
  const geo = new THREE.SphereGeometry(1, 180, 100);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const base = new THREE.Color(kind.flesh);
  const pale = new THREE.Color(kind.pale);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const theta = Math.atan2(v.z, v.x);
    const phi = Math.acos(THREE.MathUtils.clamp(v.y, -1, 1));
    fleshPoint(theta, phi, kind, 0, v);
    pos.setXYZ(i, v.x, v.y, v.z);
    const g = ridge(theta);
    // 알맹이 결: 길쭉한 과립 무늬
    const grain = 0.5 + 0.5 * Math.sin(theta * 61 + Math.sin(phi * 9) * 2) * Math.sin(phi * 23 + theta * 7);
    const pole = Math.exp(-((Math.sin(phi) / 0.22) ** 2));
    c.copy(base).lerp(pale, Math.min(1, Math.pow(1 - g, 2) * 0.6 + pole * 0.6 + grain * 0.13));
    c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4,
    emissive: kind.flesh, emissiveIntensity: 0.1,
  }));
  mesh.castShadow = mesh.receiveShadow = true;
  for (const [theta, phi] of kind.eyes || []) {
    const eye = makeEye();
    fleshPoint(theta, phi, kind, 0, eye.position);
    mesh.add(eye);
  }
  return mesh;
}

export const makeEye = () => new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshPhysicalMaterial({ color: '#1c0f08', roughness: 0.15, clearcoat: 1 }));

// 과육이 터진 자리를 짙고 움푹하게 만든다.
export function bruise(mesh, at) {
  const { position, color } = mesh.geometry.attributes;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const k = Math.exp(-((v.distanceTo(at) / 0.09) ** 2));
    if (k < 0.02) continue;
    v.multiplyScalar(1 - 0.06 * k);
    position.setXYZ(i, v.x, v.y, v.z);
    color.setXYZ(i, color.getX(i) * (1 - 0.3 * k), color.getY(i) * (1 - 0.6 * k), color.getZ(i) * (1 - 0.6 * k));
  }
  position.needsUpdate = color.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}
