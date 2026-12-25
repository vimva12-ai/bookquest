// 이 파일이 하는 일: 통계의 [습관] — 연속 독서(지금/최장), 독서 잔디(최근 15주), 독서 유형·요일 패턴·독서법(ReadingInsights)
"use client";

import { SectionHead } from "@/components/ui/kit";
import { HabitSection } from "@/components/tabs/ReadingInsights";
import { addDaysStr } from "@/lib/journal";
import { parseLocalDate } from "@/lib/date";
import type { ReadingInsights } from "@/lib/reading/insights";
import type { ReadingStreak } from "@/lib/reading/streak";

interface Props {
  streak: ReadingStreak;
  pagesByDate: Map<string, number>;
  today: string;
  insights: ReadingInsights;
}

export function StatsHabit({ streak, pagesByDate, today, insights }: Props) {
  const readToday = (pagesByDate.get(today) ?? 0) > 0;
  return (
    <div>
      <section>
        <p className="text-[14px] text-muted">연속 독서</p>
        <div className="flex items-end justify-between gap-3">
          <p className="bq-big">
            {streak.current}
            <i>{streak.current > 0 ? "일째" : "일"}</i>
          </p>
          <p className="flex-none pb-2 text-right text-[13px] text-muted">
            가장 길게
            <span className="block text-[17px] font-semibold text-ink">{streak.longest}일</span>
          </p>
        </div>
        <p className="mt-1.5">
          {readToday
            ? "오늘도 읽었어요"
            : streak.current > 0
              ? `오늘 읽으면 ${streak.current + 1}일째로 이어져요`
              : "오늘 읽으면 새로 시작돼요"}
        </p>
      </section>

      <StreakCalendar pagesByDate={pagesByDate} today={today} />
      <HabitSection insights={insights} />
    </div>
  );
}

// ─── 독서 잔디 (GitHub 잔디 모양, 화면 너비에 맞춰 늘어남) ─
const STREAK_WEEKS = 15;

const LEVELS = [
  { color: "var(--streak-1)", label: "1–50쪽" },
  { color: "var(--streak-2)", label: "51–100쪽" },
  { color: "var(--streak-3)", label: "101쪽 이상" },
];

function streakColor(pages: number): string {
  if (pages <= 0) return "var(--streak-empty)";
  return LEVELS[pages <= 50 ? 0 : pages <= 100 ? 1 : 2].color;
}

function StreakCalendar({ pagesByDate, today }: { pagesByDate: Map<string, number>; today: string }) {
  // 오늘이 속한 주의 일요일에서 14주 전 일요일부터 시작 → 15열(주) × 7행(요일)
  const start = addDaysStr(today, -parseLocalDate(today).getDay() - (STREAK_WEEKS - 1) * 7);
  const cells = Array.from({ length: STREAK_WEEKS * 7 }, (_, i) => {
    const date = addDaysStr(start, i);
    return date > today ? null : { date, pages: pagesByDate.get(date) ?? 0 };
  });
  const activeDays = cells.filter((c) => c && c.pages > 0).length;
  const DAY_LABELS = ["", "월", "", "수", "", "금", ""]; // 덜 복잡하게 월·수·금만

  return (
    <section className="mt-6 border-t border-line pb-5">
      <SectionHead title="독서 잔디">
        <p className="flex-none text-[14px] text-muted">
          최근 {STREAK_WEEKS}주 중 <span className="font-semibold text-ink">{activeDays}일</span>
        </p>
      </SectionHead>
      <div
        role="img"
        aria-label={`최근 ${STREAK_WEEKS}주 동안 ${activeDays}일 읽었어요`}
        className="grid gap-[3px]"
        style={{
          gridTemplateColumns: `auto repeat(${STREAK_WEEKS}, minmax(0, 1fr))`,
          gridTemplateRows: "repeat(7, auto)",
          gridAutoFlow: "column",
        }}
      >
        {DAY_LABELS.map((d, i) => (
          <div key={`label-${i}`} className="flex items-center pr-1.5 text-[13px] leading-none text-muted">
            {d}
          </div>
        ))}
        {cells.map((day, i) =>
          day === null ? (
            <div key={`future-${i}`} className="aspect-square" />
          ) : (
            <div
              key={day.date}
              title={day.pages > 0 ? `${day.date} · ${day.pages}쪽` : day.date}
              className="aspect-square rounded-sm"
              style={{ backgroundColor: streakColor(day.pages) }}
            />
          )
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[13px] text-muted">
        {LEVELS.map((l) => (
          <span key={l.label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: l.color }} />
            {l.label}
          </span>
        ))}
      </div>
    </section>
  );
}
