// 이 파일이 하는 일: Claude 커넥터용 최소 MCP 서버 (Streamable HTTP, stateless, tools 전용)
// 공식 SDK는 express/ajv 등을 끌고 와서 Cloudflare Workers(eval 금지)에서 문제가 되므로,
// JSON-RPC 2.0 위의 MCP 핵심 메서드(initialize / ping / tools/list / tools/call)만 직접 구현한다.
// 실제 DB 작업은 McpBackend(→ Supabase mcp_* 함수)에 위임한다.

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export const MAX_MEMO_LENGTH = 5000;

// ── 백엔드 인터페이스 (route.ts에서 Supabase RPC로 구현) ──────────
export class McpAuthError extends Error {}
export class McpInputError extends Error {}

export interface McpBackend {
  checkToken(): Promise<void>;
  addMemo(content: string): Promise<unknown>;
  // 책 메모로 저장 (책 제목 또는 id, 쪽수 선택) — mcp_add_book_memo (현재 정의는 supabase-migration-book-memo-strict.sql)
  addBookMemo(book: string, content: string, page: number | null): Promise<unknown>;
  searchMemos(query: string, limit: number): Promise<unknown>;
  listBooks(): Promise<unknown>;
  linkMemos(memoA: string, memoB: string): Promise<unknown>;
}

// ── JSON-RPC 타입 ────────────────────────────────────────────────
type JsonRpcId = string | number | null;

interface JsonRpcMessage {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string };
}

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

