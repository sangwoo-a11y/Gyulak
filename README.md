# 귤락 (Gyulak)

귤락을 끊기지 않게 한 올씩 떼어내는 힐링 게임. 지금은 손맛을 검증하는 웹 프로토타입입니다.

## 실행

빌드 과정이 없습니다. 정적 서버로 열면 됩니다.

```bash
python3 -m http.server 8000
```

파일을 고친 뒤에는 커밋 전에 버전을 찍습니다. 그래야 방문자에게 새 코드가 바로 보입니다.

```bash
python3 tools/stamp.py
```

## 구조

| 파일 | 역할 |
|---|---|
| `src/kinds.js` | 귤 종류와 모양, 난이도 |
| `src/shape.js` | 알맹이 모양, 난수 |
| `src/peel.js` | 껍질 조각과 말리는 변형 |
| `src/pith.js` | 귤락 그물, 장력·떨어짐·끊어짐 물리 (`TUNE`에서 손맛 조절) |
| `src/audio.js` | 합성 효과음 |
| `src/score.js` | 점수식 (`server/supabase.sql`과 같아야 함) |
| `src/rank.js` | 랭킹. `src/config.js`를 채우면 온라인, 비우면 이 기기에만 저장 |
| `src/share.js` | 스토리용 이미지와 공유 |
| `src/main.js` | 장면, 입력, 진행, 점수 |

온라인 랭킹 서버는 Supabase이고, `server/supabase.sql`을 SQL Editor에서 실행해 만듭니다.

`vendor/`에는 three.js(MIT)가 들어 있습니다.
