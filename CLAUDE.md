# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # 개발 서버 (Next 16부터 Turbopack이 기본, http://localhost:3000)
npm run build     # 프로덕션 빌드 (next build; 타입 오류가 있어도 빌드는 통과할 수 있으므로 tsc 별도 실행 필요)
npm run lint      # ESLint CLI (Next 16에서 `next lint` 제거, `next build`도 lint를 실행하지 않음)
npx tsc --noEmit  # 빌드 없이 타입 체크만
npm run preview   # 운영과 같은 Cloudflare Workers 런타임으로 로컬 실행 (opennextjs-cloudflare build + preview, 기본 http://localhost:8787)
npm run deploy    # 로컬에서 운영 Worker로 바로 배포 (npx wrangler login 필요). 평소에는 master push로 배포한다
python3 scripts/build-character-sprites.py --out public/assets/sprites  # 캐릭터·장비·아이콘 도트 그림 재생성 (Python 3 + Pillow. 몸 원본은 scripts/character-source/)
python3 scripts/build-app-icons.py       # 앱 아이콘(favicon·apple-icon·public/icons·android 런처) 재생성
cd android && ./gradlew assembleRelease  # 안드로이드 APK (JDK 21, ~/Library/Android/sdk) → android/app/build/outputs/apk/release/app-release.apk
```

테스트 스위트는 없다. **`npx tsc --noEmit` (타입체크)가 유일한 자동 검증 수단**이므로, 빌드가 TypeScript 오류 0개일 때만 완료로 간주한다.

배포는 `git push origin master` → GitHub → **Cloudflare Workers Builds**가 빌드·배포하는 방식이다 (운영 주소 `https://bookquest.vimva12.workers.dev`). 자세한 내용은 아래 "배포 (Cloudflare Workers)" 참고.

## 절대 하지 말 것 (Critical Rules)

1. **`new Date().toISOString().slice(0, 10)` 금지** → `toLocalDateStr()` 사용 (`src/lib/date.ts`). UTC 기준이라 KST 자정~오전 9시 사이에 어제 날짜가 반환됨.
2. **`getSupabaseBrowserClient()`를 Server Component나 SSR 가능 컴포넌트 body에서 직접 호출 금지** → `"use client"` 컴포넌트에서만 사용. SSR 시 env var 없이 실행되어 빌드 오류 발생.
3. **EXP·골드·스트릭·스탯 변경을 탭 컴포넌트에서 직접 DB write 금지** → 반드시 AppShell 콜백(`recordReading` 쪽수 기록, `handleEquipmentPurchase` 구매)을 통해 실행. 단, `books` 테이블 CRUD(추가/수정/삭제/목표일)는 서재 쪽 창(`src/components/library/`)에서 직접 write해도 된다. `users`의 exp·gold는 `changeProfile`만 쓴다 — 읽은 값과 같을 때만 고치는 조건부 저장이라, 새 코드에서 값을 바로 덮어쓰면 다른 기기에서 얻은 보상이 사라진다.
4. **StatsTab이 AppShell의 `books`/`logs`로 계산한다고 가정 금지** → StatsTab은 Supabase를 직접 fetch한다(AppShell의 기록은 일부만 받았을 수 있다). `logsVersion`·`booksVersion` prop(AppShell의 `logs`/`books` 참조)이 바뀌면 다시 받는다. 새 통계 화면을 만들 때도 이 두 값을 넘겨야 최신이 된다.
5. **`src/middleware.ts`를 `proxy.ts`로 바꾸지 말 것** (Next 16의 deprecation 경고·`AGENTS.md`의 "Heed deprecation notices"가 있어도) → `proxy.ts`는 Node.js 런타임 고정이고, `@opennextjs/cloudflare`는 Node.js 미들웨어를 "experimental, not officially maintained"로 취급한다. Edge 런타임 `middleware.ts`가 OpenNext 공식 지원 경로다. OpenNext가 Node.js 미들웨어를 정식 지원할 때까지 유지.
6. **Cloudflare Pages로 되돌리지 말 것** (`wrangler.jsonc`에 `pages_build_output_dir`를 넣거나 `wrangler pages ...` 명령으로 바꾸지 말 것) → Pages Git 빌드는 배포 단계에서 자기 쪽 wrangler 3.x로 `_worker.js`를 다시 묶는데, 그 Node 폴리필이 Next 16과 맞지 않아 운영이 500으로 죽었다 (2026-12-15). 배포 섹션 참고.
7. **`reading_logs`·`reading_notes`를 "전부" 가져와 더하거나 세는 곳에서 `.select()` 한 번으로 끝내지 말 것** → `src/lib/reading/load-logs.ts`의 `loadAllLogs`·`loadAllBookNotes`(원리는 `src/lib/supabase/fetch-all.ts`의 `fetchAllById`)를 쓴다. Supabase(PostgREST)는 한 번에 돌려주는 줄 수에 한도가 있고(대시보드 "Max rows", 기본 1000줄) **넘으면 오류 없이 일부만 온다** — 그대로 더하면 스탯이 줄어든 채 `user_stats`에 저장되고 퀘스트 진행도가 틀어진다. 이 함수들은 응답마다 전체 줄 수(`count: "exact"`)를 받아 다 받았는지 확인하고, 덜 받았으면 마지막 `id` 다음부터 이어 받는다. **전부 받지 못하면 `null`을 돌려주므로, `null`일 때는 합계를 저장하지 말 것.**
8. **연속 독서 일수를 `users.streak`(= `character.profile.streak`)에서 읽어 화면·칭호·업적에 쓰지 말 것, 저장값에 `+1` 하지 말 것** → `src/lib/reading/streak.ts`의 `readingStreak(logs, today)`(`current` = 지금 이어지는 날 수, `longest` = 가장 길게 이어 읽은 날 수)로 `reading_logs.date`에서 직접 센다. 예전에는 "오늘 첫 기록이면 저장값 +1"만 하고 하루를 건너뛰어도 되돌리지 않아서, 그 숫자가 연속 일수가 아니라 **기록한 날 수의 누적**이었다(운영에서 "연속 159일"인데 최근 7일 중 3일만 읽음, 2026-12-23). `users.streak`·`last_read_date`는 쪽수를 기록할 때 `AppShell.saveStreak`가 "마지막으로 읽은 날 + 그날까지 이어진 날 수"로 다시 세어 저장하는 값이라, 그 뒤로 쉬어도 줄지 않는다 — 다른 곳(커넥터·위젯 등)에서 읽을 때는 `last_read_date`가 어제보다 앞이면 0으로 봐야 한다.
9. **저장 버튼을 `disabled={saving}`만으로 막지 말 것** → state는 화면이 다시 그려져야 바뀌어서, 순식간에 두 번 누르면 두 번 저장된다(구매 골드가 두 번 빠진 적이 있다). `useSingleRun()`(`src/lib/single-run.ts`)이나 ref로 먼저 막는다.
10. **창·상세 화면을 새로 만들 때 `Sheet`(`src/components/ui/kit.tsx`)를 쓰거나 `useSheetBehavior`/`useBackEntries`를 부를 것** → 안 하면 휴대폰 "뒤로"가 그 창이 아니라 뒤 화면을 닫는다. 닫지 않고 "버릴까요?"를 띄우는 닫기 함수는 `false`를 돌려준다.

11. **메모·일기를 저장·수정할 때 `reading_notes`에 바로 `.insert()`/`.update()` 하지 말 것** → `src/lib/note-save.ts`의 `insertNote`(화면이 만든 id로 넣어, 답을 못 받고 다시 눌러도 하나만 생긴다. 새 메모 창은 `memo-draft.ts`의 `send`로 부른다)와 `updateNote`(내가 열었을 때의 `rev` 그대로일 때만 고친다)를 쓴다. 그냥 고치면 다른 기기에서 먼저 고친 글을 덮어쓴다. 태그·고정·공개 여부만 바꾸는 저장은 예외(`rev`가 오르지 않는다).

## 프리뷰 정책

모든 변경은 `npx tsc --noEmit`과 `npm run build` 통과를 확인한다. 프리뷰는 아래 기준으로 더한다 (겹치면 위쪽 줄이 우선).

- **배포·Workers 런타임에 관련된 변경**(화면에 안 보여도)은 "Cloudflare Workers Preview"로 확인한다 (`next dev`는 Workers 런타임이 아니다). 이 설정은 이미 만들어 둔 빌드 결과만 띄우므로 **먼저 `npx opennextjs-cloudflare build`를 실행**한다 — 안 하면 고치기 전 코드를 보게 된다. 배포 섹션의 "로컬 확인" 참고.
- **화면에 보이는 변경**(UI·페이지 동작)은 프리뷰로 확인한다. `.claude/launch.json`의 두 설정 모두 3000번 포트를 쓰고, 이 포트는 Supabase 허용 목록에 있어 Google 로그인까지 된다. 로그인은 사용자가 프리뷰 창에서 직접 한다. 로그인 뒤 화면을 확인하지 못했으면 확인했다고 하지 말고 그렇게 알린다.
- **그 밖의 변경**(문서·주석·SQL·타입 등)은 프리뷰 확인이 필요 없다. 세션 훅이 `preview_start`를 요구하면 켜진 것만 확인하고 끈다.

## Architecture Overview

**Book Quest**는 RPG 요소를 결합한 독서 기록 앱이다. Next.js 16 (React 19) App Router + Supabase(PostgreSQL + Auth) + Tailwind CSS v4로 구성된다.

### 데이터 흐름

```
로그인: Google OAuth → Supabase Auth → /auth/callback → 세션 쿠키 발급
페이지 로드: middleware.ts(쿠키 갱신) → app/page.tsx(서버에서 전체 데이터 로드) → AppShell(클라이언트로 전달)
상태 변화: AppShell(useState) → Supabase 브라우저 클라이언트로 직접 update
```

### 핵심 컴포넌트 역할

