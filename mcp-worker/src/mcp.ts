// 이 파일이 하는 일: Claude가 쓰는 MCP 도구 두 개 — add_memo(메모 추가), list_recent_memos(최근 메모 보기)
// add_memo에 book(책 제목)과 page(쪽수)를 주면 외부 메모가 아니라 그 책의 메모로 저장한다 ("데미안 98쪽에 기록해줘").
// 책은 서재에서 딱 한 권으로 정해질 때만 저장한다. 여러 권이 맞으면 저장하지 않고 후보를 알려 준다 (memo.ts의 matchBook).
// 메모 수정·삭제, 독서 기록·캐릭터 변경 도구는 일부러 만들지 않는다.
import { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { addBookMemo, addMemo, BookQuestError, listBooks, listRecentMemos, type MemoRow } from "./bookquest";
import {
  BOOK_MEMO_REJECTED_TEXT,
  bookMemoErrorText,
  charLength,
  composeMemo,
  formatKst,
  MAX_BOOK_LENGTH,
  MAX_MEMO_LENGTH,
  MAX_PAGE,
  MAX_TAG_LENGTH,
  MAX_TAGS,
  MAX_TITLE_LENGTH,
  matchBook,
  noBookText,
  normalizeTag,
  pageBeyondText,
  severalBooksText,
} from "./memo";

const DEFAULT_LIST_LIMIT = 5;
const MAX_LIST_LIMIT = 20;

const INSTRUCTIONS =
  "Book Quest is the user's reading tracker app. When the user asks to save a note to it " +
  "(for example '북앱에 메모해줘' or 'Book Quest에 적어 줘'), call add_memo with the note in the user's own words. " +
  "Without book, the memo appears in the app's Notes tab as an external memo from Claude. " +
  "If the user names one of their books (for example '데미안 98쪽에 기록해줘'), pass book (and page) to add_memo " +
  "so it is saved as that book's memo. How the book is chosen: a book id selects that book; otherwise titles are compared " +
  "ignoring spaces and letter case, first for a title that is exactly equal and, only when no title is equal, " +
  "for titles that contain the text. The memo is saved only when that finds exactly one book: " +
  "if it finds none or several, nothing is saved and the answer lists the candidates, so ask the user which book they mean " +
  "and call again with that exact title (or the id shown). After a book memo is saved, tell the user which book it went to. " +
  "Use list_recent_memos to check what was saved. If a save call ends without a clear answer (for example a network error), " +
  "check list_recent_memos before retrying so the memo is not saved twice. This connector cannot edit or delete memos.";

function textResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], ...(isError ? { isError: true } : {}) };
}

function errorResult(error: unknown) {
  if (error instanceof BookQuestError) return textResult(error.message, true);
  console.error("[mcp] unexpected error", error);
  return textResult("Book Quest에서 요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.", true);
}

function originLabel(memo: MemoRow): string {
  if (memo.source === "external") return memo.source_app === "claude" ? "외부 · Claude" : "외부 메모";
  const title = memo.book_title ?? "삭제된 책";
  return memo.page ? `${title} · p.${memo.page}` : title;
}

