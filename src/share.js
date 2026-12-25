const W = 1080, H = 1920; // 인스타 스토리 규격
const FONT = '"Pretendard","Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif';

export const gameUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

// photo: 귤 장면이 그려진 캔버스 (W x H)
export function makeStory(photo, r) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(photo, 0, 0, W, H);
  for (const [y0, y1, a0, a1] of [[0, 620, 0.75, 0], [1080, 1420, 0, 0.82]]) {
    const s = g.createLinearGradient(0, y0, 0, y1);
    s.addColorStop(0, `rgba(26,12,6,${a0})`);
    s.addColorStop(1, `rgba(26,12,6,${a1})`);
    g.fillStyle = s;
    g.fillRect(0, y0, W, y1 - y0);
  }
  g.fillStyle = 'rgba(26,12,6,.82)';
  g.fillRect(0, 1420, W, H - 1420);
  g.fillStyle = '#fff3dc';
  g.textAlign = 'center';
  // 폭을 넘으면 글자를 줄인다.
  const text = (str, x, y, size, weight = 700, max = 920) => {
    do g.font = `${weight} ${size}px ${FONT}`; while (g.measureText(str).width > max && (size -= 2) > 20);
    g.fillText(str, x, y);
  };
  // 스토리 위아래 약 250px은 인스타 UI에 가려진다.
  text(`${r.nick}님의 ${r.kindName}`, W / 2, 330, 48, 500);
  text(r.title, W / 2, 425, 84, 800);
  text(`${r.score}점`, W / 2, 1390, 150, 800);
  [['깨끗함', `${r.clean}%`], ['가장 긴 귤락', `${r.longest.toFixed(1)}cm`], ['끊어짐', `${r.snaps}번`]].forEach(([k, v], i) => {
    const x = W / 2 + (i - 1) * 310;
    text(k, x, 1485, 36, 500, 290);
    text(v, x, 1550, 58, 700, 290);
  });
  text(gameUrl().replace(/^https?:\/\//, '').replace(/\/$/, ''), W / 2, 1650, 36, 500);
  return new Promise((ok) => c.toBlob((b) => ok(b && new File([b], 'gyulak.png', { type: 'image/png' })), 'image/png'));
}

export const canShareImage = (file) => !!file && !!navigator.canShare?.({ files: [file] });

export function saveImage(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// 반환값: 'shared' | 'saved' | 'cancelled'
export async function shareImage(file, text) {
  if (canShareImage(file)) {
    try {
      await navigator.share({ files: [file], text: `${text} ${gameUrl()}` });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  saveImage(file);
  return 'saved';
}
