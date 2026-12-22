// 이 파일이 하는 일: 커넥터로 받은 제목·본문·태그를 Book Quest 메모 본문 하나로 합치고, 시각을 한국 시간으로 보여 준다
// 앱 메모(reading_notes)에는 본문(content) 칸만 있으므로 제목은 첫 줄, 태그는 마지막 줄 #태그로 넣는다.
// (사용자 결정 2026-12-21: DB에 칸을 추가하지 않고 본문에 합친다)

/** mcp_add_memo DB 함수의 본문 최대 길이와 같다 */
export const MAX_MEMO_LENGTH = 5000;
export const MAX_TITLE_LENGTH = 100;
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;
export const MAX_BOOK_LENGTH = 200;
/** mcp_add_book_memo DB 함수가 받는 쪽수 범위와 같다 */
export const MAX_PAGE = 99999;

/**
 * 글자 수 (DB의 length()와 같은 기준).
 * JS의 .length는 이모지를 2로 세서 DB보다 엄격해지므로 코드 포인트로 센다.
 */
export function charLength(text: string): number {
  return Array.from(text).length;
}

/** "#독서 기록" → "독서_기록" (앞의 #는 빼고, 띄어쓰기는 _로 바꿔 태그 하나로 유지) */
export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").trim().replace(/\s+/g, "_");
}

/**
 * 제목
 * 본문
 *
 * #태그1 #태그2
 */
export function composeMemo(text: string, title?: string, tags?: string[]): string {
  const body = text.trim();
  const head = title?.replace(/\s+/g, " ").trim(); // 제목은 반드시 한 줄 (줄바꿈은 띄어쓰기로)
  const tagLine = [...new Set((tags ?? []).map(normalizeTag).filter(Boolean))].map((t) => `#${t}`).join(" ");

  let memo = head ? `${head}\n${body}` : body;
  if (tagLine) memo += `\n\n${tagLine}`;
  return memo;
}

