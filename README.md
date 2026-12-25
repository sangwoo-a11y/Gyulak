# 귤락 (Gyulak)

귤락을 끊기지 않게 한 올씩 떼어내는 힐링 게임. 지금은 손맛을 검증하는 웹 프로토타입입니다.

## 실행

빌드 과정이 없습니다. 정적 서버로 열면 됩니다.

```bash
python3 -m http.server 8000
```

## 구조

| 파일 | 역할 |
|---|---|
| `src/shape.js` | 알맹이 모양, 난수 |
| `src/peel.js` | 껍질 조각과 말리는 변형 |
| `src/pith.js` | 귤락 그물, 장력·떨어짐·끊어짐 물리 (`TUNE`에서 손맛 조절) |
| `src/audio.js` | 합성 효과음 |
| `src/main.js` | 장면, 입력, 진행, 점수 |

`vendor/`에는 three.js(MIT)가 들어 있습니다.
