// 이 파일이 하는 일: 기록 화면의 [통계] — 기록을 직접 불러와 [독서량 · 습관 · 책] 셋으로 나눠 보여 준다
// - 독서량(StatsPages): 기간별 쪽수, 이전 기간과 비교, 막대그래프, 책별 독서량
// - 습관(StatsHabit): 연속 독서, 독서 잔디, 독서 유형·요일 패턴·독서법
// - 책(StatsBooks): 완독 권수·평균 완독일, 장르 분포, 추천 도서, 월별 완독
// 차트·잔디 색은 globals.css의 CSS 변수(--chart-*, --streak-*)로 관리한다 (밝은/어두운 값이 따로 있다)
"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Book, ReadingLog } from "@/types/database";
import { parseLocalDate } from "@/lib/date";
import { getPeriodView, type Period } from "@/lib/reading/periods";
import { analyzeReading } from "@/lib/reading/insights";
import { loadAllLogs } from "@/lib/reading/load-logs";
import { readingStreak } from "@/lib/reading/streak";
import { StatsPages } from "@/components/record/StatsPages";
import { StatsHabit } from "@/components/record/StatsHabit";
import { StatsBooks } from "@/components/record/StatsBooks";
import { Empty, Tabs, type Option } from "@/components/ui/kit";

type Section = "pages" | "habit" | "books";

const SECTIONS: readonly Option<Section>[] = [
  { id: "pages", label: "독서량" },
  { id: "habit", label: "습관" },
  { id: "books", label: "책" },
];

interface Props {
  userId: string;
  today: string; // 오늘(로컬 YYYY-MM-DD) — AppShell의 useToday 값. 연속 독서 일수와 기간을 세는 기준이다 (자정이 지나면 바뀐다)
  // AppShell의 기록·책 목록. 내용은 쓰지 않고, 바뀌면 다시 불러오는 신호로만 쓴다
  // (통계에서 책 상세로 갔다가 쪽수를 기록하고 돌아와도 이 화면은 남아 있기 때문)
  logsVersion?: unknown;
  booksVersion?: unknown;
  onOpenBook?: (bookId: string) => void;
  onOpenRecordDate?: (date: string) => void; // 그날의 일기·기록 열기
  onAddBook?: () => void;
}

export function StatsTab({ userId, today, logsVersion, booksVersion, onOpenBook, onOpenRecordDate, onAddBook }: Props) {
  const supabase = getSupabaseBrowserClient();
  const [books, setBooks] = useState<Book[]>([]);
  const [logs, setLogs] = useState<ReadingLog[]>([]);
  const [loading, setLoading] = useState(true);
  // 독서 기록을 전부 받지 못했거나 책 목록 조회가 실패했을 때 true — "0쪽"·"0권" 같은 틀린 통계를 보여 주지 않고 다시 시도하게 한다
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0); // "다시 시도"를 누르면 올라가서 다시 불러온다
  const [section, setSection] = useState<Section>("pages");
  // 보고 있는 기간 — 장르 분포의 "선택 기간"도 이것을 따르므로 여기서 들고 있는다
  const [period, setPeriod] = useState<Period>("weekly");
  const [offset, setOffset] = useState(0); // 0 = 오늘이 포함된 기간, 1 = 바로 이전 기간 …

  useEffect(() => {
    let cancelled = false; // 이 조회보다 나중에 시작한 조회가 있으면(다시 시도 등) 이 결과는 버린다
    async function load() {
      const [{ data: booksData, error: booksError }, allLogs] = await Promise.all([
        supabase.from("books").select("*").eq("user_id", userId),
        // Supabase 응답 한도(기본 1000줄)를 넘어도 끝까지 받는다 — 일부만 받으면 총 페이지·차트가 실제보다 적게 나온다
        loadAllLogs(supabase, userId),
      ]);
      if (cancelled) return;
      setBooks((booksData as Book[]) || []);
      setLogs(allLogs ?? []);
      setLoadFailed(allLogs === null || Boolean(booksError));
      setLoading(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  // supabase 인스턴스는 싱글턴이라 deps에서 제외해도 안전
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, reloadCount, logsVersion, booksVersion]);

  // 연속 독서 일수 — 이 화면이 방금 받은 기록의 날짜로 직접 센다 (저장된 users.streak는 쓰지 않는다)
  const streak = useMemo(() => readingStreak(logs, today), [logs, today]);

  // 독서 습관 분석 (규칙 기반, 기록이 바뀔 때만 다시 계산)
  const streakDays = streak.current;
  const insights = useMemo(
    () => analyzeReading(logs, books, streakDays, parseLocalDate(today)),
    [logs, books, streakDays, today]
  );

  const view = useMemo(() => getPeriodView(period, offset, parseLocalDate(today)), [period, offset, today]);

  // 날짜별 전체 페이지
  const pagesByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of logs) map.set(log.date, (map.get(log.date) || 0) + log.pages_read);
    return map;
  }, [logs]);

  if (loading) return <p className="py-16 text-center text-muted">통계를 불러오는 중…</p>;

  if (loadFailed) {
    return (
      <Empty
        action="다시 불러오기"
        onAction={() => {
          setLoading(true);
          setReloadCount((n) => n + 1);
        }}
      >
        통계를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.
      </Empty>
    );
  }

  return (
    <div>
      <Tabs options={SECTIONS} value={section} onChange={setSection} label="통계 종류" className="mb-4" />
      {section === "pages" ? (
        <StatsPages
          logs={logs}
          books={books}
          today={today}
          pagesByDate={pagesByDate}
          period={period}
          offset={offset}
          view={view}
          onPeriodChange={(p) => {
            setPeriod(p);
            setOffset(0);
          }}
          onOffsetChange={(n) => setOffset(Math.max(0, n))}
          onOpenBook={onOpenBook}
          onOpenRecordDate={onOpenRecordDate}
          onAddBook={onAddBook}
        />
      ) : section === "habit" ? (
        <StatsHabit streak={streak} pagesByDate={pagesByDate} today={today} insights={insights} />
      ) : (
        <StatsBooks books={books} logs={logs} view={view} insights={insights} onOpenBook={onOpenBook} onAddBook={onAddBook} />
      )}
    </div>
  );
}
