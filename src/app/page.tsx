// 이 파일이 하는 일: 메인 페이지 — 서버에서 사용자 데이터 로드 후 앱 셸로 전달
//
// ⚡ 속도: 서버(Worker)에서 Supabase까지 한 번 다녀오는 데 운영 기준 약 0.15~0.17초가 걸린다
//   (2026-12 측정, Worker가 미국 서부에서 실행될 때). 그래서 조회를 하나씩 기다리지 않고
//   한꺼번에(Promise.all) 보낸다. 로그인 확인도 getUser()(Supabase 서버 왕복) 대신
//   getClaims()(토큰 서명을 공개키로 직접 검증, 공개키는 10분 캐시)로 한다.
//   (RLS(auth.uid() = user_id)는 "남의 데이터"를 막을 뿐, 다른 곳에서 로그아웃된 세션의 토큰을
//   만료(최대 1시간) 전에 막지는 못한다 — getUser() 대신 getClaims()를 쓰는 대가. CLAUDE.md 참고)
import { redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getClaimsSafe } from "@/lib/supabase/claims";
import { AppShell } from "@/components/AppShell";
import { todayInTimeZone, toLocalDateStr } from "@/lib/date";
import { WIDGET_CONNECT_PARAM } from "@/lib/android-app";
import { loadFirstScreenLogs } from "@/lib/reading/load-logs";
import type { Book, CharacterData } from "@/types/database";

// ⏱ 단계별 시간 기록 — 운영 로그(wrangler tail / 대시보드 Observability)에 "[perf /]" 한 줄로 남는다.
//   사용자 정보·책 내용은 남기지 않고 시간(ms)·개수·크기(KB)만 남긴다. 필요 없어지면 timed()와 console.log를 지우면 된다.
function timed<T>(times: Record<string, number>, name: string, query: PromiseLike<T>): Promise<T> {
  const start = Date.now();
  return Promise.resolve(query).then((result) => {
    times[name] = Date.now() - start;
    return result;
  });
}

function utf8Bytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const startedAt = Date.now();
  const supabase = await getSupabaseServerClient();

  // 로그인 확인 (토큰 서명 검증 — 보통 네트워크 왕복 없음). 예외도 "로그인 안 됨"으로 처리
  const claims = await getClaimsSafe(supabase.auth);
  const claimsMs = Date.now() - startedAt;
  if (!claims) redirect("/login");
  const userId = claims.sub;

  // ── 6개 테이블을 한꺼번에 조회 ──
  const queryMs: Record<string, number> = {};
  const queriesStartedAt = Date.now();
  const [
    { data: profileRow },
    { data: statsRow },
    { data: equipmentRow },
    { data: titles },
    { data: books },
    { logs: readingLogs, complete: logsComplete },
  ] = await Promise.all([
    timed(queryMs, "users", supabase.from("users").select("*").eq("id", userId).single()),
    timed(queryMs, "stats", supabase.from("user_stats").select("*").eq("user_id", userId).single()),
    timed(queryMs, "equipment", supabase.from("user_equipment").select("*").eq("user_id", userId).single()),
    timed(queryMs, "titles", supabase.from("user_titles").select("*").eq("user_id", userId)),
    timed(
      queryMs,
      "books",
      supabase
        .from("books")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
    ),
    // 독서 기록 (퀘스트 진행도 계산용) — 요청 1번으로 최근 것부터 받는다.
    // Supabase는 한 번에 돌려주는 줄 수에 한도(기본 1000줄)가 있어서, 넘으면 최근 것만 오고 logsComplete가 false가 된다.
    // 그때는 화면이 뜬 뒤 AppShell이 나머지를 이어서 받는다 — 여기서 끝까지 받으면 첫 화면의 조회 횟수가 늘어난다.
    timed(queryMs, "logs", loadFirstScreenLogs(supabase, userId)),
  ]);
  const queriesMs = Date.now() - queriesStartedAt;

  // ── 처음 온 사용자: 없는 행만 만든다 (기존 사용자는 여기서 네트워크 왕복 없음) ──
  // user_stats·user_equipment는 users를 참조(FK)하므로 users를 먼저 만들고, 나머지 둘은 동시에
  const insertsStartedAt = Date.now();
  const nickname =
    claims.user_metadata?.full_name || claims.email?.split("@")[0] || "모험가";
  const profile =
    profileRow ??
    (
      await supabase
        .from("users")
        .insert({
          id: userId,
          nickname,
          level: 1,
          exp: 0,
          gold: 0,
          selected_title_id: "apprentice",
          streak: 0,
          last_read_date: null,
        })
        .select()
        .single()
    ).data;
  const [stats, equipment] = await Promise.all([
    statsRow ??
      supabase
        .from("user_stats")
        .insert({ user_id: userId, wisdom: 0, empathy: 0, insight: 0, creation: 0 })
        .select()
        .single()
        .then(({ data }) => data),
    equipmentRow ??
      supabase
        .from("user_equipment")
        .insert({
          user_id: userId,
          helmet: null, armor: null, cloak: null,
          weapon: null, shield: null, boots: null,
        })
        .select()
        .single()
        .then(({ data }) => data),
  ]);

  // 같은 새 사용자의 첫 요청이 동시에 두 번 오면 한쪽은 중복 오류로 행을 못 받는다(상대가 이미 만듦).
  // 그런 행만 한 번 다시 읽는다. 그래도 없으면 빈 캐릭터로 그리지 말고 오류를 낸다.
  const [profileFinal, statsFinal, equipmentFinal] = await Promise.all([
    profile ?? supabase.from("users").select("*").eq("id", userId).maybeSingle().then(({ data }) => data),
    stats ?? supabase.from("user_stats").select("*").eq("user_id", userId).maybeSingle().then(({ data }) => data),
    equipment ??
      supabase.from("user_equipment").select("*").eq("user_id", userId).maybeSingle().then(({ data }) => data),
  ]);
  if (!profileFinal || !statsFinal || !equipmentFinal) {
    throw new Error("사용자 기본 데이터를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.");
  }

  const insertsMs = Date.now() - insertsStartedAt;

  console.log(
    "[perf /] " +
      JSON.stringify({
        claimsMs,
        queriesMs,
        queryMs,
        insertsMs,
        dataMs: Date.now() - startedAt,
        books: books?.length ?? 0,
        logs: readingLogs.length,
        logsComplete, // false면 한도를 넘었거나 조회 실패 — 브라우저가 이어서 받는다
        // UTF-8 바이트 기준 (한글은 글자당 3바이트라 문자열 길이로 재면 작게 나온다)
        booksKB: Math.round(utf8Bytes(books ?? []) / 1024),
        logsKB: Math.round(utf8Bytes(readingLogs) / 1024),
      })
  );

  const characterData: CharacterData = {
    profile: profileFinal,
    stats: statsFinal,
    equipment: equipmentFinal,
    titles: titles || [],
  };

  return (
    <AppShell
      initialCharacter={characterData}
      initialBooks={(books as Book[]) || []}
      initialLogs={readingLogs}
      initialLogsComplete={logsComplete}
      userId={userId}
      openWidgetConnect={(await searchParams)[WIDGET_CONNECT_PARAM] !== undefined}
      serverToday={todayInTimeZone() ?? toLocalDateStr()}
    />
  );
}
