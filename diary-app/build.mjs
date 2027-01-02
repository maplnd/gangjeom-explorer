// 다이어리 화면은 ../eisenhower-planner/index.html 하나를 같이 쓴다. 여기서는 로그인과 저장소만 덧붙인다.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
const at = (p) => new URL(p, import.meta.url)
let html = readFileSync(at('../eisenhower-planner/index.html'), 'utf8')
const swap = (a, b) => { if (html.split(a).length !== 2) throw new Error('바꿀 곳을 찾지 못함: ' + a); html = html.replace(a, () => b) }

html = html.replace(/<meta name="claude:search"[^>]*>\n/, '')
swap('<title>아이젠하워 다이어리</title>', `<title>아이젠하워 다이어리</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-180.png"><link rel="icon" href="/icon-512.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="다이어리">
<meta name="theme-color" content="#fffcfd" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#201e27" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="/cloud.css">`)
// 수면 단축어는 화면을 열지 않고 저장한다
swap('<li><b>URL 열기</b>에 아래 주소를 붙이고, 바로 뒤에 <b>반올림된 숫자</b>를 넣습니다.</li>', '<li><b>URL 콘텐츠 가져오기</b>에 아래 주소를 붙이고, 바로 뒤에 <b>반올림된 숫자</b>를 넣습니다. 전에 만든 <b>URL 열기</b>는 지웁니다.</li>')
const shell = readFileSync(at('src/cloud.html'), 'utf8')
swap('<script>\n{\n', shell + '<script src="/supabase.js"></script><script src="/cloud.js"></script>\n<script>\n{\n')

rmSync(at('dist'), { recursive: true, force: true }); mkdirSync(at('dist'))
writeFileSync(at('dist/index.html'), html)
cpSync(at('public'), at('dist'), { recursive: true })
for (const f of ['cloud.js', 'cloud.css']) cpSync(at('src/' + f), at('dist/' + f))
cpSync(at('node_modules/@supabase/supabase-js/dist/umd/supabase.js'), at('dist/supabase.js'))
