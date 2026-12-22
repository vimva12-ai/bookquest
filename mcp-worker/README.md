# Book Quest 메모 커넥터 (원격 MCP 서버)

Claude에서 "북앱에 메모해줘"라고 하면 Book Quest 메모장(노트 탭 → 외부 메모)에 메모를 저장하는 Cloudflare Worker.

- 커넥터 주소: `https://bookquest-mcp.vimva12.workers.dev/mcp`
- 도구 세 개만 있다:
  - `add_memo`: `text` 필수, `title`·`tags` 선택. 제목은 첫 줄, 태그는 마지막 줄 `#태그`로 본문에 합친다.
    `book`(책 제목, 일부만 써도 됨)과 `page`(쪽수) 또는 `percent`(전자책 위치, 0~100 정수)를 주면 외부 메모가 아니라 **그 책의 메모**로 저장한다 (예: "데미안 98쪽에 기록해줘").
    서재에서 **딱 한 권으로 정해질 때만** 저장한다(책 id → 제목이 똑같은 책 → 그런 책이 없을 때만 제목에 그 말이 들어 있는 책. 띄어쓰기·대소문자는 무시). 못 찾거나 여러 권이 맞으면 저장하지 않고 후보(제목·상태·id)를 알려 준다.
  - `move_memo_to_book`: `memo_id`·`book` 필수, `page` 또는 `percent` 선택. 외부 메모를 그 책의 메모로 **옮긴다**(복사 아님 — 저장 시각·태그·연결 유지). 되돌리는 도구가 없어서 책은 **제목이 똑같거나 id일 때만** 옮기고, 제목 일부만 맞으면 옮기지 않고 그 책이 맞는지 묻게 한다. 이미 책 메모인 것은 옮기지 않는다.
  - `list_recent_memos`: `limit` 기본 5, 최대 20.
- 메모 내용 수정·삭제, 독서 기록·캐릭터 변경 기능은 없다.
- `percent`와 `move_memo_to_book`은 앱 저장소의 `supabase-migration-memo-move-percent.sql`을 DB에 먼저 실행해야 동작한다.
- 연결할 때 연결 확인 화면 → Google 로그인을 거친다. 로그인한 이메일이 `ALLOWED_EMAIL`과 다르면 거부한다.

## 구조

| 파일 | 하는 일 |
|------|---------|
| `src/index.ts` | `OAuthProvider`(workers-oauth-provider)가 `/mcp`를 토큰으로 보호한다. 토큰·등록 주소(`/oauth/*`)와 `/.well-known/*`도 이 라이브러리가 처리한다. |
| `src/auth.ts` | `/authorize`(연결 확인 화면)와 `/callback`(Google 로그인 결과 → 허용 계정 확인) |
| `src/google.ts` | Google OAuth(PKCE). 로그인한 이메일만 확인하고 Google 토큰은 저장하지 않는다. |
| `src/mcp.ts` | MCP 도구 정의. `agents/mcp/server`의 `createMcpHandler`(Streamable HTTP, stateless)와 MCP SDK v2를 쓴다. |
| `src/bookquest.ts` | Supabase의 `mcp_add_memo`·`mcp_add_book_memo`·`mcp_move_memo_to_book`·`mcp_list_books`·`mcp_search_memos` 함수 호출. 운영 앱 `/api/mcp`와 같은 DB 함수를 쓴다. |
| `src/memo.ts` | 제목·태그를 본문 하나로 합치기, 한국 시간 표시 |

`agents`의 `McpAgent`(Durable Object)는 agents 0.37부터 deprecated다. 그래서 공식 후속 방식인 `createMcpHandler`를 쓴다.

DB 접근 방식:
- Book Quest 노트 탭에서 만든 연결 토큰(`bq_…`)을 비밀값 `BOOKQUEST_CONNECTOR_TOKEN`으로 넣는다.
- 그 토큰의 주인 계정 메모장에만 쓴다. 관리자 키(service role)는 쓰지 않는다.
- 앱에서 그 토큰을 지우면("연결 끊기") 이 커넥터도 바로 멈춘다.

## 비밀값 (코드·git에 넣지 않는다)

`npx wrangler secret put <이름>`으로만 넣는다. 로컬 실행용 값은 `.dev.vars`(git 제외)에 넣는다. 형식은 `.dev.vars.example`을 본다.

| 이름 | 값 |
|------|----|
| `GOOGLE_CLIENT_ID` | Google Cloud 콘솔 OAuth 클라이언트 ID |
| `GOOGLE_CLIENT_SECRET` | 그 클라이언트의 보안 비밀번호 |
| `ALLOWED_EMAIL` | 연결을 허용할 Google 이메일 (Book Quest 로그인 계정) |
| `BOOKQUEST_CONNECTOR_TOKEN` | 노트 탭 "🤖 Claude 연결"에서 만든 `bq_…` 토큰 |
| `SUPABASE_URL` | 앱 `.env.local`의 `NEXT_PUBLIC_SUPABASE_URL` |
| `SUPABASE_ANON_KEY` | 앱 `.env.local`의 `NEXT_PUBLIC_SUPABASE_ANON_KEY` |

## 처음 설정 순서

1. `npx wrangler login`으로 Cloudflare에 로그인한다.
2. `npx wrangler kv namespace create OAUTH_KV`를 실행하고, 출력된 id를 `wrangler.jsonc`의 `kv_namespaces[0].id`에 넣는다.
3. `npx wrangler deploy`로 배포한다. 출력된 주소가 `MCP_RESOURCE`와 다르면 `wrangler.jsonc`를 고치고 다시 배포한다.
4. Google Cloud 콘솔에서 OAuth 클라이언트를 만든다.
   - 종류: 웹 애플리케이션
   - 승인된 리디렉션 URI: `https://bookquest-mcp.vimva12.workers.dev/callback` (로컬 시험도 하려면 `http://localhost:8787/callback` 추가)
5. 위 표의 비밀값 6개를 넣는다.
6. MCP Inspector로 시험한다: `npx @modelcontextprotocol/inspector`
   - Transport: Streamable HTTP
   - URL: 커넥터 주소
   - Connect → 연결 확인 화면 → Google 로그인 → Tools → `add_memo`

코드를 고친 뒤에는 이 폴더에서 `npm run typecheck`와 `npx wrangler deploy`를 실행한다. 운영 앱의 Workers Builds(Git push)로는 이 Worker가 배포되지 않는다.

## 문제 해결

- 실시간 로그: `npx wrangler tail`
- 연결할 때 "커넥터 설정이 아직 끝나지 않았어요"가 나온다 → 비밀값이 빠진 것이다.
- 도구가 "연결 토큰이 맞지 않거나 삭제됐어요"라고 답한다 → 앱에서 새 토큰을 만들어 `BOOKQUEST_CONNECTOR_TOKEN`을 다시 넣는다.
- 다른 Google 계정으로 연결하려 하면 403 안내 화면이 나온다. `ALLOWED_EMAIL`을 바꾸면 예전 계정으로 받은 토큰도 바로 막힌다.
- 연결은 30일 동안 한 번도 쓰지 않으면 만료된다. 그러면 Claude에서 다시 연결한다.
