// 이 파일이 하는 일: 통계의 [독서량] — 기간(일/주/월/년) 이동, 읽은 쪽수, 이전 기간과 비교, 막대그래프, 책별 독서량
// 막대를 누르면 그 막대만 강조되고 아래 책별 목록이 그 날(주·달) 것으로 바뀐다
// 기간을 바꾸면 고른 막대와 펼친 목록은 처음으로 돌아간다
"use client";

import { useState } from "react";
import { BarChart, Bar, CartesianGrid, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { StepNav } from "@/components/record/DateNav";
import { StatRow } from "@/components/record/StatRow";
import { Cover, Empty, SectionHead, Segment, Track, type Option } from "@/components/ui/kit";
import { toLocalDateStr } from "@/lib/date";
import { josa } from "@/lib/reading/insights";
import { inRange, RESET_LABEL, type DateRange, type Period, type PeriodView } from "@/lib/reading/periods";
import type { Book, ReadingLog } from "@/types/database";

const DELETED_KEY = "__deleted__";
const RANKING_PREVIEW = 5; // 책별 순위 기본 표시 개수
const Y_AXIS_WIDTH = 40; // 막대 선택용 투명 버튼을 차트 영역에 맞추는 데도 쓴다 — YAxis 너비와 항상 같아야 한다

const PERIODS: readonly Option<Period>[] = [
  { id: "daily", label: "일" },
  { id: "weekly", label: "주" },
  { id: "monthly", label: "월" },
  { id: "yearly", label: "년" },
];

// unit: 이동 버튼 이름("이전 주"), past: 지난 기간을 볼 때 숫자 이름("이 주에 읽은 쪽수")
const PERIOD_WORDS: Record<Period, { unit: string; past: string }> = {
  daily: { unit: "날", past: "이날" },
  weekly: { unit: "주", past: "이 주" },
  monthly: { unit: "달", past: "이 달" },
  yearly: { unit: "해", past: "이 해" },
};

/** 비교 문장에 쓰는 이전 기간 이름 — 진행 중인 기간은 이전 기간의 같은 때까지와 비교한다 ("지난주 같은 요일까지") */
function prevName(period: Period, view: PeriodView): string {
  return view.prevLabel.replace("같은 기간", period === "weekly" ? "같은 요일까지" : "같은 날까지");
}

function compareText(name: string, now: number, prev: number, isCurrent: boolean): string {
  if (prev === 0 && now === 0) return isCurrent ? "아직 읽은 기록이 없어요" : "읽은 기록이 없어요";
  if (prev === 0) return `${josa(name, "은", "는")} 기록이 없었어요`;
  const diff = now - prev;
  if (diff === 0) return `${josa(name, "과", "와")} 같은 쪽수예요`;
  return `${name}보다 ${Math.abs(diff).toLocaleString()}쪽 ${diff > 0 ? "더" : "덜"} 읽었어요`;
}

interface Props {
  logs: ReadingLog[];
  books: Book[];
  today: string;
  pagesByDate: Map<string, number>;
  period: Period;
  offset: number;
  view: PeriodView;
  onPeriodChange: (period: Period) => void;
  onOffsetChange: (offset: number) => void;
  onOpenBook?: (bookId: string) => void;
  onOpenRecordDate?: (date: string) => void;
  onAddBook?: () => void;
}

export function StatsPages({
  logs, books, today, pagesByDate, period, offset, view, onPeriodChange, onOffsetChange, onOpenBook, onOpenRecordDate, onAddBook,
}: Props) {
  const [barState, setSelectedBar] = useState<number | null>(null); // 누른 막대 (null이면 기간 전체)
  const [showAllRanking, setShowAllRanking] = useState(false);
  const selectedBar = barState !== null && barState < view.groups.length ? barState : null;

  function selectBar(idx: number | null) {
    setSelectedBar(idx);
    setShowAllRanking(false);
  }
  function moveTo(next: number) {
    selectBar(null);
    onOffsetChange(next);
  }

  const booksById = new Map(books.map((b) => [b.id, b]));
  const totalPages = logs.reduce((s, l) => s + l.pages_read, 0);
  const words = PERIOD_WORDS[period];

  // 더 이전 기록이 있을 때만 뒤로, 오늘이 포함된 기간보다 앞으로는 못 간다
  const earliestDate = logs.reduce<string | null>((min, l) => (min === null || l.date < min ? l.date : min), null);
  const canGoBack = earliestDate !== null && view.focus.start > earliestDate;

  function sumRange(r: DateRange) {
    let sum = 0;
    for (const [date, pages] of pagesByDate) if (inRange(date, r)) sum += pages;
    return sum;
  }
  function countReadDays(r: DateRange) {
    let n = 0;
    for (const [date, pages] of pagesByDate) if (pages > 0 && inRange(date, r)) n++;
    return n;
  }

  // ── 그룹(막대)마다 책별 쪽수 ──
  const byGroup = view.groups.map(() => new Map<string, number>());
  for (const log of logs) {
    if (!inRange(log.date, view.chartRange)) continue;
    const gi = view.groups.findIndex((g) => inRange(log.date, g));
    if (gi < 0) continue;
    const key = log.book_id ?? DELETED_KEY;
    byGroup[gi].set(key, (byGroup[gi].get(key) ?? 0) + log.pages_read);
  }
  const bars = view.groups.map((g, gi) => {
    let pages = 0;
    for (const p of byGroup[gi].values()) pages += p;
    return { label: g.label, pages };
  });
  const hasChartData = bars.some((b) => b.pages > 0);
  const chartTotal = bars.reduce((s, b) => s + b.pages, 0);
  const picked = selectedBar !== null ? view.groups[selectedBar] : null;

  // ── 책별 독서량 — 고른 막대(없으면 차트 전체)를 많이 읽은 순으로 ──
  const rankingMap = new Map<string, number>();
  for (const m of selectedBar !== null ? [byGroup[selectedBar]] : byGroup) {
    for (const [key, pages] of m) rankingMap.set(key, (rankingMap.get(key) ?? 0) + pages);
  }
  const ranking = Array.from(rankingMap, ([key, pages]) => {
    const book = booksById.get(key) ?? null;
    return { key, pages, book, title: book?.title ?? "삭제된 책" };
  })
    .filter((r) => r.pages > 0)
    .sort((a, b) => b.pages - a.pages || a.title.localeCompare(b.title, "ko"));
  const rankingTotal = ranking.reduce((s, r) => s + r.pages, 0);
  const visibleRanking = showAllRanking ? ranking : ranking.slice(0, RANKING_PREVIEW);

  // ── 기간 합계 vs 이전 기간 (진행 중이면 같은 기간끼리) ──
  const currentPages = sumRange(view.focus);
  const prevPages = sumRange(view.prev);
  const name = prevName(period, view);
  const percent = prevPages > 0 ? Math.round(((currentPages - prevPages) / prevPages) * 100) : null;

  // ── 기간 세부 지표 ──
  const focusBooks = new Set(
    logs.filter((l) => l.pages_read > 0 && inRange(l.date, view.focus)).map((l) => l.book_id ?? DELETED_KEY)
  ).size;
  const focusCompleted = books.filter(
    (b) => b.status === "complete" && b.completed_at && inRange(toLocalDateStr(new Date(b.completed_at)), view.focus)
  ).length;
  const details =
    period === "daily"
      ? [
          { label: "읽은 책", value: focusBooks, unit: "권" },
          { label: "완독", value: focusCompleted, unit: "권" },
          { label: "7일 평균", value: Math.round(chartTotal / 7), unit: "쪽" },
          { label: "7일 중", value: countReadDays(view.chartRange), unit: "일 읽음" },
        ]
      : [
          { label: "읽은 날", value: `${countReadDays(view.focus)}/${view.elapsedDays}`, unit: "일" },
          { label: "하루 평균", value: Math.round(currentPages / view.elapsedDays), unit: "쪽" },
          { label: "읽은 책", value: focusBooks, unit: "권" },
          { label: "완독", value: focusCompleted, unit: "권" },
        ];

  return (
    <div>
      <Segment
        options={PERIODS}
        value={period}
        onChange={(p) => {
          selectBar(null);
          onPeriodChange(p);
        }}
        label="기간"
      />

      {/* 이전/다음 날·주·달·해 */}
      <div className="py-1.5">
        <StepNav
          prevLabel={`이전 ${words.unit}`}
          nextLabel={`다음 ${words.unit}`}
          onPrev={() => moveTo(offset + 1)}
          onNext={() => moveTo(offset - 1)}
          prevDisabled={!canGoBack}
          nextDisabled={offset === 0}
        >
          <p className="font-semibold">{view.title}</p>
          {view.relative && <p className="text-[13px] text-muted">{view.relative}</p>}
        </StepNav>
        {offset > 0 && (
          <button type="button" onClick={() => moveTo(0)} className="bq-link mx-auto flex justify-center text-accent">
            {RESET_LABEL[period]} 돌아가기
          </button>
        )}
      </div>

      {/* 읽은 쪽수와 비교 */}
      <div className="flex items-end justify-between gap-3 border-t-2 border-ink pt-5">
        <div className="min-w-0">
          <p className="text-[14px] text-muted">{view.relative ?? words.past} 읽은 쪽수</p>
          <p className="bq-big">
            {currentPages.toLocaleString()}
            <i>쪽</i>
          </p>
        </div>
        <p className="flex-none pb-2 text-right text-[13px] text-muted">
          지금까지 기록한 쪽수
          <span className="block text-[17px] font-semibold text-ink">{totalPages.toLocaleString()}쪽</span>
        </p>
      </div>
      <p className="mt-1.5 text-[14px]">{compareText(name, currentPages, prevPages, view.isCurrent)}</p>
      {prevPages > 0 && (
        <p className="mt-0.5 text-[13px] text-muted">
          {name} {prevPages.toLocaleString()}쪽
          {percent !== null && percent !== 0 && ` · ${Math.abs(percent)}% ${percent > 0 ? "증가" : "감소"}`}
        </p>
      )}

      {/* 막대그래프 — 고른 막대만 강조색 */}
      <div className="relative mt-5 h-[170px]">
        {hasChartData ? (
          <>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} margin={{ top: 22, right: 0, left: 0, bottom: 0 }} barCategoryGap="25%" accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis
                  dataKey="label"
                  interval={0}
                  axisLine={{ stroke: "var(--line)" }}
                  tickLine={false}
                  // 열두 달은 칸이 좁아서 숫자만 적는다
                  tickFormatter={(v: string) => (period === "yearly" ? v.replace("월", "") : v)}
                  tick={{ fontSize: 13, fill: "var(--chart-axis)" }}
                />
                <YAxis
                  width={Y_AXIS_WIDTH}
                  allowDecimals={false}
                  tickCount={4}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 13, fill: "var(--chart-axis)" }}
                />
                <Bar dataKey="pages" radius={[2, 2, 0, 0]} maxBarSize={32} isAnimationActive={false}>
                  {bars.map((b, i) => (
                    <Cell key={b.label} fill={selectedBar === i ? "var(--accent)" : "var(--chart-bar)"} />
                  ))}
                  {/* 막대가 많으면(열두 달) 숫자가 겹치므로 적지 않는다 — 누르면 아래 목록에 합계가 나온다 */}
                  {bars.length <= 7 && (
                    <LabelList
                      dataKey="pages"
                      position="top"
                      formatter={(v) => (Number(v) > 0 ? Number(v).toLocaleString() : "")}
                      fontSize={13}
                      fill="var(--chart-axis)"
                    />
                  )}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {/* 막대 선택 — 열마다 투명 버튼을 겹쳐 둔다. 열 전체(축 레이블 포함)가 터치 영역이라
                작은 막대도 쉽게 누를 수 있고, Recharts 내부 hover 상태에 의존하지 않아 첫 탭부터 동작한다. */}
            <div className="absolute inset-y-0 right-0 flex" style={{ left: Y_AXIS_WIDTH }}>
              {bars.map((b, i) => (
                <button
                  key={b.label}
                  type="button"
                  disabled={view.groups[i].start > today} // 아직 오지 않은 날
                  onClick={() => selectBar(selectedBar === i ? null : i)}
                  aria-pressed={selectedBar === i}
                  aria-label={`${view.groups[i].fullLabel} ${b.pages}쪽`}
                  className={`flex-1 rounded-sm enabled:hover:bg-[var(--chart-cursor)] ${selectedBar === i ? "bg-[var(--chart-cursor)]" : ""}`}
                />
              ))}
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center border-y border-hair">
            <p className="text-muted">{view.chartLabel} 기록이 없어요</p>
          </div>
        )}
      </div>

      <StatRow className="mt-5" items={details} />

      {/* 책별 독서량 */}
      {hasChartData ? (
        <section className="mt-6 border-t-2 border-ink">
          <SectionHead title="책별 독서량">
            {picked && (
              <button
                type="button"
                onClick={() => selectBar(null)}
                className="bq-link flex-none"
              >
                {view.chartLabel} 전체 보기
              </button>
            )}
          </SectionHead>
          <div className="flex min-h-6 items-center justify-between gap-2.5 text-[14px]">
            <p className="min-w-0 font-semibold">
              {picked ? picked.fullLabel : view.chartLabel}
              {rankingTotal > 0 && <span className="text-accent"> {rankingTotal.toLocaleString()}쪽</span>}
            </p>
            {!picked && <p className="flex-none text-[13px] text-muted">막대를 누르면 나눠 볼 수 있어요</p>}
          </div>

          {ranking.length === 0 ? (
            <p className="py-6 text-center text-muted">이 기간엔 기록이 없어요</p>
          ) : (
            <ol>
              {visibleRanking.map((r) => (
                <li key={r.key} className="border-b border-hair last:border-b-0">
                  <RankRow
                    title={r.title}
                    cover={r.book?.cover_url}
                    pages={r.pages}
                    percent={(r.pages / ranking[0].pages) * 100}
                    onClick={r.book && onOpenBook ? () => onOpenBook(r.key) : undefined}
                  />
                </li>
              ))}
            </ol>
          )}
          {ranking.length > RANKING_PREVIEW && (
            <button type="button" onClick={() => setShowAllRanking((v) => !v)} className="bq-outline mt-2 w-full">
              {showAllRanking ? "접기" : `${ranking.length - RANKING_PREVIEW}권 더 보기`}
            </button>
          )}
          {picked && picked.start === picked.end && onOpenRecordDate && (
            <button type="button" onClick={() => onOpenRecordDate(picked.start)} className="bq-outline mt-2 w-full">
              이날의 일기와 기록 보기
            </button>
          )}
        </section>
      ) : (
        books.length === 0 && (
          <Empty action={onAddBook ? "서재 열기" : undefined} onAction={onAddBook}>
            책을 추가하고 읽은 곳을 기록하면 여기에 모여요.
          </Empty>
        )
      )}
    </div>
  );
}

function RankRow({ title, cover, pages, percent, onClick }: {
  title: string; cover?: string | null; pages: number; percent: number; onClick?: () => void;
}) {
  const body = (
    <>
      <Cover url={cover} width={34} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-semibold">{title}</span>
        <Track percent={percent} color="var(--chart-bar)" className="mt-2" />
      </span>
      <span className="flex-none pl-1 font-semibold">{pages.toLocaleString()}쪽</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="bq-item">
      {body}
    </button>
  ) : (
    <div className="bq-item">{body}</div>
  );
}