// ── 도구 정의 ────────────────────────────────────────────────────
const TOOLS = [
  {
    name: "add_memo",
    title: "Book Quest에 메모 추가",
    description:
      "Save a memo to the user's Book Quest app. Use this when the user asks to note, jot down, or save a thought to Book Quest. " +
      "If the user names one of their books (e.g. '데미안 98쪽에 이 메모 기록해줘'), pass `book` (and `page` if given): " +
      "the memo is saved on that book as a book memo. Without `book` it is saved as an external memo. " +
      "The memo is saved only when `book` identifies exactly one book: an exact title match wins, otherwise part of the title must match a single book. " +
      "If several books match, the error lists up to five candidates — ask the user which one. If none matches, call list_books or save without `book`. " +
      "Nothing is saved in either case; do not guess. " +
      "Returns the new memo id, which can be passed to link_memos.",
    inputSchema: {
      type: "object",
      properties: {
        content: {
          type: "string",
          description: `The memo text, in the user's words. Max ${MAX_MEMO_LENGTH} characters.`,
          minLength: 1,
          maxLength: MAX_MEMO_LENGTH,
        },
        book: {
          type: "string",
          description:
            "Optional. Title (or id from list_books) of the user's book this memo belongs to. Spacing and case are ignored; part of the title works if it matches one book.",
          maxLength: 200,
        },
        page: {
          type: "integer",
          minimum: 1,
          description: "Optional page number in that book. Only used together with `book`.",
        },
      },
      required: ["content"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "search_memos",
    title: "Book Quest 메모 검색",
    description:
      "Search the user's Book Quest memos (both book memos and external memos) by text in the memo or the book title, ignoring case. " +
      "Leave query empty to get the most recent memos. Results are newest first. " +
      "Each result has id, content, source ('book' or 'external'), source_app (the app that wrote it, such as 'manual' or 'claude'; may be null), " +
      "book_title (null for external memos), page (may be null), created_at and link_count (how many other memos it is linked to). " +
      "Diary entries (the app's daily journal) are never returned or counted.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text to search for. Optional." },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Max results (default 10)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "list_books",
    title: "Book Quest 책 목록",
    description:
      "List every book in the user's Book Quest library, newest first. " +
      "Each book has id, title, author, status ('reading', 'complete' or 'wishlist'), read_pages and total_pages. " +
      "Use it to check a title or to get a book id before calling add_memo with `book`. " +
      "It returns no memos; use search_memos for those.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "link_memos",
    title: "Book Quest 메모 연결",
    description:
      "Link two of the user's Book Quest memos so they appear as related notes. " +
      "Get memo ids from add_memo or search_memos. Linking an already linked pair is a no-op.",
    inputSchema: {
      type: "object",
      properties: {
        memo_id_a: { type: "string", description: "First memo id (uuid)." },
        memo_id_b: { type: "string", description: "Second memo id (uuid)." },
      },
      required: ["memo_id_a", "memo_id_b"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

const SERVER_INSTRUCTIONS =
  "Book Quest is the user's reading tracker. add_memo with a `book` (and optional `page`) saves the memo on that book, " +
  "like a memo written in the app; without `book` it lands in the 'external memos' section of the Notes tab. " +
  "Use list_books to check titles, search_memos to find existing memos and link_memos to connect related ones.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── 메시지 처리 ──────────────────────────────────────────────────
function rpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolText(value: unknown, isError = false) {
  return {
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function callTool(backend: McpBackend, name: unknown, rawArgs: unknown) {
  const args = asObject(rawArgs);
  switch (name) {
    case "add_memo": {
      const content = typeof args.content === "string" ? args.content.trim() : "";
      if (!content) throw new McpInputError("content is required");
      if (content.length > MAX_MEMO_LENGTH) throw new McpInputError(`content is longer than ${MAX_MEMO_LENGTH} characters`);
      const book = typeof args.book === "string" ? args.book.trim() : "";
      if (book) {
        if (book.length > 200) throw new McpInputError("book is longer than 200 characters");
        let page: number | null = null;
        if (args.page !== undefined && args.page !== null) {
          const n = typeof args.page === "string" ? Number(args.page) : args.page;
          if (typeof n !== "number" || !Number.isInteger(n) || n < 1) throw new McpInputError("page must be a positive integer");
          page = n;
        }
        return toolText({ saved: true, saved_as: "book_memo", memo: await backend.addBookMemo(book, content, page) });
      }
      return toolText({ saved: true, saved_as: "external_memo", memo: await backend.addMemo(content) });
    }
    case "search_memos": {
      const query = typeof args.query === "string" ? args.query : "";
      const limit = typeof args.limit === "number" && Number.isFinite(args.limit) ? Math.trunc(args.limit) : 10;
      return toolText({ memos: await backend.searchMemos(query, Math.min(50, Math.max(1, limit))) });
    }
    case "list_books":
      return toolText({ books: await backend.listBooks() });
    case "link_memos": {
      const a = typeof args.memo_id_a === "string" ? args.memo_id_a.trim() : "";
      const b = typeof args.memo_id_b === "string" ? args.memo_id_b.trim() : "";
      if (!UUID_RE.test(a) || !UUID_RE.test(b)) throw new McpInputError("memo_id_a and memo_id_b must be memo ids (uuid)");
      if (a.toLowerCase() === b.toLowerCase()) throw new McpInputError("memo_id_a and memo_id_b must be different");
      return toolText(await backend.linkMemos(a.toLowerCase(), b.toLowerCase()));
    }
    default:
      return null; // 알 수 없는 도구
  }
}

async function handleMessage(msg: JsonRpcMessage, backend: McpBackend): Promise<JsonRpcResponse | null> {
  const isNotification = !("id" in msg) || msg.id === undefined;
  const id: JsonRpcId = isNotification ? null : (msg.id as JsonRpcId);

  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    // 클라이언트가 보낸 response 객체(result/error)는 무시
    if (isNotification || "result" in msg || "error" in msg) return null;
    return rpcError(id, INVALID_REQUEST, "Invalid JSON-RPC request");
  }
  if (isNotification) return null; // notifications/initialized 등 — 응답 없음

  const params = asObject(msg.params);
  switch (msg.method) {
    case "initialize": {
      await backend.checkToken(); // 잘못된 토큰이면 연결 단계에서 바로 실패
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : LATEST_PROTOCOL_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "bookquest", title: "Book Quest", version: "1.0.0" },
          instructions: SERVER_INSTRUCTIONS,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    case "tools/call": {
      try {
        const result = await callTool(backend, params.name, params.arguments);
        if (!result) return rpcError(id, INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
        return { jsonrpc: "2.0", id, result };
      } catch (e) {
        if (e instanceof McpAuthError) throw e; // HTTP 401로 처리
        // 도구 실행 오류는 모델이 볼 수 있도록 result.isError로 반환 (MCP 규약)
        const message = e instanceof McpInputError ? e.message : "Book Quest에서 요청을 처리하지 못했어요";
        return { jsonrpc: "2.0", id, result: toolText(message, true) };
      }
    }
    default:
      return rpcError(id, METHOD_NOT_FOUND, `Method not found: ${msg.method}`);
  }
}

// HTTP 본문(JSON 문자열) → 응답. null이면 202 Accepted (notification만 받은 경우)
export async function handleMcpBody(
  body: string,
  backend: McpBackend
): Promise<{ status: number; json: JsonRpcResponse | JsonRpcResponse[] | null }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { status: 400, json: rpcError(null, PARSE_ERROR, "Parse error") };
  }

  const isBatch = Array.isArray(parsed);
  const messages = (isBatch ? parsed : [parsed]) as unknown[];
  if (messages.length === 0) return { status: 400, json: rpcError(null, INVALID_REQUEST, "Empty batch") };

  const responses: JsonRpcResponse[] = [];
  for (const m of messages) {
    try {
      const res = await handleMessage(asObject(m) as JsonRpcMessage, backend);
      if (res) responses.push(res);
    } catch (e) {
      if (e instanceof McpAuthError) throw e;
      const id = (asObject(m).id ?? null) as JsonRpcId;
      responses.push(rpcError(id, INTERNAL_ERROR, "Internal error"));
    }
  }

  if (responses.length === 0) return { status: 202, json: null };
  return { status: 200, json: isBatch ? responses : responses[0] };
}