export function createServer() {
  const server = new McpServer(
    { name: "bookquest-memo", title: "Book Quest 메모", version: "1.1.0" },
    { instructions: INSTRUCTIONS }
  );

  server.registerTool(
    "add_memo",
    {
      title: "Book Quest 메모장에 메모 추가",
      description:
        "Save a memo to the user's Book Quest app notepad. Use when the user asks to note or save something " +
        "to Book Quest ('북앱', '북퀘스트'). The memo is stored with its save time. " +
        "title and tags are optional: the title becomes the first line and tags become a final '#tag' line, " +
        "because the app stores each memo as a single text. " +
        "book and page are optional: with book, the memo is saved as that book's memo (shown on the book in the app) " +
        "instead of an external memo. The book is found by id, else by an exactly equal title (ignoring spaces and case), " +
        "else by titles containing the text; nothing is saved unless that finds exactly one book.",
      inputSchema: z.object({
        text: z
          .string()
          .trim()
          .min(1)
          // DB와 같은 기준(코드 포인트)으로 센다. .max()는 이모지를 2자로 세서 DB보다 엄격하다
          .refine((value) => charLength(value) <= MAX_MEMO_LENGTH, {
            message: `Must be at most ${MAX_MEMO_LENGTH} characters`,
          })
          .describe(`The memo body, in the user's own words. Max ${MAX_MEMO_LENGTH} characters.`),
        title: z
          .string()
          .trim()
          .max(MAX_TITLE_LENGTH)
          .optional()
          .describe("Optional short title, saved as the first line."),
        tags: z
          .array(z.string().trim().min(1).max(MAX_TAG_LENGTH))
          .max(MAX_TAGS)
          .optional()
          .describe("Optional tags without '#', e.g. [\"독서\", \"아이디어\"]."),
        book: z
          .string()
          .trim()
          .max(MAX_BOOK_LENGTH) // 빈 글자("")는 "책 없음"으로 본다 (title과 같은 규칙)
          .optional()
          .describe(
            "Optional. Title of one of the user's books in Book Quest (part of the title is fine), " +
              "or a book id from an earlier 'several books match' answer. " +
              "Saves the memo as that book's memo instead of an external memo."
          ),
        page: z
          .number()
          .int()
          .min(1)
          .max(MAX_PAGE)
          .optional()
          .describe("Optional page number in that book. Only together with book."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ text, title, tags, book: bookInput, page }) => {
      const book = bookInput || undefined; // ""는 책을 안 준 것으로 본다
      if (page !== undefined && !book) {
        return textResult("쪽수(page)는 책(book)과 함께 보내 주세요. 어느 책인지 사용자에게 물어봐 주세요.", true);
      }
      // "###"처럼 #·공백만 있는 태그는 정리하면 비어서 말없이 사라지므로 미리 알린다
      if (tags?.some((tag) => !normalizeTag(tag))) {
        return textResult("태그에 글자가 없어요. '#'만 쓴 태그는 빼고 다시 보내 주세요.", true);
      }
      const content = composeMemo(text, title, tags);
      if (charLength(content) > MAX_MEMO_LENGTH) {
        return textResult(`제목·태그를 합친 메모가 ${MAX_MEMO_LENGTH}자를 넘어요. 조금 줄여 주세요.`, true);
      }
      if (book) {
        try {
          // 책은 커넥터가 먼저 고른다 — 딱 한 권으로 정해질 때만 저장한다
          const match = matchBook(await listBooks(env), book);
          if (match.kind === "none") return textResult(noBookText(book), true);
          if (match.kind === "several") return textResult(severalBooksText(book, match.candidates), true);
          const target = match.book;
          if (page !== undefined && target.total_pages > 0 && page > target.total_pages) {
            return textResult(pageBeyondText(target.title, target.total_pages, page), true);
          }
          const memo = await addBookMemo(env, target.id, content, page ?? null);
          return textResult(
            [
              `「${memo.book_title}」 책 메모로 저장했어요${memo.page ? ` (p.${memo.page})` : ""}.`,
              `저장 시각: ${formatKst(memo.created_at)}`,
              `메모 id: ${memo.id}`,
              "앱의 서재 → 그 책 카드의 메모, 또는 노트 탭 → 책 메모에서 볼 수 있어요.",
              "",
              memo.content,
            ].join("\n")
          );
        } catch (error) {
          // 책을 고른 뒤에 DB가 거절한 경우 (그 사이에 책이 지워졌거나 쪽수가 바뀜). DB가 쓴 영어 설명은 그대로 보여 주지 않는다
          if (error instanceof BookQuestError && error.kind === "input") {
            const known = bookMemoErrorText(error.message);
            if (known) return textResult(known, true);
            // 로그에는 DB 문장의 고정된 앞부분만 남긴다 (따옴표 뒤에는 책 제목·id가 올 수 있다)
            console.warn("[mcp] mcp_add_book_memo rejected:", error.message.split('"')[0].trim());
            return textResult(BOOK_MEMO_REJECTED_TEXT, true);
          }
          return errorResult(error);
        }
      }
      try {
        const memo = await addMemo(env, content);
        return textResult(
          [
            "Book Quest 메모장에 저장했어요.",
            `저장 시각: ${formatKst(memo.created_at)}`,
            `메모 id: ${memo.id}`,
            "앱의 노트 탭 → 외부 메모(Claude)에서 볼 수 있어요.",
            "",
            memo.content,
          ].join("\n")
        );
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "list_recent_memos",
    {
      title: "Book Quest 최근 메모 보기",
      description:
        "List the user's most recent Book Quest memos (book memos and external memos), newest first, " +
        "with save time and where each memo came from. Read-only.",
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIST_LIMIT)
          .default(DEFAULT_LIST_LIMIT)
          .describe(`How many memos to return (default ${DEFAULT_LIST_LIMIT}, max ${MAX_LIST_LIMIT}).`),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit }) => {
      try {
        const memos = await listRecentMemos(env, limit);
        if (memos.length === 0) return textResult("아직 메모가 없어요.");
        const lines = memos.map(
          (m, i) => `${i + 1}. [${formatKst(m.created_at)} · ${originLabel(m)}] (id: ${m.id})\n${m.content}`
        );
        return textResult(`최근 메모 ${memos.length}개 (최신순)\n\n${lines.join("\n\n")}`);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  return server;
}