/** ISO 시각 → "2026-12-21 11:40 (KST)" */
export function formatKst(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} (KST)`;
}

/** 커넥터가 책을 고를 때 보는 서재의 책 한 권 (mcp_list_books가 돌려주는 값 중 쓰는 것만) */
export interface LibraryBook {
  id: string;
  title: string;
  status: string; // reading | complete | wishlist
  total_pages: number;
}

export type BookMatch =
  | { kind: "one"; book: LibraryBook; partial: boolean } // partial: 제목이 똑같지 않고 일부만 맞음
  | { kind: "several"; candidates: LibraryBook[] }
  | { kind: "none" };

/** 책 제목을 한 줄로 — 제목에 줄바꿈이 있어도 안내 글의 다른 줄처럼 보이지 않게 */
export function oneLine(title: string): string {
  return title.replace(/\s+/g, " ").trim();
}

/** 책 이름 비교용 열쇠: 소문자로 바꾸고 띄어쓰기를 모두 뺀다 ("총 균 쇠" = "총균쇠") */
export function bookKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, "");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 서재에서 책 한 권을 고른다. 딱 한 권으로 정해질 때만 "one"이고, 헷갈리면 고르지 않는다.
 *  1) id 모양(UUID)이면 그 id의 책만 본다 — 없으면 "none"이고, 제목으로 다시 찾지 않는다
 *     (지워진 책의 id가 다른 책 제목과 우연히 맞아 엉뚱한 책에 저장되는 일을 막는다)
 *  2) 제목이 똑같은 책(띄어쓰기·대소문자 무시)  3) 2)가 없을 때만, 제목에 이 말이 들어 있는 책
 * 2)나 3)에서 여러 권이 나오면 "several" → 저장하지 않고 사용자에게 묻는다.
 * 3)에서 한 권이면 partial=true. 메모 추가는 그대로 저장하지만, 되돌릴 수 없는 이동은 그 책이 맞는지 먼저 묻는다
 * (서재에 "이방인 해설서"만 있을 때 "이방인"으로 옮겨 달라고 하면 엉뚱한 책으로 가기 때문).
 *
 * 이 커넥터에는 메모를 고치거나 지우거나 옮긴 것을 되돌리는 도구가 없어서 잘못 고르면 되돌리기 어렵다
 * → 여기서 먼저 엄격하게 골라 한국어로 후보를 안내하고, DB에는 책 제목이 아니라 책 id를 보낸다.
 */
export function matchBook(books: LibraryBook[], query: string): BookMatch {
  const q = query.trim();
  const key = bookKey(q);
  if (!key) return { kind: "none" };
  if (UUID_RE.test(q)) {
    const byId = books.find((b) => b.id.toLowerCase() === q.toLowerCase());
    return byId ? { kind: "one", book: byId, partial: false } : { kind: "none" };
  }
  const exact = books.filter((b) => bookKey(b.title) === key);
  if (exact.length === 1) return { kind: "one", book: exact[0], partial: false };
  if (exact.length > 1) return { kind: "several", candidates: exact };
  const partial = books.filter((b) => bookKey(b.title).includes(key));
  if (partial.length === 1) return { kind: "one", book: partial[0], partial: true };
  if (partial.length > 1) return { kind: "several", candidates: partial };
  return { kind: "none" };
}

/** 메모 위치 표시: "p.98" / "37%" / 없으면 빈 글자. 0%도 위치다 */
export function positionText(memo: { page: number | null; percent?: number | null }): string {
  if (memo.page) return `p.${memo.page}`;
  return memo.percent !== null && memo.percent !== undefined ? `${memo.percent}%` : "";
}

export const POSITION_NEEDS_BOOK_TEXT =
  "쪽수(page)나 퍼센트(percent)는 책(book)과 함께 보내 주세요. 어느 책인지 사용자에게 물어봐 주세요.";
export const ONE_POSITION_TEXT = "쪽수(page)와 퍼센트(percent) 중 하나만 보내 주세요.";

const STATUS_LABEL: Record<string, string> = { reading: "읽는 중", complete: "완독", wishlist: "읽을 책" };
const MAX_CANDIDATES = 5;

/** 여러 권이 맞을 때의 안내 — 읽는 중인 책을 먼저, 최대 5권. 제목이 같은 책도 구분할 수 있게 id를 함께 보여 준다 */
export function severalBooksText(query: string, candidates: LibraryBook[]): string {
  const sorted = [...candidates].sort((a, b) => Number(b.status === "reading") - Number(a.status === "reading"));
  const lines = sorted
    .slice(0, MAX_CANDIDATES)
    .map((b) => `- ${oneLine(b.title)} (${STATUS_LABEL[b.status] ?? b.status}) [id: ${b.id}]`);
  if (candidates.length > MAX_CANDIDATES) lines.push(`- … 외 ${candidates.length - MAX_CANDIDATES}권`);
  return (
    `"${query}"에 맞는 책이 ${candidates.length}권이라 아무것도 바꾸지 않았어요.\n${lines.join("\n")}\n` +
    "어느 책인지 사용자에게 물어본 뒤, 그 책의 정확한 제목을 book에 넣어 다시 보내 주세요. " +
    "제목이 똑같은 책이면 위의 id를 book에 넣으세요."
  );
}

/** 옮기려는데 제목이 일부만 맞을 때: 옮기지 않고 그 책이 맞는지 묻게 한다 */
export function confirmBookText(query: string, book: LibraryBook): string {
  return (
    `제목이 "${query}"와 똑같은 책은 없고, 「${oneLine(book.title)}」에 그 말이 들어 있어요. 아직 옮기지 않았어요.\n` +
    `옮긴 뒤에는 되돌릴 수 없으니 이 책이 맞는지 사용자에게 물어보고, 맞다고 하면 book에 이 id를 넣어 다시 보내 주세요: ${book.id}`
  );
}

export function noBookToMoveText(query: string): string {
  return `서재에 "${query}"에 맞는 책이 없어서 메모를 옮기지 않았어요. 사용자에게 책 제목을 확인해 주세요.`;
}

export function noBookText(query: string): string {
  return `서재에 "${query}"에 맞는 책이 없어서 저장하지 않았어요. 사용자에게 책 제목을 확인하거나, book 없이 보내 외부 메모로 저장하세요.`;
}

export function pageBeyondText(title: string, totalPages: number, page: number): string {
  return `「${oneLine(title)}」은 ${totalPages}쪽까지 있어서 ${page}쪽으로는 저장하지 않았어요. 사용자에게 쪽수를 확인해 주세요.`;
}

/** DB가 책 메모 저장을 거절했는데 이유를 알아보지 못했을 때의 안내 (DB가 쓴 영어 설명은 보여 주지 않는다) */
export const BOOK_MEMO_REJECTED_TEXT =
  "책 메모를 저장하지 못했어요. 서재가 방금 바뀌었을 수 있어요(책 삭제 등). 사용자에게 알리고 다시 시도해 주세요.";
export const MOVE_REJECTED_TEXT =
  "메모를 옮기지 못했어요. 서재가 방금 바뀌었을 수 있어요(책 삭제 등). 메모는 그대로 외부 메모에 있어요. 사용자에게 알리고 다시 시도해 주세요.";

/**
 * 책 id로 저장·이동을 요청했는데도 DB(mcp_add_book_memo, mcp_move_memo_to_book)가 거절했을 때(22023)
 * 아는 이유면 안내 문장을, 모르면 null을 돌려준다.
 * 책은 커넥터가 이미 골랐으므로, 책 때문에 여기까지 오는 경우는 그 사이에 서재가 바뀐 때(쪽수 변경·책 삭제)뿐이다.
 * DB가 쓴 영어 설명에는 이 커넥터에 없는 도구(list_books)를 쓰라는 말이 있어서 그대로 보여 주지 않는다.
 */
export function bookMemoErrorText(message: string): string | null {
  if (message === "memo not found") {
    return "그 id의 메모를 찾지 못해서 옮기지 않았어요. list_recent_memos로 메모 id를 다시 확인해 주세요.";
  }
  const already = message.match(/^memo is already on the book "(.*)"$/s);
  if (already) return `그 메모는 이미 「${oneLine(already[1])}」의 책 메모라서 바꾸지 않았어요. 외부 메모만 책으로 옮길 수 있어요.`;
  // 책 제목에 따옴표·괄호가 있어도 마지막 "(N pages)" 앞까지를 제목으로 본다
  const beyond = message.match(/^page (\d+) is beyond "(.*)" \((\d+) pages\)$/s);
  return beyond ? pageBeyondText(beyond[2], Number(beyond[3]), Number(beyond[1])) : null;
}
