let ctx, out, noise;
let muted = localStorage.getItem('gyulak.muted') === '1';

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  localStorage.setItem('gyulak.muted', m ? '1' : '0');
  if (out) out.gain.value = m ? 0 : 0.8;
}

// 브라우저 정책상 첫 입력 때 시작해야 한다.
export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  out = ctx.createGain();
  out.gain.value = muted ? 0 : 0.8;
  out.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function burst(freq, q, dur, gain, type = 'bandpass') {
  if (!ctx) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.8, dur + 0.02);
}

function tone(f0, f1, dur, gain, delay = 0, type = 'sine') {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  pop: (k) => burst(1500 + k * 2200 + Math.random() * 500, 3, 0.035, 0.22 + k * 0.2),
  tear: () => burst(700 + Math.random() * 900, 1.2, 0.07, 0.3),
  snap: () => { burst(3200, 1, 0.05, 0.6); tone(420, 130, 0.09, 0.2, 0, 'triangle'); },
  squish: () => { burst(500, 0.8, 0.22, 0.7, 'lowpass'); tone(260, 70, 0.2, 0.25); },
  free: (cm) => { const f = 520 + Math.min(cm, 14) * 28; tone(f, f, 0.22, 0.13); if (cm > 5) tone(f * 1.5, f * 1.5, 0.32, 0.1, 0.07); },
  done: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.5, 0.12, i * 0.11)),
};
