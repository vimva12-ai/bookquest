// 이 파일이 하는 일: AI 주간 회고 만들기 — 한 주(월~일)의 일기·메모·독서 기록을 읽어 Workers AI로 회고를 쓰고 weekly_reviews에 저장
// POST { weekStart: "YYYY-MM-DD"(월요일), tz?: "Asia/Seoul", includeJournal?: boolean } → { review }
//
// - 숫자(쪽수·기분 평균 등)는 서버가 계산하고(buildWeekFacts) AI는 문장만 쓴다.
// - 무료 한도 지키기: AI를 부르기 직전에 DB 함수 reserve_weekly_review로 "한 번 쓴다"고 먼저 적는다(예약).
//   함수가 한 사용자씩 줄 세워 확인하므로 두 창에서 동시에 눌러도 횟수가 새지 않는다.
//   · 같은 주는 만든 지 30분 안에 다시 못 만든다 · 같은 주를 1분 안에 또 누르면 거절 · 24시간에 6번까지(실패한 시도도 센다)
//   · 확인에 실패하면 AI를 부르지 않는다 · 한 번에 AI 한 번(실패 시 다음 모델 한 번) · 무료 한도 오류면 다음 모델도 부르지 않는다
//   저장된 회고는 화면이 DB에서 직접 읽으므로 다시 볼 때는 AI를 부르지 않는다.
// - 개인정보: 일기 본문은 계정 설정(users.journal_ai)이 켜져 있고 화면도 보내라고 했을 때만 보낸다.
//   아니면 일기 본문도 일기에서 나온 태그도 빼고 기분·숫자만 보낸다. 일기·메모는 길이를 잘라 보낸다.
//   기록 안의 문장은 데이터로만 다루라고 프롬프트에 적는다.
// - 날짜: 브라우저가 보낸 시간대(tz)로 "오늘"과 메모 날짜를 계산한다 (Workers는 UTC). 미래 주는 거부.
// - 로컬 `next dev`에는 AI 바인딩이 없어 503.
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getClaimsSafe } from "@/lib/supabase/claims";
import { addDaysStr, parseLocalDate } from "@/lib/journal";
import { REVIEW_SYSTEM_PROMPT, buildReviewPrompt, parseReview } from "@/lib/record/review-ai";
import { toLocalDateStr } from "@/lib/date";
import { buildWeekFacts, hasEnoughForReview, topTags } from "@/lib/record/weekly";
import { fetchJournalAi } from "@/lib/journal-settings";
import { AI_MODELS, chatInput, getAi, isQuotaError, responseMeta, responseText, withTimeout } from "@/lib/workers-ai";
import type { WeeklyReviewContent } from "@/types/database";

const COOLDOWN_MS = 30 * 60_000; // DB 함수 reserve_weekly_review의 30분과 같아야 한다
const AI_TIMEOUT_MS = 30_000;
const REQUEST_HARD_LIMIT_MS = 70_000;
const MIN_CALL_MS = 8_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIGRATION_MSG = "DB 업데이트가 필요해요 (supabase-migration-journal.sql)";

function validTimeZone(tz: unknown): string {
  if (typeof tz !== "string" || tz.length > 64) return "Asia/Seoul";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "Asia/Seoul";
  }
}

function dateIn(tz: string) {
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  return (d: Date) => fmt.format(d); // "2026-12-22"
}

