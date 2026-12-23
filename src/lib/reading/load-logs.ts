// 이 파일이 하는 일: 독서 기록(reading_logs)·책 메모(reading_notes)를 Supabase에서 "빠짐없이" 가져오기
//
// Supabase는 한 번의 응답으로 돌려주는 줄 수에 한도가 있다 ("Max rows", 기본 1000줄). 한도를 넘으면 오류 없이
// 일부만 돌아오므로, 스탯·퀘스트처럼 "전부 더해서" 계산하는 곳은 꼭 여기 함수를 쓴다 (원리는 src/lib/supabase/fetch-all.ts).
// supabase 클라이언트는 부르는 쪽에서 넘겨받는다 — 서버(page.tsx)와 브라우저(AppShell) 양쪽에서 쓴다 (Critical Rules #2).
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllById } from "@/lib/supabase/fetch-all";
import type { ReadingLog, ReadingNote } from "@/types/database";

/**
 * 첫 화면용: 요청 1번으로 최근 기록부터 가져온다 (서버가 그리는 첫 화면의 조회 횟수를 늘리지 않으려고).
 * - 한도 안이면 전부 오고 complete = true.
 * - 한도를 넘으면 "최근 것부터 한도만큼"만 오고 complete = false → 화면이 뜬 뒤 브라우저가 loadAllLogs로 전부 다시 받는다.
 *   최근 것부터 받기 때문에, "이번 달 1일과 이번 주 월요일 중 더 이른 날"부터의 기록이 한도(기본 1000줄) 안에 다 들어오면
 *   독서 기록으로 세는 퀘스트(오늘·이번 주·이번 달)는 첫 화면부터 맞다. (메모 퀘스트는 메모를 화면이 뜬 뒤에 받으므로 예외)
 *   한도가 아주 작게 설정돼 그 기간 기록도 다 못 들어오면, 전부 다시 받을 때까지 잠깐 적게 보인다.
 * - 조회에 실패하면 빈 목록 + complete = false (마찬가지로 브라우저가 다시 받는다).
 */
export async function loadFirstScreenLogs(
  supabase: SupabaseClient,
  userId: string
): Promise<{ logs: ReadingLog[]; complete: boolean }> {
  const { data, error, count } = await supabase
    .from("reading_logs")
    .select("*", { count: "exact" })
    .eq("user_id", userId)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error || !data) return { logs: [], complete: false };
  return { logs: data as ReadingLog[], complete: count !== null && data.length >= count };
}

/**
 * 그 사용자의 독서 기록 전부. 전부 받지 못했으면(오류·시간 초과·중단) null — 일부만으로 스탯을 저장하지 않게.
 * timeoutMs: 요청 하나의 시간 제한 (안 주면 기본값 30초)
 */
export async function loadAllLogs(
  supabase: SupabaseClient,
  userId: string,
  timeoutMs?: number
): Promise<ReadingLog[] | null> {
  const { rows, complete } = await fetchAllById<ReadingLog>((afterId, signal) => {
    const query = supabase
      .from("reading_logs")
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .order("id")
      .abortSignal(signal);
    return afterId ? query.gt("id", afterId) : query;
  }, timeoutMs);
  return complete ? rows : null;
}

/** 그 사용자의 책 메모 전부 (외부 메모·일기 제외 — 퀘스트·서재의 메모 수에 쓴다). 전부 받지 못했으면 null */
export async function loadAllBookNotes(
  supabase: SupabaseClient,
  userId: string,
  timeoutMs?: number
): Promise<ReadingNote[] | null> {
  const { rows, complete } = await fetchAllById<ReadingNote>((afterId, signal) => {
    const query = supabase
      .from("reading_notes")
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .eq("source", "book")
      .order("id")
      .abortSignal(signal);
    return afterId ? query.gt("id", afterId) : query;
  }, timeoutMs);
  return complete ? rows : null;
}
