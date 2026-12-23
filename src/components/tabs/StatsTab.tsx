// 이 파일이 하는 일: 통계 탭 — 요약 지표, 기간별 독서량(이전/다음 기간 이동, 이전 기간 대비, 막대를 누르면 책별 순위),
// 독서 습관 분석, 장르 분포, 추천 도서, 스트릭 캘린더, 월별 완독
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, ResponsiveContainer,
} from "recharts";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { GENRE_INFO } from "@/lib/game/stats";
import type { Book, Genre, ReadingLog } from "@/types/database";
import { toLocalDateStr } from "@/lib/date";
import {
  getPeriodView, inRange, RESET_LABEL, type DateGroup, type DateRange, type Period,
} from "@/lib/reading/periods";
import { analyzeReading } from "@/lib/reading/insights";
import { loadAllLogs } from "@/lib/reading/load-logs";
import { readingStreak } from "@/lib/reading/streak";
import { HabitCard, BookPicksCard } from "@/components/tabs/ReadingInsights";

// 차트·잔디 색은 globals.css의 CSS 변수(--chart-*, --streak-*)로 관리한다.
// 라이트/다크가 각각 따로 정해져 있어 다크모드에서도 대비가 유지된다.

// ─── 타입 ────────────────────────────────────────────────
interface MonthGroup { month: string; label: string; books: Book[] }

const CARD = "bg-white dark:bg-[#242B24] rounded-2xl p-4 border border-gray-100 dark:border-gray-800";
const TITLE = "font-bold text-gray-800 dark:text-gray-100 text-sm";
// 막대 트랙·칩 배경 — 기본 gray는 푸른 기가 있어 포레스트 톤에 맞춘 따뜻한 회색/반투명 흰색을 쓴다
const TRACK = "bg-[#F0EDE7] dark:bg-white/10";
const DELETED_KEY = "__deleted__";
const RANKING_PREVIEW = 5; // 책별 순위 기본 표시 개수
const Y_AXIS_WIDTH = 34;    // 막대 선택용 투명 버튼을 차트 영역에 맞추는 데 사용

// unit: 이동 버튼 이름("이전 주"), past: 지난 기간을 볼 때 헤드라인 이름("이 주 읽은 페이지")
const PERIOD_TABS: Array<{ id: Period; label: string; unit: string; past: string }> = [
  { id: "daily",   label: "일간", unit: "날", past: "이날" },
  { id: "weekly",  label: "주간", unit: "주", past: "이 주" },
  { id: "monthly", label: "월간", unit: "달", past: "이 달" },
  { id: "yearly",  label: "연간", unit: "해", past: "이 해" },
];

const NAV_BTN =
  "w-9 h-9 shrink-0 flex items-center justify-center rounded-lg text-gray-600 dark:text-gray-300 " +
  "hover:bg-white dark:hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent disabled:cursor-default";

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={dir === "left" ? "M10 3 5 8l5 5" : "M6 3l5 5-5 5"}
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

// ─── 기간 안의 세부 지표 한 칸 ────────────────────────────
function MiniStat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="flex flex-col items-center gap-0.5 py-2 min-w-0">
      <p className="text-[10px] text-gray-500 dark:text-gray-400 whitespace-nowrap">{label}</p>
      <p className="text-sm font-bold text-gray-800 dark:text-gray-100 tabular-nums truncate max-w-full">
        {value}<span className="text-[10px] font-medium text-gray-400 dark:text-gray-500 ml-0.5">{unit}</span>
      </p>
    </div>
  );
}

// ─── 요약 지표 한 칸 ─────────────────────────────────────
function StatTile({ icon, label, value, unit }: { icon: string; label: string; value: string; unit?: string }) {
  return (
    <div className="flex flex-col items-center gap-0.5 px-1 min-w-0">
      <p className="text-[11px] text-gray-500 dark:text-gray-400 whitespace-nowrap">
        <span className="mr-0.5">{icon}</span>{label}
      </p>
      <p className="text-lg font-bold text-gray-800 dark:text-gray-100 leading-tight truncate max-w-full">
        {value}
        {unit && <span className="text-xs font-medium text-gray-400 dark:text-gray-500 ml-0.5">{unit}</span>}
      </p>
    </div>
  );
}