- **`src/app/page.tsx`** — 서버 컴포넌트. 첫 로드 시 users/user_stats/user_equipment/user_titles/books/reading_logs 6개 테이블을 `Promise.all`로 **동시에** 조회하고 없으면 신규 행 생성(`users`를 먼저 만들고 — 나머지가 FK로 참조 — `user_stats`·`user_equipment`는 동시에). 만들다 중복 오류(같은 새 사용자의 첫 요청이 동시에 온 경우)로 행을 못 받으면 한 번 다시 읽고, 그래도 없으면 오류를 던진다(빈 캐릭터로 그리지 않음). `AppShell`에 initialData로 전달. 독서 기록은 `loadFirstScreenLogs`로 **요청 1번에 최근 것부터** 받는다 — 응답 한도(Critical Rules #7)를 넘으면 최근 것만 오고 `initialLogsComplete`가 false가 되어, 화면이 뜬 뒤 AppShell이 `refreshLogs`로 전부 다시 받는다(서버에서 끝까지 받으면 첫 화면의 조회 횟수가 늘어난다). 최근 것부터 받으므로 "이번 달 1일과 이번 주 월요일 중 더 이른 날"부터의 기록이 한도 안에 다 들어오면(기본 1000줄이면 사실상 항상) 독서 기록으로 세는 퀘스트는 첫 화면부터 맞다(메모 퀘스트는 메모를 화면이 뜬 뒤 받으므로 예외). AppShell은 `logsComplete` state로 "전부 받았는지"를 들고 있고, 오늘 화면의 "다시 펼쳐 보기"(오래 안 연 책)는 전부 받은 뒤에만 판단한다(일부만으로 판단하면 읽은 책을 잊은 책으로 띄운다). 전부 받기에 실패하면 앱으로 돌아오거나 인터넷이 다시 연결될 때 다시 시도한다. 로그인 확인은 `getClaimsSafe()`(아래 middleware 항목). 조회를 하나씩 `await`하는 코드로 되돌리지 말 것 — Worker→Supabase 한 번이 운영에서 약 0.16초라 6번 이어 붙이면 1초가 넘는다. 데이터를 받는 동안 `src/app/loading.tsx`(뼈대 화면)가 먼저 스트리밍된다.
- **`src/components/AppShell.tsx`** — 유일한 상태 관리 허브이자 화면 이동 담당. `character`(프로필+스탯+장비+칭호)와 `books`, `logs`, `notes`(책 메모)를 `useState`로 보관하고, 쪽수 기록·보상·연속 독서·칭호 해금·장비 구매가 모두 여기 있다. 각 화면은 데이터를 props로 받고 game economy mutation은 콜백으로 위임한다. `quests`는 `useMemo`로 날짜 시드 기반 생성 (DB 저장 없음). 화면 이동은 주소가 아니라 `routes`(쌓아 둔 화면 목록, 맨 아래는 항상 "오늘") state로 한다 → 아래 "화면 이동과 뒤로 가기".
- **`src/middleware.ts`** — 모든 요청에서 Supabase 세션 쿠키 갱신. 미인증 사용자는 `/login`으로 리다이렉트. 로그인 확인은 `supabase.auth.getClaims()` — 프로젝트가 ES256 비대칭 키를 써서 토큰 서명을 공개키(JWKS, 10분 캐시)로 직접 검증하므로 보통 네트워크 왕복이 없다. `getUser()`는 매번 Supabase Auth 서버에 다녀오므로 미들웨어·`page.tsx`에서 쓰지 않는다(차이: 다른 곳에서 로그아웃시켜도 이미 받은 토큰은 만료(최대 1시간)까지 통과한다. RLS(`auth.uid() = user_id`)는 남의 데이터만 막고 이 토큰은 막지 못한다 — 즉시 끊어야 하면 `getUser()`로 되돌려야 한다). 직접 부르지 말고 `src/lib/supabase/claims.ts`의 `getClaimsSafe()`를 쓴다 — `getClaims()`는 토큰 exp가 지났거나 없으면 오류를 돌려주지 않고 던져서, 쿠키가 어긋난 세션이면 `/login`까지 500이 된다. 리다이렉트 응답에도 갱신된 세션 쿠키를 복사한다(`redirectTo`). Edge 런타임. Next 16에서 파일명이 deprecated(빌드 시 경고 출력)지만 Cloudflare 호환을 위해 의도적으로 유지 → Critical Rules #5. `BYPASS_PATHS`(`/api/mcp`, `/.well-known/`)는 세션 처리·리다이렉트 없이 그대로 통과시킨다 — Claude 커넥터는 쿠키 없이 Bearer 토큰으로 호출하므로 `/login` 리다이렉트가 끼면 안 된다. `/share`(휴대폰 공유로 온 글, 정확히 이 주소만)도 그대로 통과시킨다 — `/login`으로 보내면 글이 사라진다. `matcher`는 정적 파일·`favicon.ico`·`manifest.webmanifest`를 뺀다 (브라우저가 매니페스트를 쿠키 없이 받아 가서, 리다이렉트되면 설치 아이콘이 깨진다).

### 인증 흐름

```
Google 로그인 → signInWithOAuth({ provider: "google" })
  → Supabase Auth 리다이렉트
  → /auth/callback?code=... (src/app/auth/callback/route.ts)
      → supabase.auth.exchangeCodeForSession(code) → 세션 쿠키
  → / 리다이렉트

매 요청 → middleware.ts가 Supabase 세션 쿠키 갱신
  → 미인증 시 /login 리다이렉트 (공개 경로: /login, /auth/callback / 미들웨어 우회: /api/mcp, /.well-known/)
```

새 OAuth 제공자 추가 시 Supabase 대시보드 → Authentication → URL Configuration에 리다이렉트 URL 등록 필수. 현재 Redirect URLs: `https://bookquest.vimva12.workers.dev/auth/callback`(운영, 2026-12-15 추가), `https://bookquest-50n.pages.dev/auth/callback`(예전 Pages 주소), `http://localhost:3000/auth/callback`(로컬 로그인용, 2026-12-14 추가). Site URL은 운영 주소 `https://bookquest.vimva12.workers.dev`다(2026-12-15에 예전 Pages 주소에서 변경). 목록에 없는 주소로 로그인하면 Supabase가 Site URL(배포 사이트)로 돌려보낸다.

### Supabase 클라이언트 두 가지

- `src/lib/supabase/client.ts` — 브라우저 전용 싱글턴(`createBrowserClient`). → Critical Rules #2 참고.
- `src/lib/supabase/server.ts` — 서버 컴포넌트/Route Handler 전용(`createServerClient`). 쿠키로 세션을 읽는다.

### DB 스키마

모든 테이블은 `user_id` FK로 연결되며 RLS 정책으로 `auth.uid() = user_id` 조건이 걸려 있다.

| 테이블 | 역할 |
|--------|------|
| `users` | 프로필, EXP, 골드, 레벨. `streak`·`last_read_date` — 마지막으로 읽은 날과 그날까지 이어진 연속 일수(기록할 때 다시 세어 저장. 화면은 이 값을 쓰지 않는다 → Critical Rules #8). `journal_ai BOOL`(기본 true) — 일기 본문을 AI에 보낼지(계정 설정) |
| `user_stats` | 4종 스탯 (wisdom/empathy/insight/creation) |
| `books` | 책 목록. `target_date DATE` — 완독 목표일 (nullable) |
| `reading_logs` | 페이지 기록. `genre` 컬럼 포함 — 책 삭제 후에도 스탯 보존 목적. `book_id`는 `ON DELETE SET NULL` |
| `reading_notes` | 메모·일기. `source` = `'book'`(책 정보에서 쓴 메모, `book_id` 필수) / `'external'`(책과 무관한 외부 메모, `book_id` NULL) / `'journal'`(기록 탭의 하루 기록 — `book_id` NULL, `record_date DATE` 필수, `mood SMALLINT` 1~5 선택, **`is_public=false` 강제**, 하루 1개 `UNIQUE(user_id, record_date)`) — CHECK 제약으로 강제. `source_app`(외부 메모 출처: `manual`/`claude`/`pickle`…), `page INT NULL`, `is_public BOOL`, `tags text[] NULL`(자동 태그, # 없이. NULL = 아직 안 붙임 / `{}` = 붙일 태그 없음). `pinned_at`(맨 위 고정, 일기는 불가), `photos text[]`(Storage 경로), `rev INT`(글·기분·사진이 바뀔 때마다 트리거가 +1 — 동시 수정 확인용. 화면이 보낸 값은 무시). `book_id`는 `ON DELETE CASCADE` |
| `note_trash` | 휴지통. 지운 메모·일기의 줄 전체(`note JSONB`)·이어져 있던 메모(`links`)·책 제목·사진. 지우는 코드가 어디든 **트리거가 담는다**. 화면은 보기·지우기만 되고(RLS 본인), 되돌리기는 `restore_note()` |
| `weekly_reviews` | AI 주간 회고. `(user_id, week_start)` PK — 주(월요일 시작)마다 1행. `content JSONB`(`{summary, highlights[{date,text}], moodTrend, keywords[], suggestion}`), `facts JSONB`(만들 때 쓴 숫자 요약), `model`, `updated_at`. RLS 본인만 |
| `weekly_review_attempts` | AI 회고 사용 횟수(무료 한도 지키기). RLS 켜짐 + 정책 없음 — 화면에서는 읽지도 고치지도 못하고 DB 함수 `reserve_weekly_review(date)`(SECURITY DEFINER)만 쓴다 |
| `note_links` | 메모 간 링크(방향 없음). 항상 `note_a < note_b`로 저장(`src/lib/notes.ts`의 `orderPair`) + UNIQUE. 양쪽 메모 삭제 시 CASCADE. RLS: 본인 링크만, 양쪽 메모 모두 본인 소유일 때만 생성 |
| `connector_tokens` | Claude 커넥터 연결 토큰. 원문은 만들 때 한 번만 화면에 보여주고 DB에는 `token_hash`(SHA-256 hex) + `token_hint`(끝 4자리)만 저장. RLS: 본인 토큰 조회/생성/삭제만 (수정 정책 없음 — `last_used_at`은 함수가 갱신) |
| `user_equipment` | 장비 6부위 (유저당 1행) |
| `user_titles` | 해금된 칭호 목록 |
| `community_book_info` | ISBN 기준 공유 페이지 정보. `page_entries JSONB`에 `[{pages, count}]` 배열 저장. RLS: 누구나 읽기, 인증 사용자만 쓰기 |

마이그레이션 파일 (순서대로 적용):
1. `supabase-setup.sql` — 초기 스키마
2. `supabase-migration-book-delete.sql` — 책 삭제 시 `reading_logs.book_id` SET NULL
3. `supabase-migration-kakao.sql` — books에 isbn/publisher/cover_url/description 컬럼
4. `supabase-migration-memos.sql` — reading_notes 테이블
5. `supabase-migration-target-date.sql` — books.target_date 컬럼
6. `supabase-migration-memo-links.sql` — reading_notes.source/source_app, book_id NULL 허용, note_links 테이블. **코드 배포 전에 먼저 실행**해야 한다 (안 하면 퀘스트 메모 집계·노트 탭이 동작하지 않음)
7. `supabase-migration-claude-connector.sql` — connector_tokens 테이블 + `connector_user_id`(내부 전용, anon/authenticated 실행 권한 회수) + `mcp_*` SECURITY DEFINER 함수 5개(anon 실행 가능, 토큰 필수). 6번 다음에 실행.
8. `supabase-migration-book-memo-tags.sql` — `reading_notes.tags text[]` 칸 + `mcp_add_book_memo`(커넥터에서 "이 책 몇 쪽에 메모" → 그 책의 책 메모로 저장). 7번 다음에 실행. 앱 코드는 tags 칸이 없어도 동작한다(`note.tags`가 undefined면 태그 저장·자동 태그를 건너뜀).
9. `supabase-migration-journal.sql` — 하루 기록·주간 회고. `reading_notes.record_date/mood` 칸, `source` CHECK에 `'journal'` 추가, 공개 읽기 정책("Public notes are readable")이 **이미 있는 DB에서만** 그 정책에서 일기 제외(운영 DB에는 이 정책이 없고 메모는 본인만 읽는다 — 새로 만들면 공개 표시 메모가 남에게 열리므로 만들지 않는다), 커넥터 함수 `mcp_search_memos`/`mcp_link_memos`에서 일기 제외(Claude·피클이 일기를 읽거나 잇지 못함), `weekly_reviews` 테이블, `users.journal_ai`(일기를 AI에 보낼지), `weekly_review_attempts` + `reserve_weekly_review()`(AI 회고 하루 6번 제한). 8번 다음에 실행. **코드 배포 전에 먼저 실행** — 안 하면 일기 저장이 "DB 업데이트가 필요해요"로 막힌다(다른 기능은 그대로 동작).
10. `supabase-migration-book-memo-strict.sql` — `mcp_add_book_memo`를 같은 입력·출력으로 다시 정의한다: 책이 **한 권으로 정해질 때만** 저장한다. 제목이 정확히 같은 책(띄어쓰기·대소문자 무시)을 먼저 찾고, 없을 때만 제목 일부로 찾는다. 여러 권이 걸리면 읽는 중인 책을 고르지 않고 후보(최대 5권)를 오류로 돌려준다. id(uuid) 모양이면 그 id로만 찾는다. 9번 다음에 실행. 여러 번 실행해도 안전하다. 8번 파일을 다시 실행하면 예전 동작으로 돌아가므로 그때는 이 파일도 다시 실행한다.
11. `supabase-migration-memo-move-percent.sql` — `reading_notes.percent smallint`(전자책 위치 0~100 정수, CHECK로 `page`와 둘 중 하나·책 메모만) + `mcp_move_memo_to_book`(외부 메모 → 책 메모) + `mcp_add_book_memo`에 `p_percent` 추가(예전 5개 입력 함수는 DROP) + `mcp_search_memos` 결과에 `percent`. 책 고르는 규칙(10번)은 내부 전용 `connector_book_for_memo()`(anon·authenticated 실행 권한 회수) 하나로 모아 추가·이동이 같이 쓴다. 이동은 되돌리는 기능이 없어서 제목이 똑같거나 id일 때만 하고, 제목 일부만 맞으면 그 책 이름을 오류로 알려 준다. 10번 다음에 실행. **앱·커넥터 배포 전에 먼저 실행**(예전 코드는 실행 뒤에도 그대로 동작). 8·9·10번을 다시 실행하면 이 파일도 다시 실행해야 한다 — 8·10번은 예전 `mcp_add_book_memo`를 하나 더 만들어 API가 함수를 고르지 못하게 된다.

12. `supabase-migration-memo-tools.sql` — 메모 도구: `reading_notes.pinned_at/rev/photos`, `note_trash` + 트리거, `restore_note(p_id, p_merge)`·`empty_note_trash(p_ids, p_seen)`·`unused_note_photos()`, 비공개 Storage 버킷 `note-photos`와 정책. 11번 다음에 실행. **코드 배포 전에 먼저 실행**(예전 코드는 실행 뒤에도 그대로 동작하고, 새 코드는 실행 전이면 고정·사진·휴지통을 숨긴다 — `useMemoTools()`). 여러 번 실행해도 안전하고, 앞 번호를 다시 실행해도 영향이 없다.

1~12번 모두 운영 DB에 적용돼 있다. 6·7번은 2026-12-14에 적용했고(기존 메모 49개 모두 `source='book'`으로 백필 확인) 6번은 여러 번 실행해도 안전하다. **7번을 다시 실행하면 커넥터로 일기가 보이게 되므로**(일기를 모르는 예전 검색·연결 함수로 돌아감) 바로 9번 → 11번 순서로 다시 실행한다. 8번은 2026-12-21, 9·10번은 2026-12-22, 11번은 2026-12-23, 12번은 2026-12-26에 실행하고 확인했다.

### 게임 로직 (`src/lib/game/`)

| 파일 | 내용 |
|------|------|
| `exp.ts` | 레벨 커브 공식(`30 * level^1.4`), EXP→레벨 변환. 보상 상수: `EXP_PER_PAGE=1`, `EXP_BONUS_COMPLETE=50`, `GOLD_PER_PAGE=1`, `GOLD_BONUS_COMPLETE=30`, `GOLD_BONUS_FAST_COMPLETE=50` |
| `stats.ts` | 장르↔스탯 매핑(`GENRE_INFO`), 장비 7등급 상수(`EQUIPMENT_TIERS`), 부위 6종(`EQUIPMENT_SLOTS`). `PAGES_PER_STAT=50` (50p당 스탯 +1) |
| `titles.ts` | 칭호 정의. `buildTitleContext()` → `getNewlyUnlockedTitles()`로 신규 해금 확인. "30일 연속 독서"(`iron_will`)는 `buildTitleContext`의 마지막 인자 `bestStreak`(가장 길게 이어 읽은 날 수)로 본다 — 프로필의 `streak`는 쓰지 않는다 |
| `achievements.ts` | 27개 업적 정의. `AchievementStats` 인터페이스로 진행도 계산 (DB 저장 없음 — 매번 다시 계산, 보상 문구는 표시만). 연속 독서 업적(7·14·30·100일)과 "3일 연속 독서"의 `streak`·`loginStreak`에는 **가장 길게 이어 읽은 날 수**가 들어온다 — 지금 연속 일수를 넣으면 하루 쉬는 순간 달성한 업적이 사라진다(접속 기록은 따로 없어 같은 값을 쓴다). `memoCount`는 AppShell의 `notes`(책 메모) 수다 — 외부 메모·일기는 세지 않는다. 보상 문구(`reward`)는 실제로 지급되지 않으므로 화면에 보이지 않는다 |
| `unpaid.ts` | 끝나지 않은 저장을 이 기기(`localStorage`)에 적어 두는 곳 — 독서 기록 `bq-pending-log:{계정 id}`, 줄·돌려줄 경험치·골드 `bq-unpaid:{계정 id}`. **저장을 보내기 전에 적고 확인되면 지운다** → 답을 못 받거나 새로고침해도 이어서 마무리한다. 마무리는 AppShell의 `settle` |
| `quests.ts` | 날짜 시드 기반 의사난수로 일/주/월 퀘스트 3개씩 생성. 같은 기간에는 퀘스트를 고르는 시드가 같다. 주간 시드는 그 주 월요일 날짜(`src/lib/date.ts`의 `weekStartOf`)라서 **월요일에만** 바뀐다 — 주간 진행도를 세는 기간(월~일)과 같은 기준이다. **"특정 책" 퀘스트(일일 "N쪽까지 읽기"·주간 "N쪽 더 읽기"·월간 "완독하기")는 기간이 시작할 때의 상태로 만든다**: 후보는 읽는 중인 책 + 그 기간에 완독한 책 가운데 기간 시작 전에 서재에 넣은 책(id 순)이고, 목표는 `generateQuests`에 넘긴 `logs`로 기간이 시작할 때 읽은 쪽을 되짚어 계산한다 → 기간 도중에 기록하거나, 기록으로 다 읽거나, 새 책을 넣어도 책·목표가 그대로다. 달라질 수 있는 경우: 후보인 책을 지울 때, 전체 쪽수를 고칠 때, 상태만 바꿀 때(찜↔읽는 중↔완독 — 언제 바꿨는지 기록이 없다. 수정 화면에서 상태만 완독으로 바꿔 읽은 쪽수가 전체 쪽수보다 적은 책은 쪽수 퀘스트 후보에서 빠진다), 기록이 빠졌을 때. 후보를 가릴 때 책을 넣은 날·다 읽은 날은 `localDateOfInstant`가 아니라 항상 한국 날짜(`todayInTimeZone(DEFAULT_TIME_ZONE, …)`)로 바꾼다 — 해외 시간대 기기에서도 서버와 같은 책이 뽑혀야 첫 화면이 어긋나지 않는다. 후보가 없으면 그 자리에 다른 퀘스트가 들어간다. 진행도는 퀘스트의 `bookId`로 센다(제목으로 세면 같은 제목의 책·제목 속 큰따옴표에서 틀린다). "N일 연속 독서"(주간 7일·월간 15일)는 프로필 스트릭이 아니라 **그 기간 안에서 가장 길게 이어 읽은 날 수**(`longestRunInRange`)로 센다 — 스트릭을 쓰면 월요일·1일에 바로 달성된다. 셔플은 시드 기반 Fisher–Yates — **`sort(() => r() - 0.5)` 금지**(정렬 결과가 JS 엔진마다 달라 서버(Node/workerd)와 브라우저(Chrome/Safari)의 퀘스트가 어긋나고 하이드레이션 오류가 난다). **DB 저장 없음 — 클라이언트에서 실시간 계산**. 실제 읽기 통계가 없을 때 `DEFAULT_USER_READING_STATS` 상수를 폴백으로 사용. 메모 퀘스트는 **책 메모만** 집계한다 (`AppShell.refreshNotes`가 `source = 'book'`으로 필터, 외부 메모는 퀘스트·EXP 미반영). |

### 스탯 계산 방식

`AppShell.saveStats(allLogs)`가 `statsFromLogs`(`src/lib/game/stats.ts`)로 `reading_logs.genre`를 직접 집계한다 (books join 없음). 장르별 합산 페이지 ÷ 50 = 스탯값으로 `user_stats`를 덮어쓴다. **기록 전부를 더해서 덮어쓰는 방식이라, 일부만 넘기면 스탯이 줄어든 채 저장된다** — `refreshLogs()`가 전부 받았을 때 돌려주는 목록만 넘긴다(Critical Rules #7). 책을 삭제해도 `reading_logs`의 `genre` 컬럼이 남아있어 스탯이 보존된다.

`saveStats()`는 쪽수 기록(`recordReading`) 시에만 호출된다. 기록을 전부 받지 못했으면(`refreshLogs()`가 `null`) 건너뛰고 다음 기록 때 다시 계산한다. EXP·골드는 `users` 테이블에 누적 저장되므로 삭제와 무관하다.

### 연속 독서 일수 계산 방식

`src/lib/reading/streak.ts`가 `reading_logs.date`로 센다. "읽은 날"은 그날 기록한 쪽수의 합이 1 이상인 날이다 — 통계 탭의 잔디·독서 습관 분석(`analyzeReading`, 최장 기록은 같은 `longestStreak`를 쓴다)과 같은 기준. 날짜는 글자로만 계산해서(`daysBetween`) 기기 시간대와 무관하다.
- **지금 연속 일수**(`current`): 마지막으로 읽은 날이 오늘이나 어제면 그날부터 거꾸로 이어진 날 수, 그저께 이전이면 0. 오늘 아직 안 읽었어도 어제까지 이어졌으면 그대로 보인다(오늘 읽으면 +1). 오늘 화면의 "N일 연속"과 통계 [습관]의 연속 독서·독서 습관 문구가 이 값이다 — 통계는 `StatsTab`이 자기가 받은 기록과 `today` prop으로 센다.
- **최장 연속 일수**(`longest`): 업적·칭호 판단에 쓴다 (`AppShell`의 `bestStreak`). 기록을 일부만 받은 동안(`logsComplete = false`)에는 실제보다 적게 나올 수 있어서, 업적 탭은 `needsAllLogs` 업적(연속 독서 5개)을 미달성으로 단정하지 않고 "불러오는 중"으로 보여 준다(일부만으로 이미 달성이면 달성은 확실하므로 그대로 표시). 칭호(`iron_will`)는 한 번 주면 DB에 남으므로 `recordReading`이 **전부 받은 기록**으로만 판단한다 — 못 받았으면 그 기록 때는 건너뛰고 다음 기록 때 다시 본다.
- **저장**: `AppShell.saveStreak(allLogs)`가 `latestRun`으로 "마지막으로 읽은 날 + 그날까지 이어진 날 수"를 `users.last_read_date`·`users.streak`에 쓴다. `saveStats`와 같이 `syncLogsAndStats` 안에서, 기록을 전부 받았을 때만 돈다. 앱 화면은 이 저장값을 읽지 않는다.
- 알려진 한계: 기록의 날짜는 기록한 순간 그 기기의 날짜다. 시간이 빠른 나라로 옮겨 날짜 하나를 건너뛰면(예: LA 22일에 기록 → 서울 도착하니 24일) 끊긴 것으로 센다. 반대로 옮겨 같은 날짜가 두 번 오면 그날은 하루로 센다.

### 화면 이동과 뒤로 가기

하단 메뉴는 5개다: `TabId` = `"today" | "library" | "record" | "notes" | "adventure"` (`src/components/ui/BottomNav.tsx`). 2026-12-26에 디자인을 "하루의 궤적"(Codex 시안 ③)으로 바꾸면서 7개에서 줄였다 — 통계는 [기록] 안, 상점·업적은 [모험] 안, 퀘스트는 [오늘]·[모험]에 있다.

- AppShell의 `routes`가 쌓아 둔 화면 목록이다(맨 아래 "오늘", 맨 위가 보이는 화면). `open()`으로 쌓고 `back()`으로 걷어 낸다. 쌓여 있는 화면은 `hidden`으로 숨기기만 해서, 돌아왔을 때 필터·펼친 목록이 그대로다. 스크롤 자리는 AppShell이 화면마다 기억한다. `kept()`/`shown()`이 그 판단이다.
- 휴대폰 "뒤로"(`src/lib/back-stack.ts`): 앱은 주소가 하나라서, 닫을 수 있는 것(다른 화면·창)이 열릴 때마다 브라우저 기록을 한 칸씩 쌓고 뒤로를 누르면 맨 위부터 닫는다. 화면은 `under=true`라 언제나 창보다 아래다. 닫는 함수가 `false`를 돌려주면(저장 중, "버릴까요?"를 띄운 경우) 그대로 두고 그 아래도 닫지 않는다.
- 창은 `Sheet`(`src/components/ui/kit.tsx`) 하나로 만든다: `variant` = 아래에서 올라오는 창(기본) / `full`(화면 전체, 글쓰기) / `confirm`. 뒤로·Esc·바깥 누르기, 뒤 화면 스크롤 막기, 초점 옮기기·가두기·되돌리기가 들어 있다. 저장 중에는 `busy`를 준다.
- 모든 화면·창은 AppShell에서 `next/dynamic`으로 나중에 불러온다(오늘·서재·책 상세·쪽수 입력·결과 화면만 첫 화면에 포함). 첫 화면이 뜨고 2초 뒤 미리 받아 둔다. **창에는 `loading`을 꼭 준다** — 없으면 처음 열 때 화면 전체가 `loading.tsx`로 바뀐다. Recharts(`StatsTab`)·d3-force(`NotesTab`) 같은 무거운 라이브러리는 첫 화면에 넣지 않는다.

### AppShell 콜백 구조

game economy를 바꿀 때는 반드시 AppShell 콜백을 쓴다. 저장 요청은 `trySave`(`src/lib/supabase/try-save.ts`)로 보내 **됐다 / 안 됐다(4xx) / 모른다(답을 못 받음)** 셋으로 나눈다 — "모른다"를 "안 됐다"로 여기면 두 번 저장하거나 이미 저장된 것을 되돌리게 된다.

- `recordReading(bookId, toPage, targetDate)` — 쪽수 기록의 전부. 적어 두기(`writePendingLog`) → 독서 기록 INSERT(화면이 만든 id) → 책 위치 UPDATE(읽은 쪽·전체 쪽·상태가 화면과 같을 때만) → `settleLog`(책 위치까지 저장됐으면 보상을 "줄 것"으로 옮겨 적고, 아니면 기록을 지운다) → `settleItems`(경험치·골드) → `syncLogsAndStats()` + 칭호. 앞 단계가 저장된 것을 확인한 뒤에만 다음으로 간다. 답을 못 받으면 책 위치를 다시 읽어 확인하고, 같은 쪽에서 시작한 다른 기록이 있으면 다른 기기가 한 것으로 본다. 저장되지 않은 것 같아도 **답을 막 못 받은 기록은 바로 지우지 않는다**(뒤늦게 저장될 수 있다) — 같은 것을 다시 누르면 같은 id로 이어서 하고(23505 = 이미 있음), 아니면 20초 뒤나 다음 기록·구매 전에 `recoverLog`가 정리한다. 보상 계산은 입력 창 미리보기와 같은 `readingReward`(`src/lib/reading/progress.ts`)다.
- `changeProfile(change, onTry, triedBefore)` — exp·gold·level 저장. 화면 값이 아니라 DB 값을 새로 읽어 거기에 더하고, 그 값 그대로일 때만 고친다(아니면 다시 읽어 최대 3번). 보내기 전에 그 값을 `onTry`로 알려 적어 두게 한다 — 다시 읽은 값이 그중 하나면 이미 저장된 것이다.
- `settle()` — 적어 둔 것을 앱을 열 때·돌아올 때·인터넷이 다시 연결될 때 마무리한다. 기록·구매·마무리는 `locked`(`navigator.locks`, 최대 30초 기다림)로 창이 여러 개여도 한 번에 하나만 한다. `locked` 안에서 다시 `locked`를 부르면 멈추므로, `settleLog`·`recoverLog`·`settleItems`는 이미 `locked` 안인 곳에서만 부른다.
- `syncLogsAndStats()` — `refreshLogs()`로 기록 전부를 한 번 받아 화면에 반영 → 그 목록으로 `saveStats()`·`saveStreak()`를 동시에. 한 번에 하나씩 돈다 — 겹치면 먼저 시작해 늦게 끝난 쪽(새 기록이 빠진 합계)이 스탯을 덮어쓸 수 있다. 요청마다 30초 시간 제한(`withTimeout`)을 건다.
- `handleEquipmentPurchase(slot, tier, price)` — 골드를 빼기 전에 "돌려줄 골드"로 먼저 적는다(`taken`: 골드가 실제로 빠졌는지, `unless`: 이 장비나 더 높은 등급이 저장돼 있으면 산 것) → 골드 차감 → 장비 저장(지금 등급이 화면과 같을 때만) → 저장되면 적은 것을 지운다. 시작할 때 이미 그 등급이면(지난번 구매가 실은 됐던 것) 골드를 또 빼지 않는다. 어디서 끊겨도 장비가 있으면 산 것으로, 없으면 골드를 돌려주는 것으로 끝난다.
- `handleTitleChange(titleId)` — 칭호 선택 즉시 반영.
- `refreshBooks()` — books 변경 후 다시 조회. 늦게 온 옛 목록이 새 목록을 덮지 않게 요청 번호를 비교한다. `refreshNotes()` — 책 메모(서재·퀘스트·업적용).
- 알려진 한계: 여러 테이블을 한 번에 저장하는 DB 함수가 아니라 차례로 저장하고, 서버에는 "이 보상을 이미 줬다"는 표시가 없다. 그래서 답을 못 받은 바로 그 순간 다른 기기가 같은 계정의 골드·경험치를 바꾸면 보상이 한 번 더 들어가거나 빠질 수 있다(없애려면 요청 id를 남기는 DB 함수가 필요하다). 두 기기가 동시에 기록하면 스탯 합계는 다음 기록 때 맞춰진다.

### 탭 구조

- **오늘** (`src/components/today/TodayTab.tsx`) — 첫 화면(서버가 먼저 그린다 → 날짜는 `today` prop, 시각→날짜는 `useDateOfInstant()`만). 오늘 읽은 쪽수·이번 주 막대 → 빠른 메모(`QuickMemoRows` — 쓰다 만 글이 있으면 "쓰던 메모 이어 쓰기", 공유받은 글이 있으면 한 줄 더) → 읽는 중인 책(＋ 기록 / 메모) → 오늘의 기록(독서·일기·메모·완독) → 오늘의 성장(퀘스트) → 다시 펼쳐 보기(7일 이상 안 연 책 또는 예전 메모). 예전의 "잊은 책" 팝업은 없앴다.
- **서재** (`src/components/tabs/LibraryTab.tsx`) — 검색, 읽는 중/읽을 책/완독/전체, 정렬(최근 읽은 순·목표일·제목…). 줄을 누르면 책 상세. 관련 창은 `src/components/library/`:
  - `BookDetail` — 책 상세 화면. 진행률, 읽은 곳 기록, 독서 기록, 완독 목표일, 책 메모, "…" 책 관리(정보 수정·삭제). 책을 지우면 그 책의 메모도 `ON DELETE CASCADE`로 지워지므로(12번을 실행한 DB에서는 휴지통에 담긴다) 메모 수를 알리고, 지운 뒤 `refreshBooks`+`refreshNotes`를 부른다.
  - `ReadingLogSheet` — "몇 쪽까지 읽으셨나요?"(쪽 또는 %). 저장은 `recordReading`. 목표일은 바꿨을 때만 확인한다(지난 목표일이 기록을 막지 않게).
  - `RewardSheet` — 능력치·레벨이 오르거나 완독·새 칭호일 때만 캐릭터와 함께 보여 주는 결과 화면. 평소 기록은 짧은 알림으로 끝난다.
  - `BookForms` — `EditBookSheet`(고친 칸만 보낸다. 완독 상태 변경 시 `completed_at` 자동. `total_pages`는 `read_pages` 미만 불가), 목표일, 삭제 확인, 도서 정보. 목표일은 당일 포함 `daysLeft + 1`일로 하루 쪽수를 나눈다(`src/lib/reading/progress.ts`).
  - `AddBookSheet` — 카카오 검색 또는 직접 입력. 저장 중에는 뒤로도 막힌다.
  - **이미 읽은 페이지**: 책 추가 시 `prior_pages` 필드로 기존 진행도 입력 가능. `books.read_pages`에 직접 저장하며 `reading_logs`를 생성하지 않으므로 EXP/골드/스탯에 반영되지 않는다.
  - **카카오 검색 연동**: 검색 → 선택 시 제목/저자/출판사/표지/ISBN 자동 입력 + `/api/books/page-info`에서 페이지 수를 가져와 `total_pages` 자동 설정. 우선순위: 국립중앙도서관 페이지 수(`official_pages`) → 커뮤니티 다수결 값 → 직접 입력. 두 값은 **따로 요청**한다(`?source=community` 빠름 / `?source=nl` 0.5~5초) — 커뮤니티 값을 먼저 채우고 국립중앙도서관 값은 오는 대로 덮는다. 그사이 사용자가 쪽수를 직접 고치거나 칩을 누르면(`pagesTouchedRef`) 늦게 온 값으로 덮어쓰지 않는다. 다른 책을 고르면 쪽수를 0으로 비우고, 쪽수가 비어 있으면 저장되지 않는다(`required`). 늦게 온 카카오 검색 결과는 `searchSeqRef`로 버린다. 저장 중에는 취소 버튼이 잠긴다. 두 값이 다르면 힌트의 "적용"/칩 버튼으로 바꿀 수 있다. 국립중앙도서관 값을 보여주는 힌트에는 이용약관상 "출처: 국립중앙도서관 OpenAPI" 표시가 필수다.
- **`MemoModal.tsx`** — 책 한 권의 메모 창(쓰기 + 목록). 입력창 아래: 사진 첨부 · 글자 추출 · 할 일 · 메모 연결 → 위치(숫자 + [쪽|%]) · 나만 보기/공개 → 저장. 저장 시 `source`를 지정하지 않아 DB 기본값 `'book'`이 들어가고, 저장 직후 `autoTag([id])`. 목록의 메모를 누르면 메모 상세이고 **수정·공유·연결·삭제는 거기서 한다**.
  - **쓰던 메모 지키기** (`src/components/notes/memo-draft.ts`): 계정·책별로 `localStorage`(`bq-memo-draft:{계정 id}:{책 id|none}`)에 임시 저장한다. 보이던 단위(쪽/%)도 함께 남긴다. 저장이 끝나면 "저장을 시작할 때의 글"만 지우고, 같은 책을 탭 두 개로 열어 둘 다 쓰면 나중에 쓰기 시작한 탭은 다른 칸(끝에 `:2`, `:3`…)에 따로 남긴다.
  - **사진에서 글 가져오기** (`src/components/notes/PhotoTextModal.tsx`, z-[60], 값·계산은 `src/lib/photo-text.ts`): 책 사진을 고르면(숨은 `<input type="file" accept="image/*">` — 휴대폰에서는 카메라·사진첩을 고르는 창이 뜬다) 사진 위에서 **손가락으로 끌어 네모를 고르고** "이 부분 읽기"를 누른다. 고른 부분만 캔버스로 잘라 JPEG로 만들어 `/api/notes/photo-text`에 보내고, 읽은 글은 고칠 수 있는 칸에 보여 준 뒤 "메모에 넣기"로 입력창의 **쓰던 글 뒤에 이어 붙인다**(덮어쓰지 않음). 저장은 평소처럼 사용자가 직접 누른다 — 사진도 읽은 글도 따로 저장하지 않는다. 같은 사진에서 여러 군데를 차례로 읽으면 읽은 글이 줄을 바꿔 쌓이고, "다른 사진"을 골라도 읽어 둔 글은 남는다(글은 MemoModal의 `photoText`가 들고 있고, 사진이 바뀌면 `key`로 창을 새로 그려 고른 네모만 초기화한다 — 두 쪽에 걸친 문장을 한 메모로 만들 수 있게). ✕로 닫으면 읽어 둔 글은 버린다. 고른 사진은 메모 창이 열려 있는 동안만 기억한다(object URL, 창을 닫으면 지움).
    - **밑줄을 자동으로 찾지 않고 직접 고르게 한 이유** (2026-12-23 가짜 책 사진 시험): 무료 모델(Gemma 4)은 페이지 전체에서 밑줄·형광펜 문장을 골라내지 못했다(연필 밑줄은 못 찾고, 표시 없는 문장을 고르기도 함). 반대로 몇 줄만 잘라 주면 글자를 거의 그대로 읽었다. Llama 4 Scout·Mistral Small 3.1은 더 부정확했다. 자동 찾기를 다시 시도하려면 모델부터 바꿔서 시험할 것.
    - **보내는 그림 크기** (`cropPixels`): 넓은 네모는 약 1024×1024(`PHOTO_MAX_PIXELS`), 길쭉한 네모는 긴 변 1536(`PHOTO_MAX_EDGE`)까지, 작은 사진은 2배까지 키운다 — 한 줄만 길쭉하게 고르면 긴 변 1024 이하에서 한 글자씩 틀렸고 1536부터 맞았다(잘라 둔 그림으로 시험했을 때. 프리뷰에서 직접 끌어 고른 한 줄은 1536에서도 두 번 중 한 번 같은 글자가 틀렸다 — "뒤면"→"되면". 한 줄만 고르는 경우가 가장 약하다). 그림을 키워도 AI 토큰은 같다(약 450~500). 파일이 한도(`PHOTO_MAX_DATA_URL_CHARS`, 그림 약 300KB)를 넘으면 화질을 낮추고 그래도 넘으면 크기를 줄여 다시 만든다.
    - **알려진 한계**: 네모 가장자리에 반쯤 걸린 줄은 AI가 가끔 없는 문장으로 지어낸다(프리뷰에서 한 번 확인 — "다시 돌아오지 않는다…"가 걸린 줄을 "다시 돌아오시기를 기다린다."로). 지시문을 더 엄하게 바꾼 두 가지는 나아지지 않고 다른 글자를 틀리게 해서 버렸다. 그래서 화면 안내("줄이 반쯤 잘리지 않게")와 읽은 글을 고치는 칸으로 막는다 — 읽은 글을 확인 없이 바로 저장하게 바꾸지 말 것.
    - 바깥을 누르거나 Esc로 닫는 것은 읽는 중이 아니고 읽어 둔 글이 없을 때만 된다(실수로 글이 사라지지 않게, 그때는 한 번 물어본다 — 다음 부분을 읽는 중이면 "메모에 넣기"는 다 읽을 때까지 잠긴다). 저장 중에는 "사진에서 가져오기" 버튼이 잠기고, 저장이 끝나면 **저장을 시작할 때의 글만** 입력창에서 비운다(그사이 들어온 글, 그사이 바꾼 위치·공개 설정은 남김).
    - 사진은 `<img>`로만 보여 주고 자를 때만 작은 캔버스에 그린다(1,200만 화소 사진을 통째로 캔버스에 올리지 않게). 네모는 그림에 대한 비율(0~1)로 기억해서 화면에 줄어들어 보여도 원본 좌표와 맞는다. 끌 수 있는 영역에만 `touch-none`을 건다.
    - 읽은 글의 `[[ ]]`는 `cleanPhotoText`가 한 겹(`[ ]`)으로 바꾼다 — 사진 속 글자가 우연히 메모 연결 문법으로 처리되지 않게.
- **`NotesTab.tsx`** — 노트 탭. 책 메모와 외부 메모를 한 목록(최신순, 고정한 메모가 맨 위 — `pinnedFirst`, `NoteRow`)으로 보고, 출처·책·태그로 거른다. Claude나 다른 앱에서 온 글이 하나라도 있으면 [전체 · 내 글 · Claude · 기타]로도 나눈다(`noteWriter`, 고른 것은 계정별 `localStorage`. 태그·책으로 모아 봐도 그대로다. "골라 보기"의 숫자도 고른 사람의 글로 세고, 다른 사람의 글까지 하면 더 있을 때 결과 위에 "전체에서 보기 (n개)"가 나온다). "+"는 어디에 쓸지 고른 뒤(`NewNoteSheet`) 책이면 MemoModal, 아니면 외부 메모(`source_app: 'manual'`, 화면 이름은 "책 없이 쓴 메모"). 검색은 본문·책 제목·태그이고 일기도 함께 찾는다(출처를 고르면 일기는 빠진다). 찾는 중에는 고정과 상관없이 최신순이고 "메모 n개 · 일기 m개"를 보여 준다. 메모 데이터는 `useNoteGraph`로 직접 받는다.
  - **메모 창들의 공용 동작** (`src/components/notes/useNoteWindows.tsx`): 상세(`NoteDetailModal`) → 수정(`NoteEditSheet`) / 연결 관리 / 책으로 옮기기 / 삭제. 노트 탭·MemoModal·`NoteViewer`(오늘·책 상세에서 메모 열기)가 함께 쓴다. 겹치는 순서는 부른 창 < 상세(+5) < 나머지(+10).
  - **조회 실패와 빈 목록을 구분한다**: `fetchNoteGraph`는 끝까지 못 받으면 `null`이고, `useNoteGraph`는 보이던 목록을 그대로 둔 채 다시 연결되면 다시 받는다. 처음부터 못 받았으면 `failed` → "다시 불러오기"를 보여 준다(빈 화면이나 새 일기 칸을 보여 주지 않는다).
  - **책으로 옮기기**: 외부 메모 행의 `source`·`book_id`·위치만 바꾼다(복사 아님) → id가 같아서 쓴 시각·태그·`note_links`·`[[링크]]`가 그대로 남는다. `.eq("source","external")` 조건으로 고치므로 다른 기기에서 이미 옮긴 메모는 0줄이 되고 덮어쓰지 않는다. 옮긴 뒤 AppShell의 `refreshNotes`(`onMemoChange`)를 불러 서재 카드의 메모 수를 맞춘다. 옮긴 메모는 책 메모라서 쓴 날짜 기준으로 메모 퀘스트에 들어간다. 옮긴 직후 8초 동안만 "되돌리기"가 뜬다(그 뒤에는 되돌리는 화면이 없고, 커넥터에도 없다). 되돌리면 공개 여부도 옮기기 전 값으로 돌아간다. 옮긴 뒤 목록을 다시 받고 나서 창을 닫는다(바로 수정하면 새 위치가 지워지므로. 외부 메모 수정·삭제는 `.eq("source","external")`, 책 메모(MemoModal) 수정·삭제는 `.eq("book_id", 그 책)`을 함께 걸어서, 다른 기기에서 옮긴 메모를 예전 화면에서 고치거나 지우지 않는다.
  - **메모 위치(쪽수·퍼센트)**: 표시·입력 확인은 `src/lib/memo-position.ts` 한 곳(`positionLabel`/`parsePosition`)에서 한다. 새 화면에서 `note.page`를 직접 쓰지 말고 `positionLabel(note)`을 쓴다. 0%도 위치이므로 참/거짓으로 검사하지 않는다. 처음 보이는 단위는 그 책에서 가장 최근에 쓴 단위(`usualUnit`).
  - **연결해서 읽기** (`TagThreadModal`, 계산은 `src/lib/tag-thread.ts`의 `buildTagThread`): 태그를 여러 개 골라 책 메모·외부 메모·일기를 글 전체로 한 줄에 이어 읽는 보기 전용 창(z-50, 메모를 누르면 `NoteDetailModal` z-[55]). 태그가 2개 이상이면 "하나라도 있는 메모"(기본)/"모두 있는 메모", 순서는 오래된 글부터(기본)/최신 글부터. 날짜는 `noteDate`(일기=`record_date`, 나머지=쓴 날의 로컬 날짜) 기준이고, 앞 기록과 7일 이상 떨어지면 "⋯ 39일 뒤"를 넣는다. 입구 4곳: 태그 줄의 "연결해서 읽기", 있는 태그로 검색했을 때의 "연결해서 읽기", 연결 지도의 태그 별자리(지도 아래 버튼, `onReadTag`), 연결 지도에서 별·태그 선 두 번 탭. 연결 지도의 **책 별**(두 번 탭 또는 카드의 "이 책 메모 연결해서 읽기", `onReadBook`)에서는 태그 대신 그 책의 메모를 모두 읽는다(`bookId` prop, `buildBookThread` — 태그 고르기는 숨기고 메모마다 위치만 표시, "쓴 날짜순"(기본)/"쪽수순"(`buildBookPlaces` — 퍼센트는 `books.total_pages`로 환산해 쪽수와 한 줄로, 전체 쪽수가 1이거나 메모 쪽수보다 작으면 쪽수 → 퍼센트 순, 위치 없는 메모는 맨 뒤 "쪽수 없음"), "연결된 메모만" 필터와 무관하게 전부). 🔗 직접 연결(`note_links`)이 아니라 **태그**로 모은다. DB에 저장하지 않는다.
  - **메모 모아서 공유** (`ThreadMemosModal`, 글은 `src/lib/thread-share.ts`의 `buildMemosText`): "연결해서 읽기" 창 맨 아래 왼쪽 버튼. AI 없이 메모 원문을 읽던 순서 그대로 번호·책·위치·날짜를 붙이고 줄(──────────)로 나눠 한 글로 만든다. 넣을 메모를 고를 수 있고(처음엔 모두), 글을 직접 고치면 고르기는 잠긴다("↺ 처음 글로"로 풀림). 고른 것·고친 글은 메모·순서·책 이름이 같으면 새로고침 전까지 남는다. 일기는 언제나 뺀다.
  - **메모 하나 공유** (`ShareNoteButton`, 글은 `thread-share.ts`의 `buildNoteText`, 보내기는 `src/lib/share.ts`의 `shareText`): 메모 상세의 "공유" 버튼. 책 메모는 책 이름·위치와 따옴표를 붙이고 외부 메모는 본문만 보낸다(둘 다 끝에 서명 한 줄). 일기와 글 없이 사진만 있는 메모에는 나오지 않고, 사진이 있는 메모면 버튼 이름이 "글만 공유"다(사진은 보내지 않는다). 공유 창을 그냥 닫으면 복사하지 않는다(공유 창이 없거나 막혔을 때만 복사).
  - 두 공유 창의 틀(글 칸·공유·복사·Esc)은 `ShareTextSheet`(z-[55]) 하나다. 일기·사진만 있는 메모 빼기(`shareableNotes`), 빠진 것 알리기(`leftOutLabel`), 제목 줄 태그 거르기(`shareTags`)도 `thread-share.ts` 한 곳에 있다 — 새 공유 기능도 이 둘을 쓸 것.
  - **요약해서 공유** (`ThreadSummaryModal`, 계산·프롬프트는 `src/lib/thread-summary.ts`): "연결해서 읽기" 창 맨 아래 오른쪽 버튼. 누르면 `/api/notes/summary`를 한 번 불러 "제목 줄 + 요약 2~3문장 + 핵심 최대 5개 + Book Quest에서 정리"라는 글을 만들고, 사용자가 고친 뒤 `navigator.share`(없거나 막히면 클립보드 복사)로 보낸다. **일기는 `journal_ai` 설정과 상관없이 언제나 뺀다**(밖으로 나가는 글이라서 — 화면과 서버가 각각 거른다). 일기에만 붙은 태그도 제목·요청에서 뺀다(`shareTags`). 글자 합계 60자 미만이면 AI를 부르지 않는다. 결과는 DB에 저장하지 않고 새로고침 전까지만 기억한다(메모 id·본문·책과 제목 줄이 같으면 다시 부르지 않고 고친 글도 남는다. 만드는 중에 닫았다 열어도 요청은 하나).
  - **그때의 내 생각**: 14일 넘은 메모 중 하나를 날짜 시드로 골라 목록 끝에 보여 준다(같은 날엔 같은 메모, 검색·필터 중엔 숨김).
- **메모 도구** (2026-12-26, DB는 12번) — 메모·일기를 쓰는 창(`MemoModal`·`LooseNoteSheet`·`NoteEditSheet`·`JournalEditor`)이 모두 같은 부품을 쓴다.
  - **저장 전 DB인지** (`src/lib/memo-tools.ts`의 `useMemoTools()`): `rev` 칸을 한 번 조회해 있으면 true, 없으면(42703) false, 모르면 null. **true일 때만** 고정·사진·휴지통을 보여 주고 새 칸을 보낸다.
  - **동시 수정** (`src/lib/note-save.ts`): 창을 열 때의 글(`baseOf`)을 기억했다가 `rev`가 그대로일 때만 고친다. 0줄이면 다시 읽어 — 내가 보낸 글이 이미 들어가 있으면(답만 못 받음) 저장된 것으로, 서로 다른 칸을 고쳤으면 합쳐서 다시, 같은 칸이면 `ConflictSheet`(두 글을 보여 주고 "두 글을 합쳐서 편집"/"먼저 저장된 글 덮어쓰기"/"편집 화면으로 돌아가기")를 띄운다. 어느 쪽도 고르기 전에는 아무것도 바꾸지 않는다. **덮어쓰기는 창에 보인 내 글·기분·사진을 모두 보낸다**(바꾼 칸만 보내면 두 기기의 것이 섞여, 고른 것과 다른 글이 남거나 못 본 글이 공개된다). 공개로 바꿀 때는 글을 안 고쳤어도 `rev`를 본다. 합친 결과가 빈 기록이 되면 합치지 않고 묻는다.
  - **새로 넣기** (`insertNote`): 초안에 메모 id와 보낸 내용(`tried`, `signOf`)을 남긴다. 같은 id가 이미 있으면(23505) — 보낸 적 있는 것이 지금 글뿐이거나 이미 같으면 저장된 것, DB에 내가 보낸 그대로 있으면(`rev` 1) 지금 글로 맞추고, 그 밖에는 `conflict` → 새 메모 창은 먼저 저장된 메모를 두고 **새 메모로 하나 더** 넣는다(`SPLIT_NOTICE`). 다시 보낼 때 공개로 바꾸지 않는다. 초안을 다른 탭이 고쳤거나 저장했으면 새 id를 쓴다.
  - **체크리스트** (`src/lib/rich-text.ts`): 본문에 `- [ ] 할 일` / `- [x] 할 일`로 저장한다(칸을 따로 만들지 않아 커넥터·검색·백업에 그대로 통한다). 누르면 `useNoteGraph.toggleCheck`가 그 줄만 바꾼다 — 줄 번호와 글이 모두 맞을 때만(다른 기기에서 줄이 밀렸으면 바꾸지 않고 알린다).
  - **웹 주소**: `NoteText`가 누를 수 있는 링크로 그린다. 미리보기를 만들려고 주소를 밖으로 보내지 않는다.
  - **사진** (`src/lib/note-photos.ts`, `NotePhotos.tsx`, `useWritingTools.tsx`): 메모 하나에 6장. 화면에서 줄여 JPEG로 만든 뒤(위치 정보도 함께 사라진다) 큰 그림과 목록용 `_s.jpg`를 `note-photos/{계정 id}/`에 올리고 1시간짜리 주소로 보여 준다. 고르는 즉시 올리고 초안에 경로를 남긴다. **메모에서 빼도 파일은 바로 지우지 않는다**(다른 탭의 초안·되돌리기가 쓸 수 있다) — 올린 지 90일이 넘고 메모·휴지통 어디에도 없는 파일만 `unused_note_photos()`로 찾아, 이 기기의 초안에 든 것은 빼고 치운다(다른 기기에 90일 넘게 둔 초안의 사진은 지워질 수 있다). 올리는 중에 새 메모 창을 닫으면 한 번 알리고, 다시 닫으면 그 사진은 버린다. 일기는 다른 날에 다녀와도 그날에 붙는다(`openEditors`, 버렸으면 `discards`로 막는다). 붙어 있는 사진은 Storage 정책이 지우기를 막는다. 사진만 있는 메모의 본문은 "사진 메모"(`PHOTO_ONLY_TEXT`)이고 화면에는 그리지 않는다(`bodyOf`). 사진은 AI·커넥터·공유 글에 들어가지 않는다.
  - **휴지통** (`src/lib/note-trash.ts`, `TrashSheet`): 설정과 노트의 "골라 보기"에서 연다. 30일. 지운 직후 8초는 `UndoDelete`("되돌리기", AppShell이 하나만 그린다. 지우는 쪽은 `offerUndo(id, "메모")`). 완전히 지우기는 화면에서 본 것까지만 된다(`p_seen` — 그 뒤 다른 기기에서 되돌려 고치고 다시 지운 메모는 남는다). 휴지통 안의 말은 "복원", 지운 직후 알림은 "되돌리기". 책을 지우면 그 메모도 휴지통에 담기고, 복원하면 책 없는 메모가 되면서 글 끝에 「책 제목」 p.98이 붙는다. 그날 새로 쓴 일기가 있으면 이어 붙일지 묻는다. 30일 지난 것은 앱을 열고 8초 뒤 `cleanOldTrash()`가 치운다(앱을 안 열면 그대로 남는다).
  - **빠른 메모·공유 받기**: `QuickMemo`(= `LooseNoteSheet`)를 AppShell의 `quickSlot`으로 연다. 다른 앱의 "공유" → `POST /share`(`src/app/share/route.ts`, 서버에 남기지 않고 이 기기 `localStorage`의 `bq-shared`에 적는 화면을 돌려준다) → 첫 화면에서 `moveShared()`가 `SHARED_SLOT` 초안으로 옮기고(옮긴 것만 지운다) 창을 연다. 받은 글에는 그때 이 브라우저를 쓰던 계정(`bq-last-user`)을 함께 적어 다른 계정에는 주지 않는다 — 같은 탭에서 받아 로그인까지 온 글은 로그인한 사람 것이다(`bq-shared-ids`). 적지 못하면(저장 공간 부족) `/share`가 넘어가지 않고 글을 보여 준다. **저장은 사용자가 직접** 누른다. 글과 주소만 받는다(사진 공유는 안 됨). 아이폰은 지원하지 않는다(Safari에 이 기능이 없다).
  - **백업** (`BackupSheet`, `src/lib/backup.ts`, `src/lib/zip.ts`): 메모.md·일기.md·backup.json(원하면 사진)을 zip으로 만들어 내려받는다. zip은 압축 없이 직접 만든다(라이브러리 없음). 메모·연결·책·기록·사진 가운데 하나라도 끝까지 못 받거나, 받는 사이 책·메모가 지워져 서로 맞지 않으면(`matched`) 파일을 만들지 않는다. 보관함에 파일이 없는 사진은 빼고 몇 장인지 알린다. 휴지통은 넣지 않는다. 다시 넣기(복원) 기능은 없다.
- **`RecordTab.tsx`** — 기록 탭. [일기 · 타임라인 · 주간 회고 · 통계]. 어느 화면·날짜인지는 AppShell의 `routes`가 들고 있다. 일기는 `reading_notes`의 `source='journal'` 행이라 `useNoteGraph`로 메모와 같이 불러오고, 독서 기록·책·칭호는 props로 받는다. 컴포넌트는 `src/components/record/`, 계산은 `src/lib/journal.ts`와 `src/lib/record/`.
  - **일기** (`JournalEditor`): 이미 쓴 일기는 읽는 모습, "수정"·"일기 쓰기"를 누르면 쓰는 모습. 기분 5단계(`MOODS`, `MoodFace`), 본문, 하루에 하나, 미래 불가. 쓰는 중인 내용은 계정·날짜별 `localStorage`(`bq-journal-draft:{계정 id}:{날짜}`)에 남는다. 저장 요청 중에 더 쓴 글자는 초안으로 남기고, UPDATE가 0행이면(다른 기기에서 삭제) 초안을 남긴 채 새 기록으로 다시 연다. 본문을 고쳐 저장하면 `tags`를 NULL로 비우고 다시 붙인다. **일기는 EXP·골드를 주지 않는다.** 아래에 "이날의 기록"(`DayEvents`)과 "과거의 나 만나기"가 이어진다.
  - **과거의 나 만나기** (`PastMe`, `pastMoments`): 고른 날짜의 n년 전(최대 5년)·한 달 전·일주일 전 같은 날의 일기·독서·메모·완독. 하나도 없으면 14일 이상 지난 일기·메모 하나를 날짜 시드로(`randomPastNote`, 같은 날엔 같은 기록). 그날 일기에 태그가 있으면 "이어지는 예전 기록"(같은 태그, `tagRelated`).
  - **타임라인** (`TimelineView`, `buildTimeline`): 날짜별 일기(`record_date`)·독서 기록(`reading_logs.date`, 책별 합계)·메모(`created_at`의 로컬 날짜)·완독(`completed_at`)·칭호(`unlocked_at`). 기록 있는 날만 14일씩 "더 보기", 필터 칩(전체/일기/독서/메모), 하루 메모는 3개까지 보이고 나머지는 펼친다. 위에 기분 달력(월 이동·접기) — 칸을 누르면 그날 하루 기록으로 이동. 완독을 해제하면 `completed_at`이 사라져 타임라인에서도 빠진다(이력 따로 없음).
  - **회고** (`WeeklyReviewView`): 주(월~일) 이동. 숫자 요약(쪽수·읽은 날·완독·일기 쓴 날·메모·기분 흐름·자주 나온 태그)은 화면에서 `buildWeekFacts`로 바로 계산(AI 없음). AI 회고는 **버튼을 눌렀을 때만** `/api/review/weekly`로 만들고 `weekly_reviews`에 저장해 다시 볼 때는 DB에서 읽기만 한다.
  - **일기 개인정보 규칙**: ① DB CHECK로 `is_public=false` 고정 (+ 공개 읽기 정책이 있는 DB라면 거기서도 제외) ② 커넥터 함수가 일기를 검색·연결하지 못함(연결 개수에도 안 셈) ③ 일기를 가리키는 `[[링크]]` 라벨은 본문이 아니라 날짜만(`makeWikiToken` — 본문 앞부분이 공개 메모·커넥터가 읽는 메모에 복사되지 않게) ④ "일기 본문도 AI에 보내기" 설정은 **계정 설정 `users.journal_ai`**(기본 켜짐, `src/lib/journal-settings.ts`의 `fetchJournalAi`/`saveJournalAi`, 화면에서는 `useNoteGraph`가 메모와 함께 읽어 `journalAi`/`setJournalAi`로 내려 준다)다. 끄면 일기는 자동 태그에서 빠지고 회고에는 일기 본문·일기에서 나온 태그 없이 기분·숫자만 보낸다. **두 API(`/api/notes/tags`, `/api/review/weekly`)가 이 값을 서버에서 직접 다시 확인**하므로 화면이 보낸 값만 믿지 않는다(다른 기기에서 껐을 수 있다). 읽지 못하면 꺼짐으로 본다. ⑤ 일기의 태그는 다른 메모의 태그 후보(AI에 보내는 "이미 쓰는 태그")에 넣지 않는다. **새로 메모를 읽는 커넥터 함수·API를 만들 때는 `source <> 'journal'`을 빼먹지 말 것.**
  - 메모 목록에 일기가 섞이지 않게 `source === "book"` / `"external"`로 가른다(`!== "external"`로 가르면 일기가 책 메모로 들어간다). 태그 검색·같은 태그 메모·연결 지도·메모 잇기 창에는 나온다.
  - **통계** (`StatsTab` → `StatsPages` 독서량 / `StatsHabit` 습관 / `StatsBooks` 책): Supabase를 직접 조회한다(Critical Rules #4, #7). 처음 열 때 `next/dynamic`으로 불러온다.
    - **기간 이동·비교** (`src/lib/reading/periods.ts`의 `getPeriodView(period, offset)`): `offset` 0이 오늘이 포함된 기간이고, ‹ › 버튼으로 이전/다음 날·주·달·해로 옮긴다. 첫 기록보다 앞으로는 못 가고 미래로도 못 간다. 탭을 바꾸면 `offset`은 0으로 돌아간다. 헤드라인은 일간이면 그날 vs 전날, 나머지는 기간 합계 vs 이전 기간이다. **진행 중인 기간은 이전 기간의 "같은 기간"과 비교**한다(예: 이번 주 월~오늘 vs 지난 주 월~같은 요일). 헤드라인 아래 세부 지표 4칸: 일간은 읽은 책/완독/7일 평균/7일 중 읽은 날, 나머지는 읽은 날/하루 평균(지난 일수 기준)/읽은 책/완독. 날짜 범위는 로컬 `YYYY-MM-DD` 문자열이라 문자열 비교(`inRange`)로 판단한다.
    - **독서량 차트**: 일간(기준일까지 7일)/주간(월~일)/월간(주차, 29일 이후는 5주차)/연간(12개월). 막대는 한 가지 색(`--chart-bar`)이고 책별 색 구분은 없다. 막대를 누르면 그 막대만 진하게 표시되고, 아래 "책별 독서량" 목록이 그 기간 것으로 바뀐다. 다시 누르거나 "전체 보기"를 누르면 기간 전체로 돌아간다. 목록은 항상 **읽은 페이지가 많은 순**으로 정렬하고 5권까지만 보여 준 뒤 "더 보기"로 펼친다. 아직 오지 않은 날의 막대는 눌리지 않는다.
    - **막대 선택은 Recharts 이벤트가 아니라 차트 위에 겹친 투명 `<button>`으로 처리**한다 (열 하나에 버튼 하나, 왼쪽은 `Y_AXIS_WIDTH`만큼 비움). Recharts `onClick`의 `activeTooltipIndex`는 hover 상태에 의존해 모바일 첫 탭에서 비어 있을 수 있다. YAxis 너비를 바꾸면 `Y_AXIS_WIDTH`도 같이 바꿀 것.
    - 월별 완독은 `completed_at`(UTC ISO)을 `toLocalDateStr(new Date(...))`로 바꾼 뒤 월을 자른다. 장르 분포의 "선택 기간"은 독서량에서 보고 있는 차트 범위(`view.chartRange`)를 따른다.
    - **나의 독서 습관 / 추천 도서** (`ReadingInsights.tsx`, 분석은 `src/lib/reading/insights.ts`의 `analyzeReading`): 규칙 기반이라 외부 호출·비용이 없다. 최근 4주 읽은 날 수·읽은 날 평균 쪽수·요일 패턴(최근 12주)·장르 비중으로 독서 유형 7가지(견습 모험가/잠든 용사/꾸준한 수도승/몰입형 광전사/주말 원정대/틈새 탐험가/자유로운 여행자) 중 하나를 고르고, 습관 요약·독서법 팁(최대 3개, 14일 이상 기록 없는 "멈춘 책"·장르 편중·3권 이상 병렬 독서·느린 완독도 반영)·독서법 책 한 권을 보여 준다. 추천 도서는 가장 적게 읽은 장르 2권 + 가장 많이 읽은 장르 1권이고(기록이 거의 없으면 장르별 입문 책), 서재에 있는 책(부제 포함 제목 앞부분 일치)과 습관 카드의 독서법 책은 뺀다. "다른 책 보기"로 순환한다. 추천 목록은 `src/lib/reading/book-picks.ts`에 손으로 정리한 실제 국내 출간 도서다 — 책을 바꿀 땐 제목·저자를 국내판과 맞출 것.
- **연결 지도** (`src/components/notes/NoteGraphView.tsx`) — "밤하늘의 별자리". 라이트·다크 모두 지도 안은 밤하늘(방사형 그라데이션 + 고정 시드 먼지별, 일부만 CSS로 반짝임). 책=금백색 기준별, 책 메모=민트 별, 외부 메모=살구색 별(연결이 많을수록 큼). 직접 연결=가는 빛의 실선, 같은 태그=금빛 점선, 같은 책 묶음=희미한 파선. 연결이 0개여도 구조가 보이도록 책 묶음을 넣었다.
  - **Canvas 2D**로 그린다 (`src/lib/note-graph-scene.ts`의 `ConstellationScene`). SVG blur 필터는 iOS에서 느려서 안 쓰고, 빛 번짐은 색별 작은 캔버스를 `drawImage`로 재사용한다. `requestAnimationFrame`은 움직일 게 있을 때만 돌고 가만히 있으면 멈춘다. HiDPI는 2배까지. 글자·선 두께는 화면 px 고정.
  - 배치·물리는 `src/lib/note-graph-layout.ts`의 `buildNoteGraph` (d3-force, 멈춘 시뮬레이션을 돌려준다). 처음 열거나 필터를 바꾸면 300틱으로 자리를 다 잡은 뒤 가운데부터 별이 켜지고 선이 그어진다. 보는 중에 데이터가 바뀌면(자동 태그 도착 등) 이전 위치를 이어받아 물리로 부드럽게 자리 잡는다(새 점은 자기 책·이웃 옆에서 시작).
  - 조작: 빈 곳 끌기=이동, 별 위(12px 안)에서 끌기=별 당기기(이웃이 따라옴, 놓으면 제자리로), 두 손가락/휠=확대, 탭(22px 안 가장 가까운 별)=선택 → 별과 이웃만 밝게·이어진 선을 따라 빛이 한 번 지나감·주변 별자리가 보이게 카메라 이동. 빈 하늘 탭=전체로. 마우스를 올리면 이웃이 밝아진다. 이름표는 우선순위(선택>마우스 올린 별>초점>메모 많은 책>메모)대로 겹치지 않게만 그리고, 메모 이름표는 2.2배 이상 확대하거나 초점 안일 때만.
  - **두 번 탭 = 연결해서 읽기** (`handleDoubleTap`): 메모 별이나 태그 선(14px 안, `scene.hitEdge` — 같은 태그가 있으면 직접 연결 실선도)을 450ms 안에 두 번 누르면 그 태그의 "연결해서 읽기"가 열린다. 묶음을 만드는 태그가 여러 개면 지도 위에서 고르고, 없으면 안내만 보인다. 태그 별자리가 켜져 있으면 별 사이 빈 곳을 눌러도 그 별자리를 읽는다(별자리 밖 메모를 누르면 그 메모의 태그). 책 별은 그 책 메모를 읽는다(별자리가 켜져 있으면 흐려진 책 별을 눌러도 별자리 쪽). 별자리가 꺼져 있을 때 빈 하늘은 보통 탭 그대로. 첫 탭에 카메라가 움직이므로 "무엇을 눌렀는지"는 **첫 탭의 별·선**으로 판단하고, 한 번 탭은 기다리지 않고 바로 반응한다. 창이 뜬 뒤 따라오는 click이 새 창을 누르지 않게 `swallowNextClick`으로 한 번 버린다(빼면 휴대폰에서 메모 상세가 저절로 열린다).
  - 아래 카드의 #태그를 누르면 그 태그의 별만 밝게("태그 별자리", 왼쪽 위 칩 ✕로 끔). 켜져 있는 동안 지도 아래 "연결해서 읽기"가 그 태그를 읽는다. "연결된 메모만 (N)"의 N은 이어진 **메모 수**. `prefers-reduced-motion`이면 연출·물리 없이 바로 보인다.
  - 글자는 배경색 테두리(`strokeText`)로 별 위에서도 읽히게 하고, 화면 맞춤(`computeFit`)에 여백을 둬 가장자리 별빛과 책 이름이 잘리지 않게 한다.
  - 휠 리스너는 passive가 아니어야 해서(`preventDefault` 필요) 캔버스에 `addEventListener`로 직접 등록한다.
- **메모 링크 공용 코드** — `src/lib/notes.ts`(조회·링크 추가/해제·`notesMentioning`·출처 라벨·`friendlyNoteDate`), `src/lib/wikilinks.ts`([[링크]] 파싱), `src/lib/tags.ts`(태그), `src/components/notes/useNoteGraph.ts`(`notes`/`links`/`linkMap`/`noteById`/`refIndex`/`tagIndex`/`taggingIds`/`autoTag`/`linkRefs`/`loaded`/`failed`). 여러 화면이 함께 떠 있을 수 있어서(노트 목록은 뒤에 숨은 채 남는다) 한 곳에서 `reload`하면 떠 있는 다른 화면도 다시 받는다.
- **태그·태그 연결** (`src/lib/tags.ts`, 순수 함수)
  - 메모의 태그 = `tags` 칸(AI 자동/직접 수정) ∪ 본문 속 `#해시태그`(직접 쓴 것, mcp-worker 커넥터가 마지막 줄에 붙인 `#태그`). `noteTags()`로 합쳐 읽는다. 너무 일반적인 태그(독서·메모·생각…)는 `STOP_TAGS`로 버린다.
  - **자동 태그**: `/api/notes/tags`(아래 API 참고). 새 메모 저장 직후 `autoTag([id])`, 그리고 노트 화면·메모 창을 열 때 `tags`가 NULL인 메모를 최근 것부터 4개씩 채운다(커넥터로 들어온 메모도 여기서 태그가 생긴다). 한 페이지(새로고침 전)에서 채우기는 최대 36개, 한 묶음이 하나도 못 채우면 멈춘다. 함께 떠 있는 다른 화면이 이미 요청한 메모는 건너뛰고(실패로 세지 않는다) 태그가 오면 이어 간다. 같은 페이지에서 한 메모는 한 번만 요청하고, 503(AI 없음·태그 칸 없음·무료 한도 소진)이면 그 페이지에서는 더 요청하지 않는다. 결과는 전체를 다시 불러오지 않고 해당 메모의 `tags`만 바꿔 넣는다.
  - 수정 화면에서 태그 입력을 건드리지 않으면 `tags`를 보내지 않는다(아직 NULL이면 AI가 채우도록). 태그를 고치면 그 값으로 저장되고 AI가 덮어쓰지 않는다. 비교 기준은 수정을 시작할 때의 태그다(수정 중에 AI 태그가 도착해도 지우지 않게). 나만→공개로 바꾸면서 태그를 직접 정하지 않으면 `tags`를 NULL로 비우고 공개 후보로 다시 만든다(`autoTag(ids, retry=true)`). **수정 화면(`NoteEditSheet`)은 바꾼 칸만 보낸다** — 그사이 다른 기기에서 비공개로 돌렸거나 위치를 고친 것을 옛 값으로 되돌리지 않게. 예외로 "나만 보기"로 보이면 늘 함께 보낸다(그사이 공개로 바뀐 메모에 비밀 글이 저장되지 않게).
  - 태그 칩·`#태그` 검색은 있는 태그와 똑같으면 정확히 일치(칩 숫자와 결과 수가 같게), 입력 중인 앞부분이면 포함 검색.
  - **책 제목 태그** (`bookTitleTag(title)`): 책 메모의 태그 칩 맨 앞에 초록색 `#책제목`이 항상 보인다(`TagChips`의 `bookTag`). **DB에 저장하지 않고 책 제목에서 그때그때 만든다** — 그래서 예전 메모·Claude로 넣은 메모·옮긴 메모에도 똑같이 보이고, 책 제목을 고치면 같이 바뀌고, AI 태그 자리(최대 3개)를 차지하지 않는다. 부제(`:`·`(`·`[`·` - ` 뒤)와 맨 앞 꼬리표("[세트]"·"(개정판)", 여러 개여도)는 떼고 띄어쓰기·기호를 없앤 뒤 20자로 자른다("사피엔스: 유인원에서…" → `#사피엔스`, "[세트] 토지" → `#토지`). 숫자 사이의 `:`("12:30")는 부제로 보지 않는다. 글자·숫자가 없는 제목은 칩을 그리지 않는다. `STOP_TAGS`로 거르지 않는다(책 이름이므로).
    - **태그 연결에는 넣지 않는다**: `tagIndex`·`topTags`(많이 쓴 태그 줄)·`tagRelated`(같은 태그 메모)·`tagEdges`(연결 지도 금색 점선)·"연결해서 읽기"의 태그 고르기는 예전 그대로 주제 태그만 쓴다. 넣으면 책마다 메모 전부가 서로 이어져 주제 태그의 연결이 묻히고, 같은 책 메모는 이미 책으로 묶여 있다(책별 필터 칩·연결 지도의 책 별). `noteTags()`도 바꾸지 않았다. 자동 태그 API(`/api/notes/tags`)는 계속 책 제목을 태그로 만들지 않는다.
    - 보이는 곳: 노트 목록(누르면 **그 책으로 거르기** `toggleBook` — 태그 검색이 아니라 책 id 기준이라 제목이 같은 책끼리 섞이지 않는다. 다시 누르면 풀림), 책 메모 창·메모 상세·"연결해서 읽기"(표시만). 연결 지도의 메모 카드에는 넣지 않았다(위에 책 이름이 이미 있고, 거기 태그 칩은 태그 별자리를 켜는 버튼이라 눌러도 되는 일이 없는 칩이 된다).
    - 노트 탭 검색창에 `#책제목`을 쳐도 그 책 메모가 나온다(`exactBookTag`/`matchesBookTag`): 어떤 책의 제목 태그와 똑같으면 그 책만, 아니면 입력 중이므로 포함 검색. **똑같은 일반 태그가 있으면 일반 태그 결과만** 보여 준다(위 "칩 숫자와 결과 수가 같게" 규칙을 지키려고).
    - 같은 말을 직접 태그로도 달아 둔 메모는 칩이 두 번 보이지 않게 책 제목 태그 쪽만 그린다.
  - **태그 연결은 저장하지 않고 계산**한다 — `tagRelated()`(겹치는 태그 많은 순, 직접 연결은 뺌)로 카드·메모 상세의 "🏷 같은 태그 메모", `tagEdges()`(태그마다 메모를 시간순으로 한 줄로 이음 → 메모가 많아도 선이 폭발하지 않음)로 연결 지도의 금색 점선. 태그를 고치면 연결도 저절로 바뀐다. `note_links`(직접 연결)와 별개.
- **[[링크]]** (옵시디언식) — 메모 입력창(`WikiTextarea`)에서 `[[`를 치거나 "[[링크]]" 버튼을 누르면 메모 검색 목록이 뜨고, 고르면 본문에 `[[대상 본문 앞 18자…|대상 id 앞 8자]]`가 들어간다. 메모에 제목이 없어서 표시 글자를 앞에 둔다(편집창에서 읽히게).
  - **연결의 기준은 `note_links`**. 저장(추가·수정) 때 `useNoteGraph.linkRefs`(→ `linkWikiTargets`)가 본문의 [[ ]] 대상과 연결을 **추가만** 한다. 본문에서 지워도 연결은 남고, 해제는 🔗 연결 화면에서 한다. 대상 메모를 고쳐도 표시 글자는 그대로지만 id로 찾으므로 링크는 동작한다. 대상이 지워지면 취소선.
  - 화면 표시는 `NoteText`(누르면 그 메모 상세. 목록 줄 `NoteRow`는 카드 전체를 덮는 버튼 위에 링크 버튼을 겹쳐 놓았다 — 버튼 안에 버튼을 넣지 않게), 미리보기·검색·공유 문구는 `plainNoteText`로 `|id`를 뺀다. MCP(`search_memos`)는 본문 원문 그대로 돌려준다.
  - 커서 이동은 `useLayoutEffect`로 새 값이 그려진 직후에 한다 — `requestAnimationFrame`은 백그라운드 탭에서 멈추고, 그리기 전에 옮기면 커서가 튄다. 한글 조합 중 Enter(`isComposing`)는 항목 선택으로 쓰지 않는다.
  - Tailwind v4에서 `block`과 `line-clamp-*`를 같이 쓰면 `block`이 이겨 말줄임이 안 된다 — `line-clamp`만 쓸 것.
- **메모 상세** (`NoteDetailModal`) — 본문 + "연결된 생각"(= `note_links` ∪ 본문에서 서로 [[ ]]로 가리키는 메모) + 같은 태그 메모 + 주변 지도. 안에서 이동한 기록을 쌓아 "이전 메모"·휴대폰 뒤로로 돌아간다. 보던 메모를 지우면 그 앞 메모로 돌아가고, 돌아갈 메모가 없으면 닫힌다.
- **모험** (`AdventureTab`) — 캐릭터·레벨·EXP·능력치, 성장 가이드(지금 할 수 있는 다음 보상 하나), 착용 장비, 업적, 퀘스트(`QuestList`). 창은 `src/components/adventure/`(`GuideSheet`·`LookSheet`·`TitleSheet`).
- **`ShopTab.tsx`** — 장비 상점. 부위 탭 → 등급 줄을 누르면 미리보기에 입혀 본다. 사는 버튼은 미리보기 아래 하나뿐이고, 등급은 순서대로만 살 수 있다.
- **`AchievementsTab.tsx`** — 27개 업적. 진행 중(가까운 순)과 달성. `logsComplete`가 false인 동안 연속 독서 업적은 "불러오는 중"으로 보인다.
- **설정** (`src/components/ui/SettingsSheet.tsx`) — 화면 밝기, 일기를 AI에 보낼지(`users.journal_ai`. 읽지 못하면 "확인하지 못했어요"와 "다시 확인"), 파일로 백업, 휴지통, Claude 연결, 크레딧. 오늘·모험 화면의 ⚙ 버튼.
- **`ClaudeConnectModal.tsx`** (`src/components/notes/`) — 설정 → "Claude 연결". `bq_` + 32바이트 랜덤(base64url) 토큰을 브라우저에서 만들고 `crypto.subtle`로 SHA-256 해시해 `connector_tokens`에 insert. 원문은 이 화면에서 한 번만 보여준다. 커넥터 URL(`{origin}/api/mcp`)·헤더(`Authorization: Bearer bq_…`) 안내와 토큰 목록/삭제("연결 끊기")를 포함.

### 앱 아이콘 · 안드로이드 앱 (TWA + 홈 화면 위젯)

- **아이콘**: `scripts/build-app-icons.py`가 32×32 픽셀 아트(책에 꽂힌 검, `SELECTED = "A"`)를 정수 배율로만 키워 만든다. 결과: `src/app/favicon.ico`, `src/app/apple-icon.png`, `public/icons/{icon,maskable}-{192,512}.png`, `android/app/src/main/res`의 런처 전경·단색(테마 아이콘)·스플래시·위젯 아이콘. 매니페스트는 `src/app/manifest.ts`.
- **안드로이드 앱** (`android/`, 패키지 `com.bookquest.app`): 개인용으로 APK를 직접 설치(사이드로드)한다. Play 스토어 배포 없음.
  - 본체는 **TWA**(androidbrowserhelper `LauncherActivity`) — 운영 웹을 Chrome으로 띄운다. WebView가 아니라서 Google 로그인이 되고 Chrome 로그인 상태를 같이 쓴다. 화면은 웹이라 웹만 바뀌면 APK를 다시 만들 필요 없다. 위젯·설정 등 앱 코드가 바뀌면 `versionCode`를 올려 다시 빌드·설치.
  - **매니페스트에 `ManageDataLauncherActivity` 등록 필수** — `LauncherActivity`가 시작할 때 이 화면으로 가는 "사이트 설정" 바로가기를 켜는데, 등록이 없으면 실행 즉시 `IllegalArgumentException`으로 꺼진다.
  - 앱 실행 확인: 에뮬레이터(Google Play 이미지, Chrome 포함)에 `adb install` 후 `adb logcat`으로 `FATAL`·`TwaLauncher`를 본다. 새 에뮬레이터의 Chrome 첫 실행 화면은 `/data/local/tmp/chrome-command-line`에 `_ --disable-fre` + `am set-debug-app --persistent com.android.chrome`로 건너뛴다.
  - 주소창 숨김은 `/.well-known/assetlinks.json`(`src/app/.well-known/assetlinks.json/route.ts`)이 앱 서명 지문과 맞아야 된다. 패키지·지문은 `src/lib/android-app.ts`. 안 맞으면 앱이 위에 주소창이 붙은 Custom Tab으로 열린다(동작은 함).
  - **서명 키는 저장소 밖** `~/.android/bookquest/`(`bookquest-release.jks` + `keystore.properties`). 잃어버리면 같은 앱으로 업데이트할 수 없고(지우고 새로 설치해야 함) assetlinks 지문도 바꿔야 하니 따로 백업한다.
  - **위젯**(`android/app/src/main/java/com/bookquest/app/widget/`, Jetpack Glance): 읽는 중인 책을 완독에 가까운 순으로 보여 준다. 읽기 전용(페이지 기록은 EXP·골드 계산 때문에 앱에서). 데이터는 `/api/mcp`의 `list_books`를 Bearer 토큰으로 호출 — DB 추가 없음. 30분마다(시스템 최소값) + ↻ 버튼으로 새로고침.
  - **위젯 연결 흐름**: 위젯 "계정 연결이 필요해요" 탭 → 앱이 `/?widget-connect=1`로 열림 → `page.tsx`가 `openWidgetConnect`를 넘겨 `WidgetConnectModal` 표시 → "연결하기"가 `connector_tokens`에 "Android 위젯" 토큰을 만들고 `intent://widget-setup?token=…`으로 `WidgetSetupActivity`에 넘김 → 앱 전용 저장소에 저장. 토큰은 설정 → Claude 연결 목록에서 지우면 끊긴다(위젯은 401을 받으면 토큰을 지우고 "연결이 끊겼어요"를 보여 준다).
  - **공유 받기**: `AndroidManifest.xml`의 `SEND`(text/plain) + `METADATA_SHARE_TARGET`(`strings.xml`의 `share_target`, 웹 `manifest.ts`의 `share_target`과 같게. action은 전체 주소) + `DelegationService`(없으면 Chrome이 공유한 글을 넘기지 않는다). versionCode 3(1.0.2)부터 — 이 기능은 새 APK를 설치해야 된다.
  - `gradlew`에 실행 권한이 없으면 `sh ./gradlew …`로 실행한다. `JAVA_HOME`(JDK 21)과 `ANDROID_HOME`을 먼저 정한다.
  - 버전: AGP 8.13.0 · Kotlin 2.3.21 · Gradle 8.14.3 · compileSdk 36 · minSdk 26 · Glance 1.2.0 · androidbrowserhelper 2.8.0.

### 캐릭터 렌더링 (`src/components/character/`)

캐릭터 B "책 기사"(2026-12-26, Codex와 함께 그림): 90년대 콘솔 RPG 느낌의 날렵한 2등신 SD 도트. `scripts/build-character-sprites.py`가 `scripts/character-source/`의 원본 4장(남녀 맨몸·기준 장비)을 바탕으로 몸 2장 + 장비 42장 + 아이콘 42장을 만든다. 투명도는 0/255만(흐림 없음).
- `public/assets/sprites/character/` — **72×112** 레이어. `base_male.png`, `base_female.png` + 장비 `{슬롯}_{등급}.png`(남녀 공용). 모두 같은 몸 틀 기준이라 `PixelCharacter`는 위치 계산 없이 `inset: 0`으로 겹치기만 한다. 순서: cloak → base → boots → armor → helmet → shield → weapon. 무기 그림은 손가락이 손잡이를 감싸도록 손 부분이 비어 있다.
- `public/assets/sprites/icons/` — 32×32 상점·장비 목록 아이콘(`EquipmentIcon`).
- 크기는 정수배만: `PixelCharacter`의 `scale`은 1·2·3, 아이콘은 32.
- 겉모습 설정(성별, 장비 표시 전체·부위별)은 `useCharacterLook`이 `localStorage`(`bq-character-gender`·`bq-character-gear`·`bq-hidden-slots`)에 저장하고 쓰는 화면 모두에 함께 반영한다.

슬롯 ID: `helmet` · `armor` · `cloak` · `weapon` · `shield` · `boots`  
등급 ID: `iron` · `bronze` · `silver` · `gold` · `platinum` · `master` · `challenger`

등급은 배지 색(`EQUIPMENT_TIERS.color`)은 그대로 두고 그림의 금속·천 색(`RAMPS`)과 외곽선 모양으로 구분한다. 그림을 고칠 때는 스크립트를 고치고 `python3 scripts/build-character-sprites.py --out public/assets/sprites --preview <임시폴더>`로 다시 만든다 — 크기·투명도·몸을 덮는지·등급별 외곽선이 다른지 스스로 검사한다. 결과는 미리보기 시트로 꼭 눈으로 확인한다.

### 환경변수

```
NEXT_PUBLIC_SUPABASE_URL      # Supabase 프로젝트 URL (클라이언트)
NEXT_PUBLIC_SUPABASE_ANON_KEY # Supabase anon key (클라이언트)
KAKAO_REST_API_KEY            # 카카오 책 검색 API (서버 전용)
NL_CERT_KEY                   # 국립중앙도서관 Open API 인증키 — 책 선택 시 ISBN 서지정보(PAGE)로 페이지 수 조회 (서버 전용, 선택. 없으면 조회 생략)
                              # 발급: nl.go.kr 회원가입 → Open API → 인증키 신청/관리 → 담당자 승인. 2년마다 재동의 필요 (안 하면 API 중지)
                              # 알라딘 Open API는 2026-10-30 서비스 종료 — 사용 불가
```

`.env.local.example` 참고. 운영(Cloudflare Workers)에서는 값을 넣는 곳이 둘로 나뉜다 → 배포 섹션 참고.

### 날짜 처리 규칙 (Critical)

→ Critical Rules #1 참고. 상세 배경은 `src/lib/date.ts` 주석에 있음.

`reading_logs.date`, `users.last_read_date`, 퀘스트/통계 날짜 비교 모두 `toLocalDateStr()`으로 통일:
```typescript
import { toLocalDateStr } from "@/lib/date";
const today = toLocalDateStr(); // 로컬 시간대 기준 YYYY-MM-DD
```

`toLocalDateStr(date?: Date)` 는 인자 없이 호출하면 오늘, Date 객체를 넘기면 해당 날짜를 로컬 기준으로 변환한다.

**첫 화면(서버에서 그려지는 화면)에 날짜 계산을 넣을 때** — 렌더 중에 `new Date()`·`toLocalDateStr()`을 직접 부르지 않는다. 서버(Cloudflare Workers)는 UTC라서 한국 시간 자정~오전 9시에는 서버의 "오늘"이 어제고, 서버가 그린 글자와 브라우저가 그린 글자가 달라져 React 오류 #418(hydration mismatch)이 난다. (서재의 "N일 남음"·오늘의 퀘스트에서 실제로 났던 문제.)
- `page.tsx`가 `serverToday`(한국 날짜, `todayInTimeZone()`)를 `AppShell`에 넘기고, `AppShell`은 `useToday(serverToday)`(`src/components/record/useToday.ts`)로 `today`를 얻는다. 이 훅은 `useSyncExternalStore`라서 화면을 이어받는 순간에는 서버와 같은 값을 쓰고, 브라우저 날짜가 다르면 그 직후 오류 없이 브라우저 값으로 바뀐다. 자정이 지나거나 앱으로 돌아와도 바뀐다.
- 첫 화면(오늘 탭)의 날짜 계산은 이 `today` 문자열만 쓴다: `todayGoal`·`targetPlan`(`src/lib/reading/progress.ts`), `generateQuests(…, today, logs)`·`applyQuestProgress(…, today)`. `created_at` 같은 시각을 날짜로 바꿀 때는 `useDateOfInstant()`(같은 파일) — 화면을 이어받는 순간에는 한국 날짜, 그 직후 기기 날짜를 쓴다.
- 날짜 차이는 `daysBetween(a, b)`(글자만으로 계산), 시각→날짜는 `localDateOfInstant()`(서버에서는 한국 날짜, 브라우저에서는 브라우저 날짜)를 쓴다. 모두 `src/lib/date.ts`에 있다.
- 모달·기록 탭처럼 서버에서 그려지지 않는 화면은 `toLocalDateStr()`·`useToday()`(인자 없음)를 그대로 써도 된다.

### 컬러 시스템

디자인 "하루의 궤적": 종이 바탕 + 벽돌색 강조 하나 + 가는 선. 카드·그림자·이모지 대신 여백과 선으로 나눈다. 색은 `globals.css`의 변수로만 정하고(밝은/어두운 값이 저절로 바뀐다) 화면에서는 `bg-paper`·`bg-wash`·`text-ink`·`text-muted`·`text-accent`·`text-gold`·`text-danger`·`border-line`·`border-hair`를 쓴다 — `dark:` 색을 따로 쓰지 않는다. 본문 대비 4.5:1 이상을 확인한 값이다.

버튼·입력칸·막대의 모양은 `globals.css`의 `bq-*` 클래스(`bq-btn` 주요 행동, `bq-outline`, `bq-btn-danger`, `bq-link`, `bq-icon`, `bq-input`…), 화면 부품은 `src/components/ui/kit.tsx`(`ScreenHeader`·`SectionHead`·`Tabs`·`Segment`·`Sheet`·`Empty`…), 아이콘은 `src/components/ui/Icon.tsx`(선 아이콘)를 쓴다. 누르는 곳은 44px 이상. 폭 320px에서도 넘치지 않아야 한다.

장비 등급 색상(Iron~Challenger)은 변경 금지 — 등급 구분이 핵심. `GENRE_INFO.color`와 `EQUIPMENT_TIERS.color`는 `stats.ts`에서 관리한다.

### 다크모드

Tailwind v4 클래스 기반. `globals.css`의 `@variant dark (&:where(.dark, .dark *))` 선언이 있어야 `dark:` 유틸리티가 동작한다. `ThemeScript`가 `<head>`에 인라인 스크립트로 삽입되어 FOUC를 방지한다. 테마는 `localStorage` 키 `'bq-theme'`에 저장하고, 바꿀 때는 `src/lib/theme.ts`를 쓴다(휴대폰 주소창 색도 함께 바꾼다).

### API Routes (`src/app/api/`)

- **`/api/mcp`** — Claude 커스텀 커넥터용 원격 MCP 서버 (Streamable HTTP, stateless, JSON-RPC 2.0, tools만). POST만 받고 GET/DELETE는 405. `Authorization: Bearer bq_…` 헤더 필수 — 없거나 틀리면 401 (`WWW-Authenticate: Bearer realm="bookquest"`, `resource_metadata` 없음 → Claude가 OAuth를 시작하지 않음). 본문 100KB 초과는 413.
  - 프로토콜 처리는 `src/lib/mcp/server.ts`의 `handleMcpBody` (DB 무관, `McpBackend` 인터페이스로 주입). route는 anon 키 `@supabase/supabase-js` 클라이언트로 `mcp_*` RPC만 호출한다 — service role 키 불필요. RPC 오류 SQLSTATE `28000` → 401, `22023` → 도구 결과 `isError`.
  - 도구 5개: `add_memo`(외부 메모, `source_app='claude'`. `book`(제목 일부 또는 id)과 `page` 또는 `percent`를 주면 `mcp_add_book_memo`로 그 책의 책 메모로 저장 — 책이 한 권으로 정해질 때만 저장한다(정확히 같은 제목 우선, 없으면 제목 일부). 여러 권이면 읽는 중인 책을 고르지 않고 후보(최대 5권)를 오류로 알려 주고, 못 찾으면 `list_books`를 보라는 오류를 준다. 어느 쪽이든 저장하지 않는다), `move_memo_to_book`(외부 메모를 책 메모로 이동 — `mcp_move_memo_to_book`. 일기는 없는 메모와 같은 오류, 이미 책 메모면 거절. 되돌리는 도구가 없어 `destructiveHint: true`이고, 제목이 똑같거나 id일 때만 옮긴다. `add_memo`·`move_memo_to_book`은 모르는 이름의 값을 거절한다), `search_memos`(내용·책 제목 검색, 최대 50), `list_books`, `link_memos`.
  - 사용자의 Claude에 실제로 붙어 있는 "Book Quest 메모" 커넥터는 별도 Worker `mcp-worker/`(bookquest-mcp, Google 로그인)다. 도구를 바꿀 때는 거기에도 같은 입력(`book`/`page`/`percent`, `move_memo_to_book`)을 넣어야 Claude에서 쓸 수 있다.
  - 공식 MCP SDK는 쓰지 않는다 — express/hono/ajv를 끌고 오고 ajv의 `new Function`은 Workers에서 막힌다.
  - Claude는 Anthropic 클라우드에서 접속하므로 공개 HTTPS 주소(배포 URL)가 있어야 연결된다. localhost로는 Claude 연결 불가 — 로컬 검증은 curl로 한다.

- **`/api/notes/tags`** — 메모 자동 태그. POST `{ ids }`(최대 10, 로그인 쿠키 필요, 본인 메모만) → Cloudflare Workers AI(`env.AI`, `wrangler.jsonc`의 `ai` 바인딩, 키 없음)로 태그 1~3개를 만들어 `reading_notes.tags`에 저장. 사용자의 기존 태그 목록을 함께 넘겨 같은 뜻이면 기존 태그를 다시 쓰게 한다(그래야 메모가 같은 태그로 이어진다). 모델은 `MODELS` 순서대로 시도(Gemma 4 → Llama 3.3; 시간 초과·한도 소진이면 다음 모델로 넘어가지 않음), 모두 실패하면 저장 안 함(NULL로 남아 다음에 다시). **`tags`가 NULL인 메모만 처리하고 저장도 "아직 NULL일 때만"** 한다 — 직접 고친 태그를 덮어쓰지 않고, 반복 요청에 AI를 다시 부르지 않는다. 공개 메모에는 공개 메모에 쓴 태그만 후보로 준다(공개 메모 행은 누구나 읽을 수 있음). 12자 미만 메모는 AI 없이 `{}`. **AI는 메모 하나씩 차례로 부른다** — Workers AI는 같은 계정 요청을 줄 세워 처리해서 6개를 동시에 부르면 뒤쪽이 12초 안에 못 끝나 시간 초과됐다(운영에서 확인, 시간 초과돼도 추론은 끝까지 돌아 한도만 씀). 한 번 시간 제한 20초(`AI_TIMEOUT_MS`). 요청 시작부터 45초(`REQUEST_BUDGET_MS`)가 지나면 새 메모는 시작하지 않고, AI 호출은 75초(`REQUEST_HARD_LIMIT_MS`)를 넘지 않게 잘라 부른다(두 번째 모델 포함) — Cloudflare 약 100초 응답 제한 안에 끝내기 위해. 걸린 시간은 `wrangler tail`의 `[tags] … ok Nms` 로그로 볼 수 있다. 태그 칸이 없거나(42703) 로컬 `next dev`(AI 바인딩 없음)거나 무료 한도(하루 10,000 neurons)를 다 쓰면 503 — 요금은 없다. 사용자별 호출 제한은 없다(개인 앱 규모 기준). 일기(`source='journal'`)는 `users.journal_ai`가 켜져 있을 때만 처리하고(서버가 직접 확인), 일기의 태그는 "이미 쓰는 태그" 후보에서 뺀다. 태그를 저장하기 직전에 본문을 다시 읽어, AI를 기다리는 사이 본문이 바뀌었으면 결과를 버린다(예전 본문의 태그가 붙지 않게).
- **`/api/notes/summary`** — "연결해서 읽기" 메모 요약. POST `{ ids(최대 100, 본인 메모만), tags? }`(로그인 쿠키 필요) → `{ summary, points, used, clipped }`. 저장하지 않는다. `source='journal'`은 쿼리에서 거른다. 메모 본문은 합계 8,000자(메모 하나 최대 1,000자) 안에서 나눠 보내고, 잘렸으면 `clipped: true`. AI 호출은 한 번 30초, 요청 시작부터 70초를 넘지 않게 자른다. 답이 JSON이 아니면 다음 모델. 무료 한도 소진 429, AI 바인딩 없음(로컬 `next dev`) 503, 내용 부족 400. 사용 횟수 제한은 없다(2026-12-23 측정: Gemma 4로 메모 5개 약 9 neurons·4~5초, 가장 긴 입력 약 51 neurons).
- **`/api/notes/photo-text`** — 사진에서 글 가져오기. POST `{ image: "data:image/jpeg;base64,…" }`(로그인 쿠키 필요) → `{ text, truncated }`. **아무것도 저장하지 않고**, 로그에도 그림·읽은 글 없이 걸린 시간·글자 수·그림 크기만 남긴다(`[photo-text] … ok Nms chars=… imageKB=…`). 순서: 로그인 확인 → AI 바인딩 확인 → 본문을 한도(`PHOTO_MAX_BODY_BYTES`, 약 400KB)까지만 읽기(Content-Length가 크면 읽지 않고, 없거나 틀려도 읽다가 넘으면 멈춘다) → `isJpegDataUrl`(JPEG data URL만, 시작 표시 `/9j/`, base64 글자만 — 외부 주소·다른 형식 거절) → AI 한 번(30초 제한, `max_tokens` 1024, temperature 0). **그림을 읽는 모델은 `VISION_MODEL`(Gemma 4) 하나뿐이라 실패해도 다음 모델로 넘어가지 않는다** — `AI_MODELS`의 두 번째(Llama 3.3)는 글만 읽는다. 답이 `max_tokens`에 걸려 잘리거나 1,500자(`PHOTO_MAX_TEXT_CHARS`)를 넘어 서버가 자르면 `truncated: true`. AI 오류 글은 `data:` 주소를 지우고 200자까지만 로그에 남긴다. 오류: 로그인 없음 401, AI 바인딩 없음(로컬 `next dev`) 503, 본문 초과 413, 그림 아님 400, 글자 없음 422, 무료 한도 소진 429, 시간 초과 504, 그 밖의 AI 오류 502. 프롬프트는 "보이는 글자를 그대로 옮겨 적기"이고 사진 속 지시문은 따르지 말라고 적어 두었다. 사용자별 호출 제한은 없다(자동 태그·메모 요약과 같은 기준 — 화면이 읽는 동안 버튼을 막는다). 2026-12-23 측정(가짜 책 사진): 한 번에 1~4초, 입력 약 450~500 토큰 + 출력 20~120 토큰 = 약 5~8 neurons → 하루 무료 한도로 1,000번 이상.
- **`/api/review/weekly`** — AI 주간 회고. POST `{ weekStart(월요일 YYYY-MM-DD), tz?, includeJournal? }`(로그인 쿠키 필요) → 그 주의 일기·메모·독서 기록·완독을 읽어 숫자는 서버가 계산하고(`buildWeekFacts`) 문장만 Workers AI에 맡긴 뒤 `weekly_reviews`에 upsert → `{ review }`. 프롬프트·답 검증은 `src/lib/record/review-ai.ts`(일기 500자·합계 3,500자, 메모 12개×160자로 잘라 보냄. 답은 JSON만 꺼내 길이·날짜 범위를 맞추고, 못 쓰는 답(요약 20자 미만, 하이라이트·제안이 모두 빔 등)이면 저장하지 않아 기존 회고가 남는다. 기분 기록이 2일 미만이면 `moodTrend`는 null). **무료 한도 지키기**: AI를 부르기 직전에 DB 함수 `reserve_weekly_review(p_week_start)`로 사용 횟수를 먼저 적는다 — 사용자별로 줄을 세워(advisory lock) 확인하므로 두 창에서 동시에 눌러도 새지 않고, 실패한 시도도 센다. 같은 주는 만든 지 30분 안에 다시 못 만들고(`cooldown`), 같은 주를 1분 안에 또 누르면 거절(`busy`), 24시간에 6번까지(`daily`) — 모두 429. 함수 호출이 실패하면 AI를 부르지 않는다(503). 한도 숫자(30분·6번)는 SQL 함수 안에 있으니 바꿀 땐 함수와 라우트의 `COOLDOWN_MS`, 화면(`WeeklyReviewView`)의 `COOLDOWN_MS`를 같이 바꿀 것. 기록이 2개 미만인 주는 AI를 부르지 않고 횟수도 쓰지 않는다(400), 한도 오류면 다음 모델도 부르지 않는다(429). 한 번에 AI 1회(실패 시 다음 모델 1회), 호출당 30초·요청 전체 70초 제한. 미래 주·월요일이 아닌 날짜는 400. "오늘"과 메모 날짜는 브라우저가 보낸 시간대(`tz`, 기본 Asia/Seoul)로 계산한다(Workers는 UTC). 로컬 `next dev`는 AI 바인딩이 없어 503. AI 공용 헬퍼(`getAi`·`responseText`·`withTimeout`·`isQuotaError`·`AI_MODELS`)는 `src/lib/workers-ai.ts`.
- **`/api/books/search`** — 카카오 책 검색 API 프록시. `KAKAO_REST_API_KEY`를 서버에서만 사용. `?q=검색어&size=10` 쿼리 파라미터.
- **`/api/books/page-info`** — 페이지 정보. GET: ISBN으로 커뮤니티 레코드와 국립중앙도서관 페이지 수를 병렬 조회해 `{ data, official_pages }` 반환. `source=community|nl`이면 한쪽만 조회한다. 국립중앙도서관 시간 제한은 8초(`TIMEOUT_MS`, 4초일 때 운영에서 자주 시간 초과) (조회는 `src/lib/nl-isbn.ts`의 `fetchNlPageCount`, ISBN 서지정보 API `seoji/SearchApi.do`의 `PAGE` 필드를 `parseNlPage`로 숫자 변환, 실패 시 null). POST: 페이지 수 기여 (인증 필요). POST 시 `page_entries`의 count를 다수결로 집계해 `total_pages` 갱신. 현재 `total_pages` 대비 ±50% 초과 값은 이상치로 무시.

### 배포 (Cloudflare Workers)

- 운영 주소: **`https://bookquest.vimva12.workers.dev`** (Worker 이름 `bookquest`). 2026-12-15에 Cloudflare Pages에서 옮겼다.
- 어댑터: `@opennextjs/cloudflare` (`open-next.config.ts`, `wrangler.jsonc` 참고). OpenNext는 지원 기간이 끝난 Next 메이저(출시 2년 초과)를 빌드 거부하므로 Next·OpenNext·wrangler를 함께 최신으로 유지한다. `--dangerouslyUseUnsupportedNextVersion` 플래그는 쓰지 않는다.
- **Workers Builds(Git 연동)**: master에 push하면 Cloudflare가 저장소의 wrangler(devDependency)로 빌드·배포한다. 그래서 로컬 `npm run preview`와 운영이 같은 방식으로 돈다. 대시보드 설정(Worker → Settings → Builds):
  - 빌드 `npx opennextjs-cloudflare build` / 배포 `npx opennextjs-cloudflare deploy` / 미리보기 `npx opennextjs-cloudflare upload`
  - master가 아닌 브랜치는 미리보기 버전(`<브랜치>-bookquest.vimva12.workers.dev`)으로 올라간다. 이 주소는 Supabase 허용 목록에 없어 로그인되지 않고, 아래 런타임 비밀값도 운영(Production)에만 넣었다.
- Node.js 20.9+ 필요 (Next 16 최소 요구사항). 저장소 루트의 `.node-version`(22)으로 빌드 Node 버전을 고정한다.
- 환경변수 위치 (OpenNext는 빌드 때 `.env*` 파일을 묶음에 넣지만, CI에는 `.env.local`이 없다):
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` → **빌드 변수** (Settings → Builds → Variables and secrets). 빌드 때 클라이언트 코드에 박히므로 바꾸면 다시 빌드해야 한다.
  - `KAKAO_REST_API_KEY`, `NL_CERT_KEY` → **런타임 비밀값** (Settings → Variables and secrets, Secret). 대시보드에서 추가하면 새 버전이 바로 배포된다.
- **속도 (2026-12-21 측정)**: 한국 인터넷에서 `*.workers.dev`는 미국 서부(LAX/SEA) 데이터센터로 연결된다 (`/cdn-cgi/trace`의 `colo`, 왕복 약 0.19초). 예전 `*.pages.dev`는 서울(ICN, 왕복 약 0.035초)이었다 — Pages→Workers 이전 후 느려진 주원인. 그래서:
  - `wrangler.jsonc`의 `placement.region: "aws:ap-northeast-2"`로 Worker를 Supabase(서울) 가까이에서 실행한다. 정적 파일은 영향 없음. 응답 헤더 `cf-placement: remote-ICN`으로 확인. 문서에는 무료 요금제 지원 여부가 없지만 이 계정(무료)에서 임시 Worker로 시험해 동작을 확인했다.
  - 측정한 득실: Worker→Supabase 한 번이 LAX 실행 약 0.18초 → 서울 실행 약 0.025초. 대신 미국에 도착한 요청을 서울로 넘기는 데 요청마다 약 0.17초가 더 든다. 그래서 DB를 안 부르는 요청(`/login` 등)은 느려지고, 1번이면 비슷하고, 2번 이상(앱을 1시간 넘게 쉬었다 열 때: 토큰 갱신 + 6개 조회)부터 빨라진다. `page.tsx`에서 조회를 동시에 보내는 것이 그래서 중요하다.
  - 사용자↔Cloudflare 구간(연결 맺기 약 0.4초)은 코드로 못 줄인다. 서울로 연결되는 주소(예: pages.dev 앞단)가 필요하다.
- 시간 기록 로그: 첫 화면(`/`) 요청마다 `[perf mw]`(미들웨어 로그인 확인 ms·`cookiesUpdated` 세션 쿠키를 새로 썼는지(갱신 또는 삭제)·로그인 여부)가, 로그인된 요청이면 `[perf /]`(`page.tsx`: 쿼리별 ms·책/기록 개수·UTF-8 KB)도 한 줄씩 남는다. 사용자 정보는 없다. `npx wrangler tail bookquest --format json`으로 실시간 확인. 2026-12-21 측정: 서버 0.09~0.36초, 로그인 확인 0ms, 6개 조회 46~240ms(처음 연결일 때 가장 느림).
- Workers AI: `wrangler.jsonc`의 `ai` 바인딩(`AI`) — 메모 자동 태그(`/api/notes/tags`)·AI 주간 회고(`/api/review/weekly`)·메모 요약(`/api/notes/summary`)·사진에서 글 가져오기(`/api/notes/photo-text`)가 같은 무료 한도(계정 전체 하루 10,000 neurons, 한국 시간 오전 9시 초기화)를 나눠 쓴다. **모델은 `src/lib/workers-ai.ts`의 `AI_MODELS` 순서대로**(Gemma 4 26B → 실패하면 Llama 3.3 70B) 부르고(예외: 그림을 읽는 `/api/notes/photo-text`는 `VISION_MODEL` 하나만 — 그림은 `content`에 `[{type:"text"}, {type:"image_url"}]` 배열로 넣는다), 입력은 꼭 `chatInput(model, …)`으로 만든다 — Gemma 4는 "생각하기"가 기본으로 켜져 있어서(`chat_template_kwargs.enable_thinking` 기본 true) `chatInput`이 이를 끈다. 2026-12-22 운영 로그에서 Gemma가 3~17초 뒤 쓸 수 있는 답을 거의 못 내(태그 27번 중 25번 이상, 회고 1번 중 1번) Llama로 넘어가 호출이 두 배였다 — 원인은 `max_tokens`를 생각에 다 써서 답(`choices[0].message.content`)이 비는 것으로 **추정**(확정 아님. 아래 로그의 `finish`·`reasoning_tokens`로 확인). Gemma 답은 `choices[0].message.content`, Llama 답은 `response`에 들어 있어 `responseText()`로 꺼낸다. 답을 못 썼을 땐 `[tags] … no tags (chars=… finish=… reasoning_tokens=…)` / `[review] … unparsable (…)` 로그가 남는다(본문은 로그에 넣지 않는다). 값(1M 토큰당 neurons): Gemma 4 26B 입력 9,091·출력 27,273 / Llama 3.3 70B 입력 26,668·출력 204,805.
- 로그: `wrangler.jsonc`의 `observability`가 켜져 있어 대시보드 Worker → Observability에서 요청·오류 로그를 볼 수 있다.
- 로컬 확인: `npm run preview`(8787) 또는 `.claude/launch.json`의 "Cloudflare Workers Preview"(3000 — Supabase 허용 목록에 있는 포트라 Google 로그인까지 된다). 배포 관련 변경은 **반드시 이걸로 먼저 확인**한다 (`next dev`는 Workers 런타임이 아니다).
- 새 도메인 추가 시 Supabase → Authentication → URL Configuration에도 콜백 URL 등록 필요
- **Pages에서 옮긴 이유 (되돌리지 말 것):** Pages Git 빌드는 빌드가 끝난 뒤 배포 단계에서 Cloudflare 쪽 wrangler 3.114로 `_worker.js`를 다시 번들링한다. 그 unenv Node 폴리필은 모듈을 읽기 전용으로 만드는데, Next 16의 `fast-set-immediate`가 `setImmediate`를 덮어써서 서버 코드가 로드되지 않았다 (`Cannot read properties of undefined (reading 'require')`). 미들웨어(Edge)는 따로 묶여 멀쩡해서 `/`는 307이 나왔지만 `/login`·`/api/*`·`/auth/callback`은 500이었다. 로컬 `wrangler pages dev`(wrangler 4)로는 재현되지 않는다.
  - 예전 Pages 프로젝트 `bookquest`(`https://bookquest-50n.pages.dev`)는 자동 배포를 꺼 둔 상태(2026-12-15)이고, **모든 요청을 운영 주소로 넘기는 `_worker.js` 하나만 직접 업로드**해 두었다 (2026-12-15, `wrangler pages deploy <폴더> --project-name bookquest --branch master`). 경로·쿼리를 그대로 붙여 307로 보낸다 (`/login?x=1` → `https://bookquest.vimva12.workers.dev/login?x=1`). 저장소에는 이 파일이 없다 — 내용은 `Response.redirect("https://bookquest.vimva12.workers.dev" + pathname + search, 307)` 한 줄짜리 fetch 핸들러. 되돌리려면 Pages 대시보드 → Deployments에서 예전 배포를 "Rollback"한다. Settings → Builds의 자동 배포를 다시 켜면 Next 16 코드가 Pages로 빌드되어 500이 난다.
