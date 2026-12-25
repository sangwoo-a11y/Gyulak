// 랭킹 저장소. 지금은 이 브라우저에만 저장한다.
// 온라인 랭킹으로 바꿀 때는 이 파일의 topRanks / addRank만 교체하면 된다.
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
