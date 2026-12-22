// 이 파일이 하는 일: Book Quest DB(Supabase)에 메모를 쓰고 읽는다
// 운영 앱의 /api/mcp와 같은 DB 함수(mcp_add_memo, mcp_add_book_memo, mcp_move_memo_to_book, mcp_list_books, mcp_search_memos)를 그대로 쓴다
// (master의 supabase-migration-claude-connector.sql, supabase-migration-memo-move-percent.sql). 이 함수들은 연결 토큰(bq_…)으로 주인 계정을 찾아
// 그 계정의 메모만 읽고 쓴다. 외부 메모를 책으로 옮기는 것 말고는 메모 수정·삭제나 독서 기록·캐릭터 변경 기능이 없다.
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
  percent?: number | null; // percent SQL을 적용하기 전의 DB는 돌려주지 않는다
}

/** 책 안의 위치: 쪽수 또는 퍼센트 중 하나 (전자책은 쪽수가 없어서 %로 적는다) */
export interface MemoPosition {
  page?: number;
  percent?: number;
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
  percent?: number | null;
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
 * 쪽수가 전체 쪽수를 넘거나 고른 직후에 그 책이 지워졌으면 DB가 저장하지 않고 22023 오류를 낸다
 * → BookQuestError("input", DB가 쓴 영어 설명).
 */
export function addBookMemo(
  env: BookQuestEnv,
  bookId: string,
  content: string,
  { page, percent }: MemoPosition
): Promise<SavedBookMemo> {
  return rpc<SavedBookMemo>(env, "mcp_add_book_memo", {
    p_book: bookId,
    p_content: content,
    p_page: page ?? null,
    p_source_app: "claude",
    // 퍼센트를 쓸 때만 보낸다 → 퍼센트 SQL을 적용하기 전의 DB에서도 쪽수 메모는 저장된다
    ...(percent !== undefined ? { p_percent: percent } : {}),
  });
}

/**
 * 외부 메모를 책 메모로 옮기기. 같은 메모의 소속만 바뀌므로 id·저장 시각·태그·연결은 그대로다.
 * 없는 메모(일기 포함)·이미 책 메모인 것·쪽수 초과는 DB가 바꾸지 않고 22023 오류를 낸다.
 */
export function moveMemoToBook(
  env: BookQuestEnv,
  memoId: string,
  bookId: string,
  { page, percent }: MemoPosition
): Promise<SavedBookMemo> {
  return rpc<SavedBookMemo>(env, "mcp_move_memo_to_book", {
    p_memo_id: memoId,
    p_book: bookId,
    p_page: page ?? null,
    p_percent: percent ?? null,
  });
}

/** 최근 메모 (책 메모 + 외부 메모, 최신순) */
export async function listRecentMemos(env: BookQuestEnv, limit: number): Promise<MemoRow[]> {
  return (await rpc<MemoRow[] | null>(env, "mcp_search_memos", { p_query: "", p_limit: limit })) ?? [];
}
