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
import { fetchJournalAi } from "@/lib/journal-settings";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getClaimsSafe } from "@/lib/supabase/claims";
import { cleanTags, inlineHashtags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import {
  AI_MODELS as MODELS,
  chatInput,
  getAi,
  isQuotaError,
  responseMeta,
  responseText,
  withTimeout,
  type AiBinding,
} from "@/lib/workers-ai";

const MAX_IDS = 10;
const MIN_CHARS_FOR_AI = 12;
const MAX_MEMO_CHARS = 1500; // 프롬프트에 넣는 메모 길이 (긴 메모는 앞부분만)
const MAX_EXISTING_TAGS = 40;
// Workers AI는 같은 계정의 요청을 줄 세워 처리해서, 여러 개를 동시에 부르면 뒤쪽이 기다리다 시간 초과된다
// (시간 초과돼도 추론은 뒤에서 끝까지 돌아 무료 한도만 쓴다) → 한 번에 하나씩, 요청 전체 시간도 제한
const AI_TIMEOUT_MS = 20_000;
// 요청 시작부터 잰다. Cloudflare는 약 100초 안에 응답해야 하므로:
const REQUEST_BUDGET_MS = 45_000; // 이 시간이 지나면 새 메모는 시작하지 않고 돌려준다(다음에 다시)
const REQUEST_HARD_LIMIT_MS = 75_000; // AI 호출은 이 시각을 넘지 않게 잘라 부른다(두 번째 모델 포함)
const MIN_CALL_MS = 5_000; // 남은 시간이 이보다 적으면 AI를 부르지 않는다
// 앞 모델이 실패하거나 태그를 못 뽑으면 다음 모델로
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SYSTEM_PROMPT = `너는 독서 메모에 태그를 붙이는 도우미다. 메모의 핵심 주제·개념을 나타내는 한국어 태그를 1~3개 고른다.
규칙:
- 각 태그는 띄어쓰기 없는 짧은 명사(2~8자). '#'은 붙이지 않는다.
- 책 제목, 저자 이름, 그리고 '독서', '메모', '생각', '책', '느낌' 같은 너무 일반적인 말은 쓰지 않는다.
- "기존 태그" 중에 뜻이 같거나 아주 가까운 것이 있으면 새로 만들지 말고 그 태그를 그대로 쓴다.
- 다른 설명 없이 JSON 배열 하나만 출력한다. 예: ["부조리","실존"]`;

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

type Suggestion = { tags: string[] } | { failed: true } | { quota: true };

async function suggestTags(
  ai: AiBinding,
  memo: string,
  bookTitle: string | null,
  existing: string[],
  deadline: number
): Promise<Suggestion> {
  const user = `책: ${bookTitle ?? "(책과 무관한 메모)"}\n기존 태그: ${existing.join(", ") || "(없음)"}\n메모: ${memo}`;
  for (const model of MODELS) {
    const started = Date.now();
    const callMs = Math.min(AI_TIMEOUT_MS, deadline - started);
    if (callMs < MIN_CALL_MS) break; // 시간이 모자라면 이번에는 그만(NULL로 남아 다음에 다시)
    try {
      const out = await withTimeout(
        ai.run(
          model,
          chatInput(
            model,
            [
              { role: "system", content: SYSTEM_PROMPT },
              { role: "user", content: user },
            ],
            512,
            0.2
          )
        ),
        callMs
      );
      const tags = parseTagList(responseText(out)).filter(
        (t) => !bookTitle || t.replace(/\s+/g, "") !== bookTitle.replace(/\s+/g, "")
      );
      if (tags.length > 0) {
        console.log(`[tags] ${model} ok ${Date.now() - started}ms`);
        return { tags };
      }
      // 태그를 못 뽑았으면 다음 모델로 (왜 못 뽑았는지 요약만 남긴다 — 본문은 로그에 넣지 않는다)
      console.warn(`[tags] ${model} no tags ${Date.now() - started}ms (${responseMeta(out)})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[tags] ${model} failed after ${Date.now() - started}ms:`, message);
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
  const requestStart = Date.now();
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
    .select("id, content, book_id, tags, is_public, source")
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
  let notes = (notesRes.data ?? []).filter((n) => n.tags === null);
  // 일기는 계정 설정(users.journal_ai)이 켜져 있을 때만 AI에 보낸다. 화면이 요청해도 서버가 다시 확인한다
  // (다른 기기에서 껐을 수 있다. 설정을 읽지 못하면 보내지 않는다)
  if (notes.some((n) => n.source === "journal") && !(await fetchJournalAi(supabase, userId))) {
    notes = notes.filter((n) => n.source !== "journal");
  }
  if (notes.length === 0) return NextResponse.json({ results: [] });

  // 사용자가 이미 쓰는 태그 (많이 쓴 순). 공개 메모의 태그는 남도 읽을 수 있으므로(RLS "Public notes are readable")
  // 공개 메모에는 공개 메모에 이미 쓴 태그만 후보로 준다 — 비공개 메모의 태그가 공개 메모로 옮겨 가지 않게
  const { data: tagRows } = await supabase
    .from("reading_notes")
    .select("tags, is_public")
    .eq("user_id", userId)
    .not("tags", "is", null)
    .neq("source", "journal") // 일기에서 나온 태그는 다른 메모의 후보로 보내지 않는다 (일기 내용이 새지 않게)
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
  const tagOne = async (n: (typeof notes)[number]): Promise<{ id: string; tags: string[] | null }> => {
    const text = plainNoteText(n.content).trim();
    // 본문에 이미 #해시태그가 있으면 그건 화면에서 따로 읽으므로 여기서는 AI 태그만 저장
    const inline = new Set(inlineHashtags(n.content).map((t) => t.toLowerCase()));
    let tags: string[];
    if (text.length < MIN_CHARS_FOR_AI) tags = [];
    else {
      if (quotaHit || Date.now() - requestStart > REQUEST_BUDGET_MS) return { id: n.id, tags: null };
      // 일기는 AI에 보내기 직전에 설정을 한 번 더 확인한다 (앞 메모를 처리하는 사이 다른 기기에서 껐을 수 있다)
      if (n.source === "journal" && !(await fetchJournalAi(supabase, userId))) return { id: n.id, tags: null };
      const s = await suggestTags(
        ai,
        text.slice(0, MAX_MEMO_CHARS),
        n.book_id ? titleById.get(n.book_id) ?? null : null,
        n.is_public ? existingPublic : existingAll,
        requestStart + REQUEST_HARD_LIMIT_MS
      );
      if ("quota" in s) {
        quotaHit = true;
        return { id: n.id, tags: null };
      }
      if ("failed" in s) return { id: n.id, tags: null };
      tags = s.tags.filter((t) => !inline.has(t.toLowerCase()));
    }
    // AI를 기다리는 사이 본문이 바뀌었으면(일기를 고쳐 다시 저장한 경우 등) 예전 본문으로 만든 태그는 버린다
    // — 바뀐 본문은 그 저장이 따로 요청한다
    const { data: current } = await supabase
      .from("reading_notes")
      .select("content")
      .eq("id", n.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!current || current.content !== n.content) return { id: n.id, tags: null };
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
  };
  // 한 번에 하나씩 (위 AI_TIMEOUT_MS 설명 참고)
  const results: { id: string; tags: string[] | null }[] = [];
  for (const n of notes) results.push(await tagOne(n));

  // 무료 한도를 다 쓰면 503 → 이 페이지에서는 더 요청하지 않는다 (저장된 결과는 함께 돌려준다)
  return NextResponse.json({ results, ...(quotaHit ? { error: "오늘 AI 무료 한도를 다 썼어요" } : {}) }, { status: quotaHit ? 503 : 200 });
}
