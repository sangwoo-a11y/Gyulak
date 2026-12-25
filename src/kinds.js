// 귤 종류. form(x, y, z, phi)은 그 방향의 반지름 배율이다. (중심에서 본 방향이 단위 벡터로 들어온다)
const bell = (v, w) => Math.exp(-((v / w) ** 2));

// 중심이 (0, cy, 0)인 공의 표면까지 거리. 닿지 않으면 0
const ball = (y, cy, r) => {
  const b = cy * y, d = b * b - cy * cy + r * r;
  return d > 0 ? b + Math.sqrt(d) : 0;
};

// 공 여러 개를 이어 붙인 모양. balls: [x, y, z, 반지름], 원점에서 본 표면까지의 거리
const blob = (balls, k = 16) => (x, y, z) => {
  let sum = 0;
  for (const [cx, cy, cz, r] of balls) {
    const b = cx * x + cy * y + cz * z;
    const d = b * b - (cx * cx + cy * cy + cz * cz) + r * r;
    if (d > 0 && b + Math.sqrt(d) > 0) sum += Math.exp(k * (b + Math.sqrt(d)));
  }
  return Math.log(sum) / k;
};

const REX = [
  [0, -0.05, 0, 0.56], [0.28, 0.32, 0, 0.36], // 몸통, 목
  [0.52, 0.6, 0, 0.32], [0.78, 0.55, 0, 0.23], // 머리, 주둥이
  [-0.42, -0.14, 0, 0.38], [-0.72, -0.16, 0, 0.26], [-0.96, -0.1, 0, 0.16], // 꼬리
  ...[-1, 1].flatMap((s) => [[-0.02, -0.55, s * 0.3, 0.29], [0.16, -0.74, s * 0.32, 0.19], [0.58, 0.02, s * 0.24, 0.1]]), // 다리, 발, 앞발
];

export const KINDS = [
  { name: '노지 감귤', level: '쉬움', squash: 0.82, skin: '#f0801a', flesh: '#f47a10', pale: '#ffc070', strength: 1.1, density: 4 },
  { name: '타이벡 감귤', level: '보통', squash: 0.78, skin: '#ee6a12', flesh: '#f0640c', pale: '#ffae5e', strength: 0.92, density: 5 },
  { name: '한라봉', level: '어려움', squash: 0.95, neck: 0.2, skin: '#f39a26', flesh: '#f78f1c', pale: '#ffd083', strength: 0.8, density: 6 },
  { name: '하트 귤', level: '고수', squash: 1, skin: '#ee5a1c', flesh: '#f25a18', pale: '#ffa878', strength: 0.74, density: 7,
    form: (x, y, z, phi) => (0.98 - 0.36 * bell(phi, 0.45) + 0.1 * bell(phi - 0.85, 0.4) - 0.13 * bell(phi - 2.35, 0.5) + 0.02 * bell(Math.PI - phi, 0.3))
      / Math.sqrt(x * x + y * y + (z / 0.7) ** 2) },
  { name: '눈사람 귤', level: '고수', squash: 1, skin: '#f6962a', flesh: '#f98c22', pale: '#ffd08a', strength: 0.7, density: 7,
    eyes: [[1.27, 0.66], [1.87, 0.66]],
    form: (x, y) => { // 두 공을 부드럽게 이어 붙인다
      const a = ball(y, -0.24, 0.73), b = ball(y, 0.56, 0.46);
      return Math.log(Math.exp(14 * a) + Math.exp(14 * b)) / 14;
    } },
  { name: '티라노 귤', level: '최고', squash: 1, view: 1.12, skin: '#e97a1e', flesh: '#f27c14', pale: '#ffc070', strength: 0.64, density: 7,
    eyes: [[0.6, 0.7], [-0.6, 0.7]], form: blob(REX) },
];

export const form = (kind, theta, phi) => (kind.form
  ? kind.form(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta), phi)
  : 1);
