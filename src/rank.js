import { RANK_URL, RANK_KEY } from './config.js';

// 이 기기의 기록은 항상 남기고, 연결 정보가 있으면 온라인 랭킹도 쓴다.
export const online = !!(RANK_URL && RANK_KEY);
const KEY = 'gyulak.ranks';
const KEEP = 50;

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

export function topRanks(kind, n = 5) {
  return read().filter((r) => r.kind === kind).sort((a, b) => b.score - a.score).slice(0, n);
}

// 닉네임마다 품종별 최고 기록만 남기고, 이번 기록의 순위를 돌려준다.
export function addRank(entry) {
  const all = read();
  const old = all.find((r) => r.kind === entry.kind && r.nick === entry.nick);
  const isBest = !old || entry.score > old.score;
  if (isBest) {
    const next = all.filter((r) => r !== old).concat(entry).sort((a, b) => b.score - a.score);
    const kept = next.filter((r) => next.filter((o) => o.kind === r.kind).indexOf(r) < KEEP);
    localStorage.setItem(KEY, JSON.stringify(kept));
  }
  const place = topRanks(entry.kind, KEEP).findIndex((r) => r.nick === entry.nick) + 1;
  return { isBest, place };
}

async function call(name, args) {
  const res = await fetch(`${RANK_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: RANK_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Object.assign(new Error(`rank ${name}: ${res.status}`), { status: res.status });
  return res.json();
}

function playerId() {
  let id = localStorage.getItem('gyulak.player');
  if (!id) localStorage.setItem('gyulak.player', (id = crypto.randomUUID()));
  return id;
}

export const topOnline = (kind, n) => call('gyulak_top_scores', { p_kind: kind, p_limit: n });

// 반환값: { score, place, best }
export async function submitOnline(r) {
  const args = {
    p_player: playerId(), p_kind: r.kind, p_nick: r.nick, p_clean: r.clean,
    p_longest: r.longest, p_snaps: r.snaps, p_bursts: r.bursts, p_seconds: r.seconds,
  };
  try {
    return (await call('gyulak_submit_score', { ...args, p_longs: r.longs }))[0];
  } catch (e) {
    if (e.status !== 404) throw e;
    // 서버에 새 supabase.sql을 아직 실행하지 않았으면 예전 방식으로라도 남긴다.
    return (await call('gyulak_submit_score', args))[0];
  }
}
