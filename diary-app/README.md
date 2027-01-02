# 다이어리 독립 앱

`../eisenhower-planner/index.html` 화면에 로그인과 저장소를 붙인 앱입니다. 화면은 그 파일 하나만 고치면 됩니다.

- 로그인: 여행OK!의 승인된 계정. 저장소는 여행OK! Supabase 안의 `diary_docs`, `diary_tokens` 표이고 본인 것만 읽고 쓸 수 있습니다 (`supabase/schema.sql`).
- 저장: 바뀐 칸만 보내서 다른 기기나 수면 단축어가 적은 내용을 덮어쓰지 않습니다.
- `supabase/functions/diary-link`: 캘린더 구독 주소(`ics`, 제목과 시간만)와 수면 저장 주소(`sleep`). 비밀 열쇠로 확인하므로 JWT 확인은 끕니다.
- `supabase/functions/diary-ask`: 코칭 질문과 할 일 분류를 Claude에게 묻습니다. 키는 Supabase 비밀값 `ANTHROPIC_API_KEY`에만 두고, 관리자 계정만 하루 40번까지 쓸 수 있습니다. API 요금이 들어 지금은 꺼 두었습니다 (`src/cloud.js`의 `CLAUDE`).
- 빌드: `npm install && npm run build` → `dist`. Vercel 프로젝트의 Root Directory는 `diary-app`이고 상위 폴더 파일도 포함해야 합니다.
