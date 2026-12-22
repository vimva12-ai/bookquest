// 이 파일이 하는 일: Claude 커넥터(원격 MCP 서버) 엔드포인트 — POST /api/mcp
// 인증: Claude 커넥터 설정의 요청 헤더 `Authorization: Bearer <연결 토큰>` (노트 탭에서 발급)
// 로그인 쿠키가 없으므로 middleware.ts에서 공개 경로로 통과시키고, 여기서 토큰으로 인증한다.
// DB 접근은 anon 키 + SECURITY DEFINER 함수(mcp_*)로만 한다 (supabase-migration-claude-connector.sql)
import { createClient } from "@supabase/supabase-js";
import { handleMcpBody, McpAuthError, McpInputError, type McpBackend } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 100_000;

function json(status: number, body: unknown, extraHeaders: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
  });
}

function unauthorized(message: string) {
  // resource_metadata를 넣지 않음 → Claude가 OAuth 흐름을 시작하지 않고 헤더 인증 실패로 처리
  return json(401, { error: message }, { "WWW-Authenticate": 'Bearer realm="bookquest"' });
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : null;
}

function createBackend(token: string): McpBackend {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  async function rpc(fn: string, args: Record<string, unknown>) {
    const { data, error } = await supabase.rpc(fn, { p_token: token, ...args });
    if (error) {
      if (error.code === "28000") throw new McpAuthError("invalid connector token");
      if (error.code === "22023") throw new McpInputError(error.message);
      console.error(`[mcp] ${fn} failed`, error.code, error.message);
      throw new Error(`${fn} failed`);
    }
    return data;
  }

  return {
    async checkToken() {
      await rpc("mcp_check_token", {});
    },
    addMemo: (content) => rpc("mcp_add_memo", { p_content: content, p_source_app: "claude" }),
    addBookMemo: (book, content, { page, percent }) =>
      rpc("mcp_add_book_memo", {
        p_book: book,
        p_content: content,
        p_page: page,
        p_source_app: "claude",
        // 퍼센트를 쓸 때만 보낸다 → 퍼센트 SQL을 적용하기 전의 DB에서도 쪽수 메모는 저장된다
        ...(percent !== null ? { p_percent: percent } : {}),
      }),
    moveMemoToBook: (memoId, book, { page, percent }) =>
      rpc("mcp_move_memo_to_book", { p_memo_id: memoId, p_book: book, p_page: page, p_percent: percent }),
    searchMemos: (query, limit) => rpc("mcp_search_memos", { p_query: query, p_limit: limit }),
    listBooks: () => rpc("mcp_list_books", {}),
    linkMemos: (a, b) => rpc("mcp_link_memos", { p_memo_a: a, p_memo_b: b }),
  };
}

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return unauthorized("Authorization: Bearer <token> header is required");

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return json(413, { error: "Request body too large" });

  try {
    const { status, json: payload } = await handleMcpBody(body, createBackend(token));
    return json(status, payload);
  } catch (e) {
    if (e instanceof McpAuthError) return unauthorized("Invalid or revoked Book Quest connector token");
    console.error("[mcp] unexpected error", e);
    return json(500, { error: "Internal error" });
  }
}

// stateless 서버 — SSE 스트림(GET)과 세션 종료(DELETE)는 지원하지 않음
function methodNotAllowed() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
