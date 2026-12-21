// 이 파일이 하는 일: 메인 페이지 — 서버에서 사용자 데이터 로드 후 앱 셸로 전달
//
// ⚡ 속도: 서버(Worker)에서 Supabase까지 한 번 다녀오는 데 운영 기준 약 0.15~0.17초가 걸린다
//   (2026-12 측정, Worker가 미국 서부에서 실행될 때). 그래서 조회를 하나씩 기다리지 않고
//   한꺼번에(Promise.all) 보낸다. 로그인 확인도 getUser()(Supabase 서버 왕복) 대신
//   getClaims()(토큰 서명을 공개키로 직접 검증, 공개키는 10분 캐시)로 한다.
//   데이터는 어차피 RLS(auth.uid() = user_id)가 같은 토큰으로 한 번 더 막는다.
import { redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";
import { WIDGET_CONNECT_PARAM } from "@/lib/android-app";
import type { Book, CharacterData, ReadingLog } from "@/types/database";

// ⏱ 단계별 시간 기록 — 운영 로그(wrangler tail / 대시보드 Observability)에 "[perf /]" 한 줄로 남는다.
//   사용자 정보·책 내용은 남기지 않고 시간(ms)·개수·크기(KB)만 남긴다. 필요 없어지면 timed()와 console.log를 지우면 된다.
function timed<T>(times: Record<string, number>, name: string, query: PromiseLike<T>): Promise<T> {
  const start = Date.now();
  return Promise.resolve(query).then((result) => {
    times[name] = Date.now() - start;
    return result;
  });
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const startedAt = Date.now();
  const supabase = await getSupabaseServerClient();

  // 로그인 확인 (토큰 서명 검증 — 보통 네트워크 왕복 없음)
  const { data: auth } = await supabase.auth.getClaims();
  const claimsMs = Date.now() - startedAt;
  const claims = auth?.claims;
  if (!claims?.sub) redirect("/login");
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
    { data: readingLogs },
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
    // 독서 기록 (퀘스트 진행도 계산용)
    timed(queryMs, "logs", supabase.from("reading_logs").select("*").eq("user_id", userId)),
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
        logs: readingLogs?.length ?? 0,
        booksKB: Math.round(JSON.stringify(books ?? []).length / 1024),
        logsKB: Math.round(JSON.stringify(readingLogs ?? []).length / 1024),
      })
  );

  const characterData: CharacterData = {
    profile: profile!,
    stats: stats!,
    equipment: equipment!,
    titles: titles || [],
  };

  return (
    <AppShell
      initialCharacter={characterData}
      initialBooks={(books as Book[]) || []}
      initialLogs={(readingLogs as ReadingLog[]) || []}
      userId={userId}
      openWidgetConnect={(await searchParams)[WIDGET_CONNECT_PARAM] !== undefined}
    />
  );
}
