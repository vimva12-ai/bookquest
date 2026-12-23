// 이 파일이 하는 일: "연결해서 읽기"의 메모들을 Workers AI로 요약한다 (공유할 글을 만들 때)
// POST { ids: string[] (최대 100개, 본인 메모만), tags?: string[] } → { summary, points, used, clipped }
//
// - 버튼을 눌렀을 때만 부른다. 결과는 DB에 저장하지 않는다 (화면이 새로고침 전까지만 기억한다).
// - 밖으로 공유할 글이라 일기(source='journal')는 설정과 상관없이 언제나 뺀다.
// - 무료 한도(하루 10,000 neurons)는 자동 태그·주간 회고와 나눠 쓴다. 다 쓰면 429 (요금은 없다).
// - 로컬 `next dev`에는 AI 바인딩이 없어 503.
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getClaimsSafe } from "@/lib/supabase/claims";
import {
  MAX_SUMMARY_NOTES,
  SUMMARY_SYSTEM_PROMPT,
  buildSummaryPrompt,
  enoughToSummarize,
  parseSummary,
  summaryNotes,
  type ThreadSummary,
} from "@/lib/thread-summary";
import { shareTags } from "@/lib/thread-share";
import { AI_MODELS, chatInput, getAi, isQuotaError, responseMeta, responseText, withTimeout } from "@/lib/workers-ai";

const AI_TIMEOUT_MS = 30_000;
const REQUEST_HARD_LIMIT_MS = 70_000; // Cloudflare 약 100초 응답 제한 안에 끝낸다
const MIN_CALL_MS = 8_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: NextRequest) {
  const started = Date.now();
  const body = (await request.json().catch(() => null)) as { ids?: unknown; tags?: unknown } | null;
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);
  const ids = [...new Set(strings(body?.ids).filter((x) => UUID_RE.test(x)))].slice(0, MAX_SUMMARY_NOTES);
  if (ids.length === 0) return fail("요약할 메모가 없어요", 400);

  const supabase = await getSupabaseServerClient();
  const claims = await getClaimsSafe(supabase.auth);
  if (!claims) return fail("로그인이 필요해요", 401);
  const userId = claims.sub;

  const ai = getAi();
  if (!ai) return fail("지금은 AI를 쓸 수 없는 환경이에요", 503);

  const notesRes = await supabase
    .from("reading_notes")
    .select("id, content, source, tags, book_id, created_at")
    .eq("user_id", userId)
    .neq("source", "journal")
    .in("id", ids);
  if (notesRes.error) return fail("메모를 불러오지 못했어요", 500);
  const notes = summaryNotes(notesRes.data ?? []);
  if (!enoughToSummarize(notes)) return fail("메모가 짧아서 요약할 내용이 부족해요", 400);

  const bookIds = [...new Set(notes.map((n) => n.book_id).filter((x): x is string => Boolean(x)))];
  const bookTitleById = new Map<string, string>();
  if (bookIds.length > 0) {
    const { data } = await supabase.from("books").select("id, title").eq("user_id", userId).in("id", bookIds);
    for (const b of data ?? []) bookTitleById.set(b.id, b.title);
  }
  const { prompt, clipped } = buildSummaryPrompt(notes, shareTags(strings(body?.tags), notes), bookTitleById);

  for (const model of AI_MODELS) {
    const callMs = Math.min(AI_TIMEOUT_MS, started + REQUEST_HARD_LIMIT_MS - Date.now());
    if (callMs < MIN_CALL_MS) break;
    const callStart = Date.now();
    try {
      const out = await withTimeout(
        ai.run(
          model,
          chatInput(
            model,
            [
              { role: "system", content: SUMMARY_SYSTEM_PROMPT },
              { role: "user", content: prompt },
            ],
            1000,
            0.3
          )
        ),
        callMs
      );
      const parsed = parseSummary(responseText(out));
      if (parsed) {
        console.log(`[summary] ${model} ok ${Date.now() - callStart}ms (${notes.length} notes)`);
        const result: ThreadSummary = { ...parsed, used: notes.length, clipped };
        return NextResponse.json(result);
      }
      // 왜 못 썼는지 요약만 남긴다 (본문은 로그에 넣지 않는다)
      console.warn(`[summary] ${model} unparsable ${Date.now() - callStart}ms (${responseMeta(out)})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[summary] ${model} failed after ${Date.now() - callStart}ms:`, message);
      if (isQuotaError(message)) return fail("오늘 무료 AI 사용량을 다 썼어요. 내일 오전 9시 이후에 다시 해 주세요", 429);
    }
  }
  return fail("AI가 요약을 만들지 못했어요. 잠시 뒤 다시 해 주세요", 502);
}
