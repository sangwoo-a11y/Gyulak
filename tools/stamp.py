#!/usr/bin/env python3
"""파일 내용이 바뀌면 주소도 바뀌게 index.html에 버전을 찍는다. 커밋 전에 실행한다.

GitHub Pages는 파일을 10분간 캐시하라고 하므로, 이게 없으면 새로고침해도 옛 코드가 남는다.
"""
import hashlib, json, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
tag = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()[:8]
files = sorted(str(p.relative_to(root)) for d in ("src", "vendor") for p in (root / d).glob("*.js"))
urls = {f"./{f}": f"./{f}?v={tag(f)}" for f in files}
html = (root / "index.html").read_text()
block = f'<script type="importmap">{json.dumps({"imports": urls})}</script>'
html = re.sub(r'<script type="importmap">.*?</script>\n', "", html)
html = re.sub(r'style\.css(\?v=\w+)?"', f'style.css?v={tag("style.css")}"', html)
html = re.sub(r'<script type="module".*?</script>', f'<script type="module" src="{urls["./src/main.js"]}"></script>', html)
html = html.replace("</head>", block + "\n</head>")
(root / "index.html").write_text(html)