export async function POST(request: NextRequest) {
  const started = Date.now();
  const body = (await request.json().catch(() => null)) as { weekStart?: unknown; tz?: unknown; includeJournal?: unknown } | null;
  const weekStart = typeof body?.weekStart === "string" ? body.weekStart : "";
  const tz = validTimeZone(body?.tz);
  const wantsJournal = body?.includeJournal !== false;
  const localDate = dateIn(tz);
  const today = localDate(new Date());

  // 진짜 있는 날짜인 월요일이고, 미래 주가 아니어야 한다
  if (!DATE_RE.test(weekStart) || toLocalDateStr(parseLocalDate(weekStart)) !== weekStart || parseLocalDate(weekStart).getDay() !== 1) {
    return NextResponse.json({ error: "주 시작일(월요일)이 필요해요" }, { status: 400 });
  }
  if (weekStart > today || weekStart < "2020-01-01") {
    return NextResponse.json({ error: "아직 오지 않은 주예요" }, { status: 400 });
  }
  const weekEnd = addDaysStr(weekStart, 6);

  const supabase = await getSupabaseServerClient();
  const claims = await getClaimsSafe(supabase.auth);
  if (!claims) return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
  const userId = claims.sub;

  const ai = getAi();
  if (!ai) return NextResponse.json({ error: "지금은 AI를 쓸 수 없는 환경이에요" }, { status: 503 });

  // 같은 주 30분 제한 — 기록을 읽기 전에 먼저 걸러 낸다 (정확한 확인은 아래 reserve_weekly_review가 다시 한다)
  const existingRes = await supabase
    .from("weekly_reviews")
    .select("updated_at")
    .eq("user_id", userId)
    .eq("week_start", weekStart)
    .maybeSingle();
  if (existingRes.error) {
    const missing = existingRes.error.code === "42P01" || existingRes.error.code === "PGRST205";
    return NextResponse.json({ error: missing ? MIGRATION_MSG : "회고를 불러오지 못했어요" }, { status: missing ? 503 : 500 });
  }
  const last = existingRes.data?.updated_at ? Date.parse(existingRes.data.updated_at) : NaN;
  if (Number.isFinite(last) && Date.now() - last < COOLDOWN_MS) {
    const waitMin = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 60_000);
    return NextResponse.json({ error: `같은 주 회고는 ${waitMin}분 뒤에 다시 만들 수 있어요` }, { status: 429 });
  }

  // 이 주의 기록 (메모·완독은 시간대 차이를 넉넉히 덮도록 앞뒤로 넓게 읽고 날짜로 거른다)
  const wideStart = `${addDaysStr(weekStart, -1)}T00:00:00Z`;
  const wideEnd = `${addDaysStr(weekEnd, 2)}T00:00:00Z`;
  const [journalRes, memoRes, logRes, doneRes] = await Promise.all([
    supabase
      .from("reading_notes")
      .select("record_date, mood, content, tags")
      .eq("user_id", userId)
      .eq("source", "journal")
      .gte("record_date", weekStart)
      .lte("record_date", weekEnd)
      .order("record_date"),
    supabase
      .from("reading_notes")
      .select("content, created_at, book_id, tags")
      .eq("user_id", userId)
      .neq("source", "journal")
      .gte("created_at", wideStart)
      .lt("created_at", wideEnd)
      .order("created_at")
      .limit(1000),
    supabase
      .from("reading_logs")
      .select("date, pages_read, book_id")
      .eq("user_id", userId)
      .gte("date", weekStart)
      .lte("date", weekEnd),
    supabase
      .from("books")
      .select("title, completed_at")
      .eq("user_id", userId)
      .not("completed_at", "is", null)
      .gte("completed_at", wideStart)
      .lt("completed_at", wideEnd),
  ]);
  if (journalRes.error) {
    const missing = journalRes.error.code === "42703";
    return NextResponse.json({ error: missing ? MIGRATION_MSG : "기록을 불러오지 못했어요" }, { status: missing ? 503 : 500 });
  }
  if (memoRes.error || logRes.error || doneRes.error) {
    return NextResponse.json({ error: "기록을 불러오지 못했어요" }, { status: 500 });
  }
  const journals = (journalRes.data ?? []) as { record_date: string; mood: number | null; content: string; tags: string[] | null }[];
  const memos = (memoRes.data ?? []) as { content: string; created_at: string; book_id: string | null; tags: string[] | null }[];
  const logs = (logRes.data ?? []) as { date: string; pages_read: number; book_id: string | null }[];
  const done = (doneRes.data ?? []) as { title: string; completed_at: string }[];

  const bookIds = [...new Set([...logs, ...memos].map((x) => x.book_id).filter((x): x is string => Boolean(x)))];
  const bookTitleById = new Map<string, string>();
  if (bookIds.length > 0) {
    const { data } = await supabase.from("books").select("id, title").eq("user_id", userId).in("id", bookIds);
    for (const b of data ?? []) bookTitleById.set(b.id, b.title);
  }

  const toLocal = (iso: string) => localDate(new Date(iso));
  const facts = buildWeekFacts({ weekStart, journals, memos, logs, completed: done, bookTitleById, localDate: toLocal });
  if (!hasEnoughForReview(facts)) {
    return NextResponse.json({ error: "이 주에는 기록이 아직 적어요. 기록이 조금 더 쌓이면 만들어 볼게요" }, { status: 400 });
  }

  // 일기 본문은 계정 설정이 켜져 있을 때만 보낸다 (다른 기기에서 껐을 수 있어 서버가 직접 확인. 읽지 못하면 보내지 않음)
  const includeJournal = wantsJournal && journals.length > 0 ? await fetchJournalAi(supabase, userId) : false;

  // AI를 부르기 직전에 사용 횟수를 먼저 적는다 (한도·동시 요청 확인. 실패한 시도도 하루 횟수에 든다)
  const reserve = await supabase.rpc("reserve_weekly_review", { p_week_start: weekStart });
  if (reserve.error) {
    const missing = reserve.error.code === "PGRST202" || reserve.error.code === "42883";
    console.warn("[review] reserve failed:", reserve.error.message);
    return NextResponse.json({ error: missing ? MIGRATION_MSG : "지금은 회고를 만들 수 없어요. 잠시 뒤 다시 해 주세요" }, { status: 503 });
  }
  const slot = (reserve.data ?? {}) as { ok?: boolean; reason?: string; wait_min?: number; max?: number };
  if (slot.ok !== true) {
    const message =
      slot.reason === "cooldown"
        ? `같은 주 회고는 ${slot.wait_min ?? 30}분 뒤에 다시 만들 수 있어요`
        : slot.reason === "busy"
        ? "방금 시도했어요. 1분 뒤에 다시 해 주세요"
        : slot.reason === "daily"
        ? `회고는 하루에 ${slot.max ?? 6}번까지 만들 수 있어요. 내일 다시 해 주세요`
        : "지금은 회고를 만들 수 없어요. 잠시 뒤 다시 해 주세요";
    return NextResponse.json({ error: message }, { status: slot.reason ? 429 : 503 });
  }

  const inWeekMemos = memos.filter((m) => {
    const d = toLocal(m.created_at);
    return d >= weekStart && d <= weekEnd;
  });
  const weekMemos = inWeekMemos.map((m) => ({
    date: toLocal(m.created_at),
    book: m.book_id ? bookTitleById.get(m.book_id) ?? null : null,
    content: m.content,
  }));
  const memoTags = topTags(inWeekMemos);
  let sendJournal = includeJournal;
  let userPrompt = buildReviewPrompt(facts, journals, weekMemos, sendJournal, memoTags);

  let content: WeeklyReviewContent | null = null;
  let usedModel = "";
  for (const [i, model] of AI_MODELS.entries()) {
    const callMs = Math.min(AI_TIMEOUT_MS, started + REQUEST_HARD_LIMIT_MS - Date.now());
    if (callMs < MIN_CALL_MS) break;
    // 다음 모델을 부르기 전에 설정을 다시 확인한다 (첫 호출을 기다리는 사이 다른 기기에서 껐을 수 있다)
    if (i > 0 && sendJournal && !(await fetchJournalAi(supabase, userId))) {
      sendJournal = false;
      userPrompt = buildReviewPrompt(facts, journals, weekMemos, false, memoTags);
    }
    const callStart = Date.now();
    try {
      const out = await withTimeout(
        ai.run(
          model,
          chatInput(
            model,
            [
              { role: "system", content: REVIEW_SYSTEM_PROMPT },
              { role: "user", content: userPrompt },
            ],
            1000,
            0.5
          )
        ),
        callMs
      );
      content = parseReview(responseText(out), facts);
      if (content) console.log(`[review] ${model} ok ${Date.now() - callStart}ms`);
      else console.warn(`[review] ${model} unparsable ${Date.now() - callStart}ms (${responseMeta(out)})`);
      if (content) {
        usedModel = model;
        break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[review] ${model} failed after ${Date.now() - callStart}ms:`, message);
      if (isQuotaError(message)) {
        return NextResponse.json(
          { error: "오늘 무료 AI 사용량을 다 썼어요. 내일 오전 9시 이후에 다시 만들어 주세요" },
          { status: 429 }
        );
      }
    }
  }
  if (!content) {
    return NextResponse.json({ error: "AI가 회고를 만들지 못했어요. 잠시 뒤 다시 해 주세요" }, { status: 502 });
  }

  const saved = await supabase
    .from("weekly_reviews")
    .upsert(
      { user_id: userId, week_start: weekStart, content, facts, model: usedModel, updated_at: new Date().toISOString() },
      { onConflict: "user_id,week_start" }
    )
    .select("*")
    .single();
  if (saved.error || !saved.data) {
    return NextResponse.json({ error: "회고를 저장하지 못했어요" }, { status: 500 });
  }
  return NextResponse.json({ review: saved.data });
}
