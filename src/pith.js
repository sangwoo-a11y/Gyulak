import * as THREE from '../vendor/three.module.min.js';
import { SEGMENTS, fleshPoint, fleshNormal, pushOutside } from './shape.js';

// 손맛 조절값. 길이 단위는 귤 반지름(=1)이다.
export const TUNE = {
  spacing: 0.075,   // 마디 간격
  stick: 0.02,      // 이 장력부터 떨어지기 시작
  peelRate: 300,    // 장력당 초당 떨어지는 마디 수
  breakAt: 0.6,     // 굵은 귤락이 끊어지는 장력
  thinBreak: 0.45,  // 가는 귤락의 상대 강도
  burst: 1.55,      // 한계의 몇 배로 잡아채면 과육이 터지는가
  gravity: 5,
};
export const CM = 3; // 반지름 1 = 3cm

const MAIN_W = 0.02;
const LIFT = 0.012;
const MAX_EDGES = 1600;
const tmp = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Pith {
  constructor(kind, random, table = { heightAt: () => 0, collide: () => false }) {
    this.table = table; // 식탁(껍질 포함) 높이와, 놓인 알맹이와의 충돌
    this.kind = kind;
    this.strength = kind.strength;
    this.nodes = [];
    this.edges = [];
    this.held = null;
    this.fallen = [];
    this.tension = 0; // 0~1, 1이면 끊어진다
    this.build(random, kind.density);
    this.total = this.edges.reduce((s, e) => s + e.rest, 0);

    this.mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 7),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, emissive: '#fff0d0', emissiveIntensity: 0.12 }),
      MAX_EDGES,
    );
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = this.edges.length;
    this.baseColor = new THREE.Color('#fff1d6');
    this.hotColor = new THREE.Color('#ff9a7a');
    this.hoverColor = new THREE.Color('#ffffff');
    this.edges.forEach((_, i) => this.mesh.setColorAt(i, this.baseColor));
  }

  addNode(theta, phi) {
    const p = fleshPoint(theta, phi, this.kind, LIFT);
    const node = { p, q: p.clone(), theta, phi, n: fleshNormal(theta, phi, this.kind), attached: true, glue: 1, edges: [], gone: false, world: false, group: null, landed: false };
    this.nodes.push(node);
    return node;
  }

  link(a, b, w) {
    const e = { a, b, w, rest: a.p.distanceTo(b.p), alive: true, index: this.edges.length };
    a.edges.push(e);
    b.edges.push(e);
    this.edges.push(e);
    return e;
  }

  build(random, density) {
    const mains = [];
    for (let s = 0; s < SEGMENTS; s++) {
      const base = (s / SEGMENTS) * Math.PI * 2;
      const wob = random() * 6, amp = 0.025 + random() * 0.04;
      const line = [];
      const end = Math.PI - 0.25 - random() * 0.5;
      // 골을 따라 내려가며 마디 간격이 고르게 되도록 놓는다.
      for (let phi = 0.13 + random() * 0.1; phi < end; phi += 0.008) {
        const theta = base + (amp * Math.sin(phi * 5 + wob)) / Math.max(0.35, Math.sin(phi));
        if (line.length && fleshPoint(theta, phi, this.kind, LIFT, tmp).distanceTo(line[line.length - 1].p) < TUNE.spacing) continue;
        const node = this.addNode(theta, phi);
        if (line.length) this.link(line[line.length - 1], node, MAIN_W * (1 - 0.5 * (phi / Math.PI)) * (0.85 + random() * 0.3));
        line.push(node);
      }
      mains.push(line);
    }
    // 꼭지 근처에서 이웃 줄기끼리 이어지는 곳
    for (let s = 0; s < SEGMENTS; s += 2) if (random() < 0.7) this.link(mains[s][0], mains[s + 1][0], MAIN_W * 0.8);

    const branch = (from, dir, steps, w, depth) => {
      let node = from;
      let ang = dir;
      let { theta, phi } = from;
      for (let i = 0; i < steps; i++) {
        ang += (random() - 0.5) * 0.7;
        const dp = (Math.cos(ang) * TUNE.spacing) / 0.9;
        const dt = (Math.sin(ang) * TUNE.spacing) / (0.9 * Math.max(0.3, Math.sin(phi)));
        // 모양에 따라 실제 거리가 달라지므로 한 번 맞춘다.
        const k = THREE.MathUtils.clamp(TUNE.spacing / fleshPoint(theta + dt, phi + dp, this.kind, LIFT, tmp).distanceTo(node.p), 0.4, 1.6);
        phi += dp * k;
        theta += dt * k;
        if (phi < 0.2 || phi > Math.PI - 0.25) break;
        const next = this.addNode(theta, phi);
        // 다른 귤락과 겹치면 거기서 끝낸다.
        const hit = this.nodes.some((o) => o !== next && o !== node && !node.edges.some((e) => e.a === o || e.b === o) && o.p.distanceTo(next.p) < 0.05);
        if (hit) { this.nodes.pop(); break; }
        this.link(node, next, w * (1 - (0.55 * i) / steps));
        node = next;
        if (depth < 2 && i > 2 && random() < 0.16) branch(node, ang + (random() < 0.5 ? 0.9 : -0.9), 3 + Math.floor(random() * 5), w * 0.65, depth + 1);
      }
    };
    for (const line of mains) {
      const n = Math.round(density * (0.8 + random() * 0.4));
      for (let k = 0; k < n; k++) {
        const from = line[2 + Math.floor(random() * (line.length - 6))];
        if (from.edges.length > 2) continue;
        branch(from, (random() < 0.5 ? 1 : -1) * (0.6 + random() * 0.6), 5 + Math.floor(random() * 10), MAIN_W * (0.35 + random() * 0.3), 0);
      }
    }
  }

  other(e, n) { return e.a === n ? e.b : e.a; }

  // start에서 이어진 묶음. 붙어 있는 마디를 지나갈지 고를 수 있다.
  component(start, throughAttached = true) {
    const seen = new Set([start]);
    const edges = new Set();
    const stack = [start];
    while (stack.length) {
      const n = stack.pop();
      if (n.attached && !throughAttached) continue;
      for (const e of n.edges) {
        if (!e.alive) continue;
        edges.add(e);
        const o = this.other(e, n);
        if (!seen.has(o)) { seen.add(o); stack.push(o); }
      }
    }
    return { nodes: [...seen], edges: [...edges] };
  }

  grab(node) {
    this.held = node;
    this.finger = node.p.clone();
    this.release(node);
  }

  release(node) {
    node.attached = false;
    node.q.copy(node.p);
  }

  // 잡고 있는 귤락이 지금 떨어지고 있는 자리들의 평균 방향
  frontDirection() {
    if (!this.held || this.held.gone) return null;
    const sum = new THREE.Vector3();
    for (const n of this.component(this.held, false).nodes) if (n.attached) sum.add(tmp.copy(n.p).normalize());
    return sum.length() > 0.3 ? sum.normalize() : null;
  }

  // 보이는 쪽(view)에 귤락이 거의 없을 때만, 가장 많이 남은 방향을 돌려준다.
  hiddenDirection(view) {
    const left = this.nodes.filter((n) => !n.gone && n.edges.some((e) => e.alive)).map((n) => n.p.clone().normalize());
    if (!left.length || left.filter((d) => d.dot(view) > 0.3).length > 5) return null;
    let best = null, most = 0;
    for (const d of left) {
      const count = left.reduce((s, o) => s + (o.dot(d) > 0.7 ? 1 : 0), 0);
      if (count > most) { most = count; best = d; }
    }
    return best;
  }

  // 완전히 떨어진 묶음에서 가장 긴 줄의 길이
  longest(nodes) {
    const far = (from) => {
      const dist = new Map([[from, 0]]);
      const stack = [from];
      let best = from;
      while (stack.length) {
        const n = stack.pop();
        if (dist.get(n) > dist.get(best)) best = n;
        for (const e of n.edges) {
          const o = this.other(e, n);
          if (e.alive && !dist.has(o)) { dist.set(o, dist.get(n) + e.rest); stack.push(o); }
        }
      }
      return [best, dist.get(best)];
    };
    return far(far(nodes[0])[0])[1];
  }

  // 손을 놓는다. 다 떨어진 귤락이면 식탁으로 떨어진다.
  drop(matrix) {
    const node = this.held;
    this.held = null;
    this.tension = 0;
    if (node?.gone) this.toWorld(this.component(node).nodes, matrix);
    this.shed(matrix);
  }

  // 중간이 끊어져 어디에도 붙어 있지 않게 된 조각을 찾아 떨어뜨린다.
  shed(matrix) {
    const seen = new Set();
    for (const n of this.nodes) {
      if (n.attached || n.gone || seen.has(n)) continue;
      const { nodes } = this.component(n);
      nodes.forEach((o) => seen.add(o));
      if (nodes.some((o) => o.attached || o === this.held)) continue;
      nodes.forEach((o) => (o.gone = true));
      this.toWorld(nodes, matrix);
    }
  }

  toWorld(nodes, matrix) {
    const slide = new THREE.Vector3();
    const group = { slide, nodes, still: 0, age: 0 }; // 한 줄 전체가 함께 미끄러지고(갈수록 세게) 함께 멈춘다
    this.fallen.push(group);
    for (const n of nodes) {
      if (n.world) continue;
      const v = tmp.subVectors(n.p, n.q).clampLength(0, 0.02).clone();
      n.p.applyMatrix4(matrix);
      n.q.copy(n.p).sub(v);
      n.world = true;
      n.group = group;
      slide.add(n.p);
    }
    slide.y = 0;
    if (slide.lengthSq() < 1e-4) slide.z = 1;
    slide.normalize();
  }

  step(dt, target, gravity, events) {
    // 화면 갱신이 느려도 손끝이 순간이동하지 않게 한다.
    if (target && this.held) target = this.finger.lerp(target, 0.25);
    const active = this.nodes.filter((n) => !n.attached && (!n.world || n.group.still < 0.5));
    if (!active.length) { this.tension = 0; return; }
    const g = tmp.clone();
    for (const n of active) {
      if (n === this.held) { n.q.copy(n.p); n.p.lerp(target, 0.4); continue; }
      const damp = n.world ? 0.985 : 0.965; // 떨어질 때는 망설이지 않게
      const vx = (n.p.x - n.q.x) * damp, vy = (n.p.y - n.q.y) * damp, vz = (n.p.z - n.q.z) * damp;
      n.q.copy(n.p);
      if (n.world) { g.set(0, -TUNE.gravity, 0); } else g.copy(gravity).multiplyScalar(TUNE.gravity);
      n.p.x += vx + g.x * dt * dt;
      n.p.y += vy + g.y * dt * dt;
      n.p.z += vz + g.z * dt * dt;
    }
    const live = new Set();
    for (const n of active) for (const e of n.edges) if (e.alive) live.add(e);
    const weight = (n) => (n.attached ? 0 : n === this.held ? 0.15 : 1);
    for (let it = 0; it < 16; it++)
      for (const e of live) {
        const wa = weight(e.a), wb = weight(e.b), w = wa + wb;
        if (!w) continue;
        tmp.subVectors(e.b.p, e.a.p);
        const d = tmp.length() || 1e-6;
        // 떨어진 귤락은 실처럼 당길 때만 버틴다. 밀 때도 버티면 아치로 서서 떠 보인다.
        if (e.a.world && d < e.rest) continue;
        tmp.multiplyScalar((d - e.rest) / d / w);
        e.a.p.addScaledVector(tmp, wa);
        e.b.p.addScaledVector(tmp, -wb);
      }
    for (const n of active) {
      if (n.world) {
        // 알맹이 위에 얹히지 않고 옆으로 미끄러져 내려온다.
        if (this.table.collide(n.p)) {
          n.p.addScaledVector(n.group.slide, 0.01 * (1 + n.group.age * 2));
          n.landed = false;
          continue;
        }
        // 줄끼리 튕겨 계속 떠 있지 않도록, 떨어지는 동안은 내려가기만 한다.
        if (n.p.y > n.q.y) n.p.y = n.q.y;
        // 들린 껍질 끝보다 아래에 있으면 껍질 밑으로 들어간 것이다.
        const top = this.table.heightAt(n.p.x, n.p.z);
        const floor = (n.q.y > top - 0.04 ? top : 0) + 0.012;
        n.landed = n.p.y <= floor + 0.004;
        if (n.p.y <= floor) {
          n.p.y = n.q.y = floor;
          n.q.x += (n.p.x - n.q.x) * 0.5;
          n.q.z += (n.p.z - n.q.z) * 0.5;
        }
      } else pushOutside(n.p, this.kind, LIFT);
    }
    // 모든 마디가 바닥에 닿거나 껍질에 걸쳐 멎은 뒤에만 멈춘다. 떨어지는 중에는 멈추지 않는다.
    for (const f of this.fallen) if (f.still < 0.5) {
      f.age += dt;
      f.still = f.nodes.every((n) => n.landed || (f.age > 1.5 && n.p.distanceTo(n.q) < 0.0015)) ? f.still + dt : 0;
    }
    if (this.held && !this.held.gone) this.pull(dt, target, events);
    else this.tension = 0;
  }

  pull(dt, target, events) {
    const held = this.held;
    // 손끝과 잡은 마디 사이의 거리가 곧 장력이다.
    const T = target.distanceTo(held.p);
    const fronts = [];
    let maxStrain = 1e-4;
    for (const e of this.component(held, false).edges) {
      if (e.a.attached === e.b.attached) continue;
      const strain = Math.max(0, tmp.subVectors(e.b.p, e.a.p).length() / e.rest - 1);
      maxStrain = Math.max(maxStrain, strain);
      fronts.push({ e, strain });
    }
    let worst = null;
    let worstK = 0;
    const away = new THREE.Vector3();
    for (const { e, strain } of fronts) {
      const att = e.a.attached ? e.a : e.b;
      const free = this.other(e, att);
      const load = T * (0.25 + 0.75 * (strain / maxStrain));
      // 남은 귤락 위로 접어 넘기듯(결을 따라) 당기면 잘 떨어진다.
      away.set(0, 0, 0);
      for (const o of att.edges) if (o.alive && o !== e) away.add(tmp.subVectors(this.other(o, att).p, att.p).normalize());
      const ease = away.lengthSq() > 1e-6 ? 1 + 0.35 * away.normalize().dot(tmp.subVectors(free.p, att.p).normalize()) : 1;
      const limit = TUNE.breakAt * this.strength * ease * (TUNE.thinBreak + (1 - TUNE.thinBreak) * Math.min(1, e.w / MAIN_W));
      const k = load / limit;
      if (k > worstK) { worstK = k; worst = { e, att }; }
      att.glue -= Math.max(0, load - TUNE.stick) * TUNE.peelRate * ease * dt;
      if (att.glue <= 0) { this.release(att); events.push({ type: 'pop', k, w: e.w }); }
    }
    this.tension = Math.min(1, worstK);
    if (worstK > 1 && worst.e.alive) {
      worst.e.alive = false;
      events.push({ type: 'snap', at: worst.att.p.clone(), hard: worstK > TUNE.burst });
    }
    const c = this.component(held);
    if (c.nodes.every((n) => !n.attached)) {
      c.nodes.forEach((n) => (n.gone = true));
      events.push({ type: 'free', length: c.edges.length ? this.longest(c.nodes) * CM : 0 });
    }
  }

  get remaining() {
    return this.edges.reduce((s, e) => s + (e.alive && !e.a.gone ? e.rest : 0), 0);
  }
  get clean() { return 1 - this.remaining / this.total; }
  // 표시용 퍼센트. 하나라도 남아 있으면 100이 되지 않는다.
  get percent() { return this.remaining > 0 ? Math.min(99, Math.floor(this.clean * 100)) : 100; }

  draw(matrix, hover) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), a = new THREE.Vector3(), b = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const hot = this.held ? new Set(this.component(this.held, false).edges) : null;
    // 끊어지기 직전에는 붉어지며 떨린다.
    const shake = hot ? Math.max(0, this.tension - 0.55) * 0.02 : 0;
    const now = performance.now();
    const near = !hot && hover ? new Set(hover.edges.flatMap((e) => [e, ...e.a.edges, ...e.b.edges])) : null;
    for (const e of this.edges) {
      if (!e.alive) { m.makeScale(0, 0, 0); this.mesh.setMatrixAt(e.index, m); continue; }
      a.copy(e.a.p); b.copy(e.b.p);
      if (!e.a.world) { a.applyMatrix4(matrix); b.applyMatrix4(matrix); }
      if (shake && hot.has(e)) {
        const k = shake * Math.sin(now * 0.09 + e.index * 1.7);
        a.x += k; b.x += k; a.y += k * 0.6; b.y += k * 0.6;
      }
      s.subVectors(b, a);
      const len = s.length() || 1e-6;
      q.setFromUnitVectors(UP, s.multiplyScalar(1 / len));
      const w = near?.has(e) ? e.w * 1.35 : e.w;
      // 꺾이는 마디가 벌어지지 않게 살짝 겹친다.
      m.compose(a.add(b).multiplyScalar(0.5), q, s.set(w, len + w * 0.7, w));
      this.mesh.setMatrixAt(e.index, m);
      c.copy(near?.has(e) ? this.hoverColor : this.baseColor);
      if (hot?.has(e)) c.lerp(this.hotColor, this.tension ** 2);
      this.mesh.setColorAt(e.index, c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
