// 이 파일이 하는 일: Claude가 쓰는 MCP 도구 두 개 — add_memo(메모 추가), list_recent_memos(최근 메모 보기)
// 메모 수정·삭제, 독서 기록·캐릭터 변경 도구는 일부러 만들지 않는다.
import { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { addMemo, BookQuestError, listRecentMemos, type MemoRow } from "./bookquest";
import {
  charLength,
  composeMemo,
  formatKst,
  MAX_MEMO_LENGTH,
  MAX_TAG_LENGTH,
  MAX_TAGS,
  MAX_TITLE_LENGTH,
  normalizeTag,
} from "./memo";

const DEFAULT_LIST_LIMIT = 5;
const MAX_LIST_LIMIT = 20;

const INSTRUCTIONS =
  "Book Quest is the user's reading tracker app. When the user asks to save a note to it " +
  "(for example '북앱에 메모해줘' or 'Book Quest에 적어 줘'), call add_memo with the note in the user's own words. " +
  "Memos saved here appear in the app's Notes tab as external memos from Claude. " +
  "Use list_recent_memos to check what was saved. This connector cannot edit or delete memos.";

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
    { name: "bookquest-memo", title: "Book Quest 메모", version: "1.0.0" },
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
        "because the app stores each memo as a single text.",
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
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ text, title, tags }) => {
      // "###"처럼 #·공백만 있는 태그는 정리하면 비어서 말없이 사라지므로 미리 알린다
      if (tags?.some((tag) => !normalizeTag(tag))) {
        return textResult("태그에 글자가 없어요. '#'만 쓴 태그는 빼고 다시 보내 주세요.", true);
      }
      const content = composeMemo(text, title, tags);
      if (charLength(content) > MAX_MEMO_LENGTH) {
        return textResult(`제목·태그를 합친 메모가 ${MAX_MEMO_LENGTH}자를 넘어요. 조금 줄여 주세요.`, true);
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
