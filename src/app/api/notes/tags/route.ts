// 이 파일이 하는 일: 메모 자동 태그 — 메모 id를 받아 Cloudflare Workers AI로 태그 1~3개를 만들어 reading_notes.tags에 저장
// POST { ids: string[] } (최대 10개, 본인 메모만) → { results: [{ id, tags }] }
//
// - AI: wrangler.jsonc의 "ai" 바인딩(env.AI). Cloudflare 무료 한도(하루 10,000 neurons) 안에서 쓰고, 키가 필요 없다.
//   무료 한도를 넘기면 AI 호출이 실패할 뿐 요금이 나가지 않는다(무료 요금제). 그 메모는 tags가 NULL로 남아 다음에 다시 시도한다.
// - 로컬 `next dev`에는 AI 바인딩이 없어서 503을 돌려준다 (화면은 태그 없이 그대로 동작).
// - 일관성: 사용자가 이미 쓰는 태그 목록을 함께 넘겨 "뜻이 같으면 기존 태그를 다시 쓰라"고 한다 → 같은 태그로 메모가 이어진다.
// - 아주 짧은 메모(12자 미만)는 AI를 부르지 않고 빈 태그로 표시한다(본문 #해시태그는 화면에서 따로 읽는다).
// - tags가 NULL인 메모만 처리하고, 저장도 "아직 NULL일 때만" 한다 → 직접 고친 태그를 덮어쓰지 않고, 반복 요청에 AI를 다시 부르지 않는다.
import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getClaimsSafe } from "@/lib/supabase/claims";
import { cleanTags, inlineHashtags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";

const MAX_IDS = 10;
const MIN_CHARS_FOR_AI = 12;
const MAX_MEMO_CHARS = 1500; // 프롬프트에 넣는 메모 길이 (긴 메모는 앞부분만)
const MAX_EXISTING_TAGS = 40;
const AI_TIMEOUT_MS = 12_000;
// 앞 모델이 실패하거나 태그를 못 뽑으면 다음 모델로
const MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SYSTEM_PROMPT = `너는 독서 메모에 태그를 붙이는 도우미다. 메모의 핵심 주제·개념을 나타내는 한국어 태그를 1~3개 고른다.
규칙:
- 각 태그는 띄어쓰기 없는 짧은 명사(2~8자). '#'은 붙이지 않는다.
- 책 제목, 저자 이름, 그리고 '독서', '메모', '생각', '책', '느낌' 같은 너무 일반적인 말은 쓰지 않는다.
- "기존 태그" 중에 뜻이 같거나 아주 가까운 것이 있으면 새로 만들지 말고 그 태그를 그대로 쓴다.
- 다른 설명 없이 JSON 배열 하나만 출력한다. 예: ["부조리","실존"]`;

type AiBinding = { run: (model: string, input: unknown) => Promise<unknown> };

function getAi(): AiBinding | null {
  try {
    const env = getCloudflareContext().env as unknown as { AI?: AiBinding };
    return env.AI ?? null;
  } catch {
    return null; // next dev 등 Cloudflare 밖
  }
}

// 모델마다 응답 모양이 달라서 글자만 꺼낸다
function responseText(out: unknown): string {
  if (typeof out === "string") return out;
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  if (typeof o?.response === "string") return o.response;
  if (Array.isArray(o?.response)) return JSON.stringify(o.response);
  const c = o?.choices?.[0]?.message?.content;
  return typeof c === "string" ? c : "";
}

function parseTagList(text: string): string[] {
  const t = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const m = t.match(/\[[\s\S]*?\]/);
  if (m) {
    try {
      const arr: unknown = JSON.parse(m[0]);
      if (Array.isArray(arr)) return cleanTags(arr.filter((x): x is string => typeof x === "string"), 3);
    } catch {
      // 아래 쉼표/샵 구분으로
    }
  }
  return cleanTags(
    t.split(/[,\n#、]/).map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 10),
    3
  );
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// 무료 한도(하루 neurons)를 다 쓴 오류 — 다른 모델로 넘어가도 같은 한도라 바로 멈춘다
function isQuotaError(message: string): boolean {
  return /4006|daily free allocation|neurons|quota|rate limit|429/i.test(message);
}

type Suggestion = { tags: string[] } | { failed: true } | { quota: true };

async function suggestTags(ai: AiBinding, memo: string, bookTitle: string | null, existing: string[]): Promise<Suggestion> {
  const user = `책: ${bookTitle ?? "(책과 무관한 메모)"}\n기존 태그: ${existing.join(", ") || "(없음)"}\n메모: ${memo}`;
  for (const model of MODELS) {
    try {
      const out = await withTimeout(
        ai.run(model, {
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: user },
          ],
          max_tokens: 512,
          temperature: 0.2,
        }),
        AI_TIMEOUT_MS
      );
      const tags = parseTagList(responseText(out)).filter(
        (t) => !bookTitle || t.replace(/\s+/g, "") !== bookTitle.replace(/\s+/g, "")
      );
      if (tags.length > 0) return { tags };
      // 태그를 못 뽑았으면 다음 모델로
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[tags] ${model} failed:`, message);
      if (isQuotaError(message)) return { quota: true };
      // 시간 초과면 (취소되지 않고 뒤에서 계속 도는) 추론을 하나 더 겹쳐 부르지 않는다 — 다음에 다시
      if (message === "timeout") return { failed: true };
    }
  }
  return { failed: true }; // 모두 실패 → 저장하지 않음(NULL로 남아 다음에 다시)
}

function topExisting(rows: { tags: string[] | null }[]): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) for (const t of row.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_EXISTING_TAGS).map(([t]) => t);
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids)
    ? [...new Set(body.ids.filter((x): x is string => typeof x === "string" && UUID_RE.test(x)))].slice(0, MAX_IDS)
    : [];
  if (ids.length === 0) return NextResponse.json({ error: "ids가 필요해요" }, { status: 400 });

  const supabase = await getSupabaseServerClient();
  const claims = await getClaimsSafe(supabase.auth);
  if (!claims) return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
  const userId = claims.sub;

  const ai = getAi();
  if (!ai) return NextResponse.json({ error: "AI를 쓸 수 없는 환경이에요", results: [] }, { status: 503 });

  // tags 칸을 함께 읽어 마이그레이션 여부를 AI를 부르기 전에 확인한다 (칸이 없으면 42703)
  const notesRes = await supabase
    .from("reading_notes")
    .select("id, content, book_id, tags, is_public")
    .eq("user_id", userId)
    .in("id", ids);
  if (notesRes.error) {
    const missingColumn = notesRes.error.code === "42703";
    return NextResponse.json(
      { error: missingColumn ? "태그 칸이 아직 없어요 (supabase-migration-book-memo-tags.sql 필요)" : "메모를 불러오지 못했어요", results: [] },
      { status: missingColumn ? 503 : 500 }
    );
  }
  // 이미 태그가 있는 메모(직접 고친 태그 포함)는 건드리지 않는다 → 같은 요청이 반복돼도 AI를 다시 부르지 않는다
  const notes = (notesRes.data ?? []).filter((n) => n.tags === null);
  if (notes.length === 0) return NextResponse.json({ results: [] });

  // 사용자가 이미 쓰는 태그 (많이 쓴 순). 공개 메모의 태그는 남도 읽을 수 있으므로(RLS "Public notes are readable")
  // 공개 메모에는 공개 메모에 이미 쓴 태그만 후보로 준다 — 비공개 메모의 태그가 공개 메모로 옮겨 가지 않게
  const { data: tagRows } = await supabase
    .from("reading_notes")
    .select("tags, is_public")
    .eq("user_id", userId)
    .not("tags", "is", null)
    .order("created_at", { ascending: false })
    .limit(500);
  const rows = (tagRows ?? []) as { tags: string[] | null; is_public: boolean }[];
  const existingAll = topExisting(rows);
  const existingPublic = topExisting(rows.filter((r) => r.is_public));

  const bookIds = [...new Set(notes.map((n) => n.book_id).filter((x): x is string => Boolean(x)))];
  const titleById = new Map<string, string>();
  if (bookIds.length > 0) {
    const { data: books } = await supabase.from("books").select("id, title").eq("user_id", userId).in("id", bookIds);
    for (const b of books ?? []) titleById.set(b.id, b.title);
  }

  let quotaHit = false;
  const results = await Promise.all(
    notes.map(async (n) => {
      const text = plainNoteText(n.content).trim();
      // 본문에 이미 #해시태그가 있으면 그건 화면에서 따로 읽으므로 여기서는 AI 태그만 저장
      const inline = new Set(inlineHashtags(n.content).map((t) => t.toLowerCase()));
      let tags: string[];
      if (text.length < MIN_CHARS_FOR_AI) tags = [];
      else {
        if (quotaHit) return { id: n.id, tags: null };
        const s = await suggestTags(
          ai,
          text.slice(0, MAX_MEMO_CHARS),
          n.book_id ? titleById.get(n.book_id) ?? null : null,
          n.is_public ? existingPublic : existingAll
        );
        if ("quota" in s) {
          quotaHit = true;
          return { id: n.id, tags: null };
        }
        if ("failed" in s) return { id: n.id, tags: null };
        tags = s.tags.filter((t) => !inline.has(t.toLowerCase()));
      }
      // 그사이 사용자가 태그를 직접 고쳤거나(더 이상 NULL이 아님) 공개 여부를 바꿨으면 저장하지 않는다
      // (비공개 후보로 만든 태그가 방금 공개로 바꾼 메모에 들어가지 않게) — 다음에 다시 시도된다
      const { data: saved, error } = await supabase
        .from("reading_notes")
        .update({ tags })
        .eq("id", n.id)
        .eq("user_id", userId)
        .is("tags", null)
        .eq("is_public", n.is_public)
        .select("id");
      if (error) {
        console.warn("[tags] save failed:", error.message);
        return { id: n.id, tags: null };
      }
      return { id: n.id, tags: saved && saved.length > 0 ? tags : null };
    })
  );

  // 무료 한도를 다 쓰면 503 → 이 페이지에서는 더 요청하지 않는다 (저장된 결과는 함께 돌려준다)
  return NextResponse.json({ results, ...(quotaHit ? { error: "오늘 AI 무료 한도를 다 썼어요" } : {}) }, { status: quotaHit ? 503 : 200 });
}
