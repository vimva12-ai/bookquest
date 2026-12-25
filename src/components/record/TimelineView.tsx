// 이 파일이 하는 일: 통합 타임라인 — 날짜별로 일기·독서 기록·메모·완독·칭호를 세로선 한 줄기로 모아 보여 준다
// - 필터: 전체 / 독서 / 일기 / 메모. 기록 있는 날만 PAGE_DAYS일씩 "더 보기"로
// - 기분 달력은 접혀 있다 — 최근 기록을 보러 온 사람에게 목록이 먼저 보이게
"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Empty, Segment } from "@/components/ui/kit";
import { dayHeading } from "@/components/record/DateNav";
import { DayEvents } from "@/components/record/DayEvents";
import { MoodCalendar } from "@/components/record/MoodCalendar";
import { MoodFace } from "@/components/record/MoodFace";
import { moodInfo } from "@/lib/journal";
import { timelineDates, type TimelineDay, type TimelineFilter } from "@/lib/record/timeline";

const PAGE_DAYS = 14;

const FILTERS: { id: TimelineFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "reading", label: "독서" },
  { id: "journal", label: "일기" },
  { id: "memo", label: "메모" },
];

interface Props {
  days: Map<string, TimelineDay>;
  today: string;
  bookTitleById: Map<string, string>;
  onOpenDay: (date: string) => void;
  onOpenNote: (id: string) => void;
  onOpenBook: (bookId: string) => void;
}

export function TimelineView({ days, today, bookTitleById, onOpenDay, onOpenNote, onOpenBook }: Props) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [shown, setShown] = useState(PAGE_DAYS);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const dates = useMemo(() => timelineDates(days, filter, today), [days, filter, today]);

  return (
    <div>
      <Segment
        options={FILTERS}
        value={filter}
        onChange={(id) => {
          setFilter(id);
          setShown(PAGE_DAYS);
        }}
        label="기록 종류"
        className="mt-4"
      />

      <button
        type="button"
        onClick={() => setCalendarOpen((v) => !v)}
        aria-expanded={calendarOpen}
        className="mt-1 flex min-h-12 w-full items-center gap-2 text-[14px] font-semibold text-muted"
      >
        <Icon name="calendar" size={18} />
        <span className="flex-1 text-left">기분 달력</span>
        <Icon name="down" size={16} className={calendarOpen ? "rotate-180" : ""} />
      </button>
      {calendarOpen && (
        <div className="bq-appear pb-5">
          <MoodCalendar days={days} today={today} onPick={onOpenDay} />
        </div>
      )}

      {dates.length === 0 ? (
        <div className="border-t-2 border-ink">
          {filter === "all" ? (
            <Empty action="오늘 일기 쓰기" onAction={() => onOpenDay(today)}>
              아직 기록이 없어요. 오늘 하루부터 남겨 볼까요?
            </Empty>
          ) : (
            <Empty>이 종류의 기록은 아직 없어요.</Empty>
          )}
        </div>
      ) : (
        dates.slice(0, shown).map((date, i) => (
          <DaySection
            key={date}
            first={i === 0}
            day={days.get(date)!}
            filter={filter}
            today={today}
            bookTitleById={bookTitleById}
            onOpenDay={onOpenDay}
            onOpenNote={onOpenNote}
            onOpenBook={onOpenBook}
          />
        ))
      )}

      {dates.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE_DAYS)} className="bq-outline mt-2 w-full">
          지난 기록 더 보기 ({dates.length - shown}일)
        </button>
      )}
    </div>
  );
}

function DaySection({
  day,
  first,
  filter,
  today,
  bookTitleById,
  onOpenDay,
  onOpenNote,
  onOpenBook,
}: Omit<Props, "days"> & { day: TimelineDay; first: boolean; filter: TimelineFilter }) {
  const mood = moodInfo(day.journal?.mood);
  return (
    <section className={first ? "border-t-2 border-ink" : "border-t border-line"}>
      <button
        type="button"
        onClick={() => onOpenDay(day.date)}
        className="flex min-h-[58px] w-full items-center justify-between gap-2.5 text-left"
      >
        <h2 className="min-w-0 text-[17px] leading-[1.35]">{dayHeading(day.date, today)}</h2>
        <span className="flex flex-none items-center gap-1.5 text-[14px] font-semibold text-muted">
          {mood && (
            <span role="img" aria-label={`기분 ${mood.label}`} className="text-accent">
              <MoodFace mood={mood.value} size={24} />
            </span>
          )}
          {day.pages > 0 && <span>{day.pages.toLocaleString()}쪽</span>}
          <Icon name="right" size={16} />
        </span>
      </button>
      <DayEvents
        day={day}
        filter={filter}
        bookTitleById={bookTitleById}
        onOpenDay={onOpenDay}
        onOpenNote={onOpenNote}
        onOpenBook={onOpenBook}
      />
    </section>
  );
}
