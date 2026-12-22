// 이 파일이 하는 일: Book Quest DB(Supabase)에 메모를 쓰고 읽는다
// 운영 앱의 /api/mcp와 같은 DB 함수(mcp_add_memo, mcp_add_book_memo, mcp_list_books, mcp_search_memos)를 그대로 쓴다
// (supabase-migration-claude-connector.sql, supabase-migration-book-memo-tags.sql). 이 함수들은 연결 토큰(bq_…)으로 주인 계정을 찾아
// 그 계정의 메모만 읽고 쓰며, 메모 수정·삭제나 독서 기록·캐릭터 변경 기능은 없다.
// → 이 Worker에는 모든 데이터를 여는 관리자 키(service role)를 두지 않는다.

export type BookQuestErrorKind = "auth" | "input" | "config" | "server";

export class BookQuestError extends Error {
  constructor(
    readonly kind: BookQuestErrorKind,
    message: string
  ) {
    super(message);
  }
}

export interface SavedMemo {
  id: string;
  content: string;
  created_at: string;
}

export interface SavedBookMemo extends SavedMemo {
  book_id: string;
  book_title: string;
  page: number | null;
}

/** 서재의 책 한 권 (mcp_list_books) */
export interface BookRow {
  id: string;
  title: string;
  author: string | null;
  status: string; // reading | complete | wishlist
  read_pages: number;
  total_pages: number;
}

export interface MemoRow {
  id: string;
  content: string;
  source: "book" | "external";
  source_app: string | null;
  page: number | null;
  created_at: string;
  book_title: string | null;
  link_count: number;
}

interface BookQuestEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  BOOKQUEST_CONNECTOR_TOKEN?: string;
}

async function rpc<T>(env: BookQuestEnv, fn: string, args: Record<string, unknown>): Promise<T> {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, BOOKQUEST_CONNECTOR_TOKEN } = env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !BOOKQUEST_CONNECTOR_TOKEN) {
    throw new BookQuestError("config", "커넥터 서버 설정(비밀값)이 빠져 있어요. README의 비밀값 넣기 단계를 확인해 주세요.");
  }

  const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ p_token: BOOKQUEST_CONNECTOR_TOKEN, ...args }),
  });
  if (res.ok) return (await res.json()) as T;

  let code = "";
  let message = "";
  try {
    const body = (await res.json()) as { code?: string; message?: string };
    code = body.code ?? "";
    message = body.message ?? "";
  } catch {
    // 본문이 JSON이 아니면 상태 코드만 남긴다
  }
  if (code === "28000") {
    throw new BookQuestError(
      "auth",
      "Book Quest 연결 토큰이 맞지 않거나 삭제됐어요. 앱 노트 탭에서 새 토큰을 만들어 BOOKQUEST_CONNECTOR_TOKEN을 다시 넣어 주세요."
    );
  }
  if (code === "22023") throw new BookQuestError("input", message || "입력값이 올바르지 않아요.");
  console.error(`[bookquest] ${fn} failed`, res.status, code, message);
  throw new BookQuestError("server", "Book Quest에서 요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
}

/** 외부 메모로 저장 (노트 탭 "외부 · Claude"로 보인다). 저장 시각(created_at)은 DB가 기록한다 */
export function addMemo(env: BookQuestEnv, content: string): Promise<SavedMemo> {
  return rpc<SavedMemo>(env, "mcp_add_memo", { p_content: content, p_source_app: "claude" });
}

/** 서재의 책 전부 (최근에 추가한 순). 책 메모를 붙일 책을 고를 때 쓴다 (memo.ts의 matchBook) */
export async function listBooks(env: BookQuestEnv): Promise<BookRow[]> {
  return (await rpc<BookRow[] | null>(env, "mcp_list_books", {})) ?? [];
}

/**
 * 책 메모로 저장 (서재 그 책 카드의 메모로 보인다). bookId는 listBooks로 고른 책의 id.
 * DB 함수는 책 제목도 받지만, 제목으로 보내면 여러 권이 맞을 때 "읽는 중"인 책을 알아서 고르므로 id만 보낸다.
 * 쪽수가 전체 쪽수를 넘으면 DB가 저장하지 않고 22023 오류를 낸다 → BookQuestError("input", DB가 쓴 영어 설명).
 * 고른 직후에 그 책이 지워진 경우: DB는 id로 못 찾으면 그 id 글자를 제목으로 다시 찾는다. 제목에 그 id가 들어 있는 책은
 * 사실상 없으므로 보통 22023으로 거절되지만, DB 함수를 바꾸지 않는 한 "반드시"는 아니다.
 */
export function addBookMemo(
  env: BookQuestEnv,
  bookId: string,
  content: string,
  page: number | null
): Promise<SavedBookMemo> {
  return rpc<SavedBookMemo>(env, "mcp_add_book_memo", {
    p_book: bookId,
    p_content: content,
    p_page: page,
    p_source_app: "claude",
  });
}

/** 최근 메모 (책 메모 + 외부 메모, 최신순) */
export async function listRecentMemos(env: BookQuestEnv, limit: number): Promise<MemoRow[]> {
  return (await rpc<MemoRow[] | null>(env, "mcp_search_memos", { p_query: "", p_limit: limit })) ?? [];
}
