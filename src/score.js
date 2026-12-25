export const LONG_CM = 5;      // 이 길이부터 긴 귤락
export const LONG_BONUS = 50;  // 긴 귤락 하나마다
export const TIME_CLEAN = 90;  // 이만큼(%) 깨끗해야 시간 보너스를 준다
export const TIME_LIMIT = 300; // 5분에서 남은 1초마다 1점

// server/supabase.sql의 식과 같아야 한다.
export function scoreOf({ clean, longest, longs, seconds, snaps, bursts }) {
  const time = clean >= TIME_CLEAN ? Math.max(0, TIME_LIMIT - seconds) : 0;
  return Math.max(0, Math.round(clean * 10 + longest * 20 + longs * LONG_BONUS + time - snaps * 5 - bursts * 40));
}