// ─── 이전 기간 대비 증감 배지 (화살표 + 숫자로 표시해 색에만 의존하지 않음) ─
function DeltaBadge({ current, prev, prevLabel, note }: {
  current: number; prev: number; prevLabel: string; note?: string;
}) {
  let text: string;
  let tone: string;
  if (prev === 0) {
    text = current > 0 ? "새 기록" : "기록 없음";
    tone = current > 0
      ? "bg-[#E6F0E6] text-[#2F6B33] dark:bg-[#6BA368]/15 dark:text-[#8FCB8B]"
      : "bg-[#F0EDE7] text-gray-500 dark:bg-white/10 dark:text-gray-400";
  } else {
    const pct = Math.round(((current - prev) / prev) * 100);
    if (pct > 0) {
      text = `▲ ${pct}%`;
      tone = "bg-[#E6F0E6] text-[#2F6B33] dark:bg-[#6BA368]/15 dark:text-[#8FCB8B]";
    } else if (pct < 0) {
      text = `▼ ${Math.abs(pct)}%`;
      tone = "bg-[#F6E9E4] text-[#A4513A] dark:bg-[#C0583F]/15 dark:text-[#E39A84]";
    } else {
      text = "– 0%";
      tone = "bg-[#F0EDE7] text-gray-500 dark:bg-white/10 dark:text-gray-400";
    }
  }
  return (
    <div className="text-right shrink-0">
      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${tone}`}>{text}</span>
      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
        {prevLabel} {prev.toLocaleString()}p
      </p>
      {note && <p className="text-[10px] text-gray-400 dark:text-gray-500">{note}</p>}
    </div>
  );
}

// ─── 스트릭 캘린더 (GitHub 잔디 스타일, 카드 너비에 맞춰 늘어남) ─
const STREAK_WEEKS = 15;

function getStreakColor(pages: number): string {
  if (pages <= 0)   return "var(--streak-empty)";
  if (pages <= 50)  return "var(--streak-1)"; // 1~50p
  if (pages <= 100) return "var(--streak-2)"; // 51~100p
  return "var(--streak-3)";                   // 101p+
}

function StreakCalendar({ pagesByDate }: { pagesByDate: Map<string, number> }) {
  const today = new Date();
  const todayStr = toLocalDateStr(today);

  // 오늘이 속한 주의 일요일에서 14주 전 일요일부터 시작 → 15열(주) × 7행(요일)
  const startDate = new Date(today);
  startDate.setDate(today.getDate() - today.getDay() - (STREAK_WEEKS - 1) * 7);
  startDate.setHours(0, 0, 0, 0);

  const cells: Array<{ date: string; pages: number } | null> = [];
  let activeDays = 0;
  for (let i = 0; i < STREAK_WEEKS * 7; i++) {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + i);
    const dateStr = toLocalDateStr(date);
    if (dateStr > todayStr) { cells.push(null); continue; }
    const pages = pagesByDate.get(dateStr) ?? 0;
    if (pages > 0) activeDays++;
    cells.push({ date: dateStr, pages });
  }

  // 요일 레이블은 월·수·금만 표시해 덜 복잡하게
  const DAY_LABELS = ["", "월", "", "수", "", "금", ""];

  return (
    <div className={CARD}>
      <div className="flex items-baseline justify-between mb-3">
        <h3 className={TITLE}>🌿 독서 스트릭</h3>
        <p className="text-[11px] text-gray-500 dark:text-gray-400">
          최근 {STREAK_WEEKS}주 중 <span className="font-semibold text-gray-700 dark:text-gray-200">{activeDays}일</span> 읽음
        </p>
      </div>
      <div
        className="grid gap-[3px]"
        style={{
          gridTemplateColumns: `auto repeat(${STREAK_WEEKS}, minmax(0, 1fr))`,
          gridTemplateRows: "repeat(7, auto)",
          gridAutoFlow: "column",
        }}
      >
        {DAY_LABELS.map((d, i) => (
          <div key={`label-${i}`} className="pr-1 text-[9px] leading-none flex items-center text-gray-400 dark:text-gray-500">
            {d}
          </div>
        ))}
        {cells.map((day, i) =>
          day === null ? (
            <div key={`future-${i}`} className="aspect-square" />
          ) : (
            <div
              key={day.date}
              title={day.pages > 0 ? `${day.date} · ${day.pages}p` : day.date}
              className="aspect-square rounded-[3px]"
              style={{ backgroundColor: getStreakColor(day.pages) }}
            />
          )
        )}
      </div>
      <div className="flex items-center justify-end gap-1.5 mt-3 text-[10px] text-gray-500 dark:text-gray-400">
        {[
          { color: "var(--streak-1)", label: "1–50p" },
          { color: "var(--streak-2)", label: "51–100p" },
          { color: "var(--streak-3)", label: "101p+" },
        ].map((s) => (
          <span key={s.label} className="flex items-center gap-1 ml-1.5">
            <span className="w-2.5 h-2.5 rounded-[3px]" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── 통계 탭 메인 ────────────────────────────────────────
interface Props {
  userId: string;
  today: string; // 오늘(로컬 YYYY-MM-DD) — AppShell의 useToday 값. 연속 독서 일수를 세는 기준이다 (자정이 지나면 바뀐다)
}

export function StatsTab({ userId, today }: Props) {
  const supabase = getSupabaseBrowserClient();
  const [books, setBooks] = useState<Book[]>([]);
  const [logs, setLogs] = useState<ReadingLog[]>([]);
  const [loading, setLoading] = useState(true);
  // 독서 기록을 전부 받지 못했거나 책 목록 조회가 실패했을 때 true — "0쪽"·"0권" 같은 틀린 통계를 보여 주지 않고 다시 시도하게 한다
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0); // "다시 시도"를 누르면 올라가서 다시 불러온다
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("daily");
  // 0 = 오늘이 포함된 기간, 1 = 바로 이전 기간 …
  const [offset, setOffset] = useState(0);
  // 차트에서 누른 막대의 인덱스 (null이면 기간 전체)
  const [selectedBar, setSelectedBar] = useState<number | null>(null);
  const [showAllRanking, setShowAllRanking] = useState(false);
  // 장르 분포 범위 — 전체 기간 또는 독서량 카드에서 보고 있는 기간
  const [genreScope, setGenreScope] = useState<"all" | "period">("all");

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
  }, [userId, reloadCount]);

  // 연속 독서 일수 — 이 탭이 방금 받은 기록의 날짜로 직접 센다 (저장된 users.streak는 쓰지 않는다)
  const streakDays = useMemo(() => readingStreak(logs, today).current, [logs, today]);

  // 독서 습관 분석 (규칙 기반, 기록이 바뀔 때만 다시 계산)
  const insights = useMemo(() => analyzeReading(logs, books, streakDays), [logs, books, streakDays]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <p className="text-sm">통계 불러오는 중...</p>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-gray-500 dark:text-gray-400">
        <p className="text-sm">통계를 불러오지 못했어요</p>
        <button
          onClick={() => {
            setLoading(true);
            setReloadCount((n) => n + 1);
          }}
          className="px-4 py-2 rounded-xl bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white text-sm font-medium transition-colors"
        >
          다시 시도
        </button>
      </div>
    );
  }

  // ── 기본 집계 ──────────────────────────────────────────
  const totalPages     = logs.reduce((s, l) => s + l.pages_read, 0);
  const completedBooks = books.filter((b) => b.status === "complete").length;

  // 평균 완독 기간 (추가일 → 완독일, 일 단위)
  const completedWithDates = books.filter((b) => b.status === "complete" && b.completed_at && b.created_at);
  const avgCompletionDays = completedWithDates.length > 0
    ? Math.round(
        completedWithDates.reduce((sum, b) => {
          return (
            sum +
            (new Date(b.completed_at!).getTime() - new Date(b.created_at).getTime()) /
              (1000 * 60 * 60 * 24)
          );
        }, 0) / completedWithDates.length
      )
    : null;

  // 날짜별 전체 페이지 맵
  const pagesByDate = new Map<string, number>();
  for (const log of logs) {
    pagesByDate.set(log.date, (pagesByDate.get(log.date) || 0) + log.pages_read);
  }

  const booksById = new Map(books.map((b) => [b.id, b]));
  function bookTitle(key: string) {
    return booksById.get(key)?.title ?? "(삭제된 책)";
  }

  // ── 보고 있는 기간 (offset 0 = 오늘이 포함된 기간) ────────────
  const view = getPeriodView(period, offset);
  const earliestDate = logs.reduce<string | null>((min, l) => (min === null || l.date < min ? l.date : min), null);
  // 더 이전 기록이 있을 때만 뒤로, 오늘이 포함된 기간보다 앞으로는 못 간다
  const canGoBack    = earliestDate !== null && view.focus.start > earliestDate;
  const canGoForward = offset > 0;
  const periodUnit   = PERIOD_TABS.find((t) => t.id === period)!.unit;

  function sumRange(r: DateRange) {
    let sum = 0;
    for (const [date, pages] of pagesByDate) if (inRange(date, r)) sum += pages;
    return sum;
  }

  // 그룹(막대)마다 책별 페이지를 집계한다
  function buildPeriod(groups: DateGroup[], range: DateRange) {
    const byGroup = groups.map(() => new Map<string, number>());
    for (const log of logs) {
      if (!inRange(log.date, range)) continue;
      const gi = groups.findIndex((g) => inRange(log.date, g));
      if (gi < 0) continue;
      const key = log.book_id ?? DELETED_KEY;
      byGroup[gi].set(key, (byGroup[gi].get(key) ?? 0) + log.pages_read);
    }
    const bars = groups.map((g, gi) => {
      let pages = 0;
      for (const p of byGroup[gi].values()) pages += p;
      return { label: g.label, pages };
    });
    return { bars, byGroup };
  }

  const activeGroups = view.groups;
  const activeData   = buildPeriod(activeGroups, view.chartRange);
  const hasChartData = activeData.bars.some((b) => b.pages > 0);
  const barIdx = selectedBar !== null && selectedBar < activeGroups.length ? selectedBar : null;

  // 책별 순위 — 선택한 막대(없으면 차트 전체)를 읽은 페이지가 많은 순으로 정렬
  const rankingMap = new Map<string, number>();
  for (const m of barIdx !== null ? [activeData.byGroup[barIdx]] : activeData.byGroup) {
    for (const [key, pages] of m) rankingMap.set(key, (rankingMap.get(key) ?? 0) + pages);
  }
  const ranking = Array.from(rankingMap, ([key, pages]) => ({ key, pages, title: bookTitle(key) }))
    .filter((r) => r.pages > 0)
    .sort((a, b) => b.pages - a.pages || a.title.localeCompare(b.title, "ko"));
  const rankingMax   = ranking[0]?.pages ?? 0;
  const rankingTotal = ranking.reduce((s, r) => s + r.pages, 0);
  const visibleRanking = showAllRanking ? ranking : ranking.slice(0, RANKING_PREVIEW);

  function resetSelection() {
    setSelectedBar(null);
    setShowAllRanking(false);
  }

  function changePeriod(p: Period) {
    setPeriod(p);
    setOffset(0);
    resetSelection();
  }

  function moveOffset(next: number) {
    setOffset(Math.max(0, next));
    resetSelection();
  }

  function toggleBar(idx: number) {
    setSelectedBar(barIdx === idx ? null : idx);
    setShowAllRanking(false);
  }

  // ── 헤드라인: 기간 합계 vs 이전 기간 (진행 중이면 같은 기간끼리) ──
  const currentPages = sumRange(view.focus);
  const prevPages    = sumRange(view.prev);
  const prevFullPages = view.prevFull ? sumRange(view.prevFull) : null;

  // ── 기간 세부 지표 ──────────────────────────────────────
  function countReadDays(r: DateRange) {
    let n = 0;
    for (const [date, pages] of pagesByDate) if (pages > 0 && inRange(date, r)) n++;
    return n;
  }
  const focusBooks = new Set(
    logs.filter((l) => l.pages_read > 0 && inRange(l.date, view.focus)).map((l) => l.book_id ?? DELETED_KEY)
  ).size;
  const focusCompleted = books.filter(
    (b) => b.status === "complete" && b.completed_at && inRange(toLocalDateStr(new Date(b.completed_at)), view.focus)
  ).length;
  const chartTotal = activeData.bars.reduce((s, b) => s + b.pages, 0);

  const miniStats: Array<{ label: string; value: string; unit: string }> = period === "daily"
    ? [
        { label: "읽은 책",   value: `${focusBooks}`,                         unit: "권" },
        { label: "완독",      value: `${focusCompleted}`,                     unit: "권" },
        { label: "7일 평균",  value: `${Math.round(chartTotal / 7)}`,         unit: "p" },
        { label: "7일 중",    value: `${countReadDays(view.chartRange)}`,     unit: "일 읽음" },
      ]
    : [
        { label: "읽은 날",   value: `${countReadDays(view.focus)}/${view.elapsedDays}`, unit: "일" },
        { label: "하루 평균", value: `${Math.round(currentPages / view.elapsedDays)}`,  unit: "p" },
        { label: "읽은 책",   value: `${focusBooks}`,                                   unit: "권" },
        { label: "완독",      value: `${focusCompleted}`,                               unit: "권" },
      ];

  // ── 장르 분포 (많이 읽은 순) — 전체 또는 독서량 카드에서 보고 있는 기간 ─
  const genreLogs = genreScope === "all" ? logs : logs.filter((l) => inRange(l.date, view.chartRange));
  const genreRows = (Object.entries(GENRE_INFO) as Array<[Genre, (typeof GENRE_INFO)[Genre]]>)
    .map(([key, info]) => ({
      key,
      label: info.label,
      stat: info.stat,
      color: info.color,
      pages: genreLogs.filter((l) => l.genre === key).reduce((s, l) => s + l.pages_read, 0),
    }))
    .filter((g) => g.pages > 0)
    .sort((a, b) => b.pages - a.pages);
  const genreTotal = genreRows.reduce((s, g) => s + g.pages, 0);

  // ── 월별 완독 그룹 (완독 시각을 로컬 날짜로 변환해 월을 구함) ─
  const monthGroups: MonthGroup[] = (() => {
    const map = new Map<string, Book[]>();
    books
      .filter((b) => b.status === "complete" && b.completed_at)
      .forEach((b) => {
        const month = toLocalDateStr(new Date(b.completed_at!)).slice(0, 7);
        if (!map.has(month)) map.set(month, []);
        map.get(month)!.push(b);
      });
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, monthBooks]) => ({
        month,
        label: `${month.slice(0, 4)}년 ${parseInt(month.slice(5))}월`,
        books: monthBooks.sort((a, b) => b.completed_at!.localeCompare(a.completed_at!)),
      }));
  })();

  return (
    <div className="flex flex-col gap-4">
      {/* ── 요약 지표 ── */}
      <div className={`${CARD} !px-2 !py-3 grid grid-cols-4 divide-x divide-gray-100 dark:divide-white/10`}>
        <StatTile icon="🔥" label="연속 독서" value={`${streakDays}`} unit="일" />
        <StatTile icon="📚" label="완독" value={`${completedBooks}`} unit="권" />
        <StatTile icon="📄" label="총 페이지" value={totalPages.toLocaleString()} unit="p" />
        <StatTile icon="⏱️" label="평균 완독"
          value={avgCompletionDays !== null ? `${avgCompletionDays}` : "-"}
          unit={avgCompletionDays !== null ? "일" : undefined} />
      </div>

      {/* ── 독서량 ── */}
      <div className={CARD}>
        <div className="flex items-center justify-between mb-4">
          <h3 className={TITLE}>📊 독서량</h3>
          <div className="flex p-0.5 rounded-lg bg-[#F0EDE7] dark:bg-white/5">
            {PERIOD_TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => changePeriod(t.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  period === t.id
                    ? "bg-white dark:bg-[#3D5A3E] text-[#3D5A3E] dark:text-white shadow-sm"
                    : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* 기간 이동 — 이전/다음 날·주·달·해 */}
        <div className="flex items-center gap-1 mb-4 p-1 rounded-xl bg-[#F7F5F1] dark:bg-white/5">
          <button
            type="button"
            onClick={() => moveOffset(offset + 1)}
            disabled={!canGoBack}
            aria-label={`이전 ${periodUnit}`}
            className={NAV_BTN}
          >
            <Chevron dir="left" />
          </button>
          <div className="flex-1 min-w-0 text-center">
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">{view.title}</p>
            <p className="text-[11px] leading-4 text-gray-500 dark:text-gray-400">
              {view.relative}
              {offset > 0 && (
                <>
                  {view.relative && " · "}
                  <button
                    type="button"
                    onClick={() => moveOffset(0)}
                    className="font-medium text-[#3D5A3E] dark:text-[#8FCB8B] hover:underline"
                  >
                    {RESET_LABEL[period]}
                  </button>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => moveOffset(offset - 1)}
            disabled={!canGoForward}
            aria-label={`다음 ${periodUnit}`}
            className={NAV_BTN}
          >
            <Chevron dir="right" />
          </button>
        </div>

        {/* 헤드라인 숫자 + 이전 기간 대비 */}
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">{view.relative ?? PERIOD_TABS.find((t) => t.id === period)!.past} 읽은 페이지</p>
            <p className="text-3xl font-bold text-gray-800 dark:text-gray-100 leading-tight">
              {currentPages.toLocaleString()}
              <span className="text-base font-medium text-gray-400 dark:text-gray-500 ml-0.5">p</span>
            </p>
          </div>
          <DeltaBadge
            current={currentPages}
            prev={prevPages}
            prevLabel={view.prevLabel}
            note={prevFullPages !== null ? `${view.prevFullLabel} ${prevFullPages.toLocaleString()}p` : undefined}
          />
        </div>

        {/* 기간 세부 지표 */}
        <div className="grid grid-cols-4 mt-3 rounded-xl bg-[#F7F5F1] dark:bg-white/5 divide-x divide-[#ECE8E1] dark:divide-white/10">
          {miniStats.map((m) => <MiniStat key={m.label} {...m} />)}
        </div>

        {/* 막대 차트 — 한 가지 색, 누른 막대만 진하게 */}
        <div className="h-40 mt-4 relative">
          {hasChartData ? (
            <>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeData.bars}
                margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
                barCategoryGap="25%"
                accessibilityLayer={false}
              >
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis
                  dataKey="label" interval={0} axisLine={false} tickLine={false}
                  tick={{ fontSize: period === "yearly" ? 10 : 11, fill: "var(--chart-axis)" }}
                />
                <YAxis
                  width={Y_AXIS_WIDTH} allowDecimals={false} tickCount={4} axisLine={false} tickLine={false}
                  tick={{ fontSize: 10, fill: "var(--chart-axis)" }}
                />
                <Bar dataKey="pages" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
                  {activeData.bars.map((b, i) => (
                    <Cell
                      key={b.label}
                      fill="var(--chart-bar)"
                      fillOpacity={barIdx === null || barIdx === i ? 1 : 0.3}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {/* 막대 선택 — 열마다 투명 버튼을 겹쳐 둔다. 열 전체(축 레이블 포함)가 터치 영역이라
                작은 막대도 쉽게 누를 수 있고, Recharts 내부 hover 상태에 의존하지 않아 첫 탭부터 동작한다. */}
            <div className="absolute inset-y-0 right-0 flex" style={{ left: Y_AXIS_WIDTH }}>
              {activeData.bars.map((b, i) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={() => toggleBar(i)}
                  aria-pressed={barIdx === i}
                  aria-label={`${activeGroups[i].fullLabel} ${b.pages}페이지`}
                  className={`flex-1 rounded-md cursor-pointer transition-colors hover:bg-[var(--chart-cursor)] focus-visible:outline-2 focus-visible:outline-[var(--chart-bar)] ${
                    barIdx === i ? "bg-[var(--chart-cursor)]" : ""
                  }`}
                />
              ))}
            </div>
            </>
          ) : (
            <div className="h-full flex items-center justify-center rounded-xl bg-[#F7F5F1] dark:bg-white/5">
              <p className="text-xs text-gray-400">{view.chartLabel} 기록이 없어요</p>
            </div>
          )}
        </div>

        {/* 책별 순위 */}
        {hasChartData && (
          <div className="mt-4 pt-3 border-t border-gray-100 dark:border-white/10">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                {barIdx !== null ? activeGroups[barIdx].fullLabel : view.chartLabel} · 책별 독서량
                {rankingTotal > 0 && (
                  <span className="font-normal text-gray-400 dark:text-gray-500 ml-1">
                    {rankingTotal.toLocaleString()}p
                  </span>
                )}
              </p>
              {barIdx !== null ? (
                <button
                  onClick={resetSelection}
                  className="text-[11px] font-medium text-[#3D5A3E] dark:text-[#8FCB8B] shrink-0"
                >
                  {view.chartLabel} 전체 보기
                </button>
              ) : (
                <span className="text-[11px] text-gray-400 dark:text-gray-500 shrink-0">막대를 누르면 그 기간만 보여요</span>
              )}
            </div>

            {ranking.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-3">이 기간엔 기록이 없어요</p>
            ) : (
              <ol className="flex flex-col gap-2.5">
                {visibleRanking.map((r, i) => (
                  <li key={r.key} className="flex items-center gap-2.5">
                    <span className={`w-4 text-center text-xs font-bold tabular-nums ${
                      i === 0 ? "text-[#3D5A3E] dark:text-[#8FCB8B]" : "text-gray-400 dark:text-gray-500"
                    }`}>
                      {i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[13px] text-gray-700 dark:text-gray-200 truncate">{r.title}</p>
                        <span className="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200 shrink-0">
                          {r.pages.toLocaleString()}p
                        </span>
                      </div>
                      <div className={`mt-1 h-1.5 rounded-full overflow-hidden ${TRACK}`}>
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${(r.pages / rankingMax) * 100}%`, backgroundColor: "var(--chart-bar)" }}
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {ranking.length > RANKING_PREVIEW && (
              <button
                onClick={() => setShowAllRanking((v) => !v)}
                className="w-full mt-3 text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
              >
                {showAllRanking ? "접기" : `${ranking.length - RANKING_PREVIEW}권 더 보기`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── 독서 습관 분석 ── */}
      <HabitCard insights={insights} />

      {/* ── 장르 분포 ── */}
      <div className={CARD}>
        <div className="flex items-center justify-between mb-1">
          <h3 className={TITLE}>🎨 장르 분포</h3>
          <div className="flex p-0.5 rounded-lg bg-[#F0EDE7] dark:bg-white/5">
            {([["all", "전체"], ["period", "선택 기간"]] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setGenreScope(id)}
                aria-pressed={genreScope === id}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  genreScope === id
                    ? "bg-white dark:bg-[#3D5A3E] text-[#3D5A3E] dark:text-white shadow-sm"
                    : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-3">
          {genreScope === "all" ? "전체 기간" : view.chartLabel}
          {genreTotal > 0 && ` · ${genreTotal.toLocaleString()}p`}
        </p>
        {genreRows.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">
            {genreScope === "all" ? "아직 기록이 없어요" : "이 기간엔 기록이 없어요"}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {genreRows.map((g) => {
              const pct = Math.round((g.pages / genreTotal) * 100);
              return (
                <li key={g.key}>
                  <div className="flex items-baseline justify-between gap-2 mb-1">
                    <span className="flex items-center gap-1.5 text-[13px] text-gray-700 dark:text-gray-200">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: g.color }} />
                      {g.label}
                      <span className="text-[11px] text-gray-400 dark:text-gray-500">{g.stat}</span>
                    </span>
                    <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400 shrink-0">
                      <span className="font-semibold text-gray-700 dark:text-gray-200">{pct}%</span>
                      {" · "}{g.pages.toLocaleString()}p
                    </span>
                  </div>
                  <div className={`h-1.5 rounded-full overflow-hidden ${TRACK}`}>
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: g.color }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── 추천 도서 ── */}
      <BookPicksCard insights={insights} />

      {/* ── 스트릭 캘린더 ── */}
      <StreakCalendar pagesByDate={pagesByDate} />

      {/* ── 월별 완독 목록 ── */}
      <div className={CARD}>
        <h3 className={`${TITLE} mb-3`}>📅 월별 완독 목록</h3>
        {monthGroups.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">완독한 책이 없어요</p>
        ) : (
          <div className="flex flex-col gap-2">
            {monthGroups.map((group) => {
              const open = selectedMonth === group.month;
              return (
                <div key={group.month}>
                  <button
                    onClick={() => setSelectedMonth(open ? null : group.month)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition-colors border ${
                      open
                        ? "bg-[#EEF3EE] dark:bg-[#3D5A3E]/20 border-[#9ABA9A] dark:border-[#3D5A3E]/40"
                        : "bg-[#F7F5F1] dark:bg-white/5 border-gray-100 dark:border-white/10"
                    }`}
                  >
                    <span className="font-medium text-gray-700 dark:text-gray-200">{group.label}</span>
                    <span className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                      {group.books.length}권
                      <span className="text-gray-400">{open ? "▲" : "▼"}</span>
                    </span>
                  </button>
                  {open && (
                    <ul className="mt-2 flex flex-col gap-1 pl-1">
                      {group.books.map((book) => {
                        const info = GENRE_INFO[book.genre];
                        return (
                          <li key={book.id} className="flex items-center gap-2.5 py-1.5">
                            <span className="text-base">{info.icon}</span>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">{book.title}</p>
                              <p className="text-xs text-gray-400 dark:text-gray-500 truncate">
                                {book.author} · {book.total_pages}p
                              </p>
                            </div>
                            <span className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[#F0EDE7] dark:bg-white/10 text-gray-600 dark:text-gray-300 shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: info.color }} />
                              {info.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
