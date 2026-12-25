// 이 파일이 하는 일: 기분 달력 — 그 달의 일기 기분 얼굴과 읽은 날을 한눈에. 칸을 누르면 그날 기록으로
// - 타임라인(접었다 폈다)과 날짜 고르기 창이 같이 쓴다
// - 기분이 있으면 얼굴(칸 색 = 기분 색), 기분 없이 쓴 일기는 연필, 읽기만 한 날은 빨간 점, 그 밖의 기록은 회색 점
"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { MoodFace } from "@/components/record/MoodFace";
import { StepNav } from "@/components/record/DateNav";
import { addDaysStr, moodInfo, parseLocalDate } from "@/lib/journal";
import { DOW_MON_FIRST } from "@/lib/reading/periods";
import { dayMatches, type TimelineDay } from "@/lib/record/timeline";

interface Props {
  days: Map<string, TimelineDay>;
  today: string;
  selected?: string; // 지금 보고 있는 날짜 (테두리)
  onPick: (date: string) => void;
}

export function MoodCalendar({ days, today, selected, onPick }: Props) {
  const [month, setMonth] = useState((selected ?? today).slice(0, 7)); // "YYYY-MM"
  const [y, m] = month.split("-").map(Number);

  const cells = useMemo(() => {
    const first = `${month}-01`;
    const lead = (parseLocalDate(first).getDay() + 6) % 7; // 월요일 시작
    const count = new Date(y, m, 0).getDate();
    const list: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 0; d < count; d++) list.push(addDaysStr(first, d));
    return list;
  }, [month, y, m]);

  const journalDays = cells.filter((d) => d && days.get(d)?.journal).length;
  const readDays = cells.filter((d) => d && (days.get(d)?.pages ?? 0) > 0).length;
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <div>
      <StepNav
        prevLabel="이전 달"
        nextLabel="다음 달"
        onPrev={() => shiftMonth(-1)}
        onNext={() => shiftMonth(1)}
        nextDisabled={month >= today.slice(0, 7)}
      >
        <p className="text-[17px] font-semibold">
          {y}년 {m}월
        </p>
        <p className="text-[13px] text-muted">
          일기 {journalDays}일 · 독서 {readDays}일
        </p>
      </StepNav>

      <div className="mt-2 grid grid-cols-7 text-center text-[13px] text-muted">
        {DOW_MON_FIRST.map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((date, i) => {
          if (!date) return <span key={`blank-${i}`} />;
          const day = days.get(date);
          const mood = moodInfo(day?.journal?.mood);
          const what = mood ? ` 기분 ${mood.label}` : day?.journal ? " 일기 있음" : day && day.pages > 0 ? ` ${day.pages}쪽 읽음` : "";
          return (
            <button
              key={date}
              type="button"
              disabled={date > today}
              onClick={() => onPick(date)}
              aria-label={`${m}월 ${Number(date.slice(8))}일${what}`}
              aria-current={date === selected ? "date" : undefined}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-[3px] text-[13px] leading-[1.25] disabled:opacity-35 ${
                date === selected ? "outline outline-2 -outline-offset-2 outline-accent" : ""
              } ${date === today ? "font-semibold text-accent" : day && dayMatches(day, "all") ? "text-ink" : "text-muted"}`}
              style={mood ? { background: `${mood.color}2E` } : undefined}
            >
              {mood ? (
                <MoodFace mood={mood.value} size={22} />
              ) : day?.journal ? (
                <Icon name="record" size={18} />
              ) : null}
              <span>{Number(date.slice(8))}</span>
              {!day?.journal && day && dayMatches(day, "all") && (
                <span aria-hidden="true" className={`size-1.5 rounded-full ${day.pages > 0 ? "bg-accent" : "bg-bar"}`} />
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
        읽은 날이에요. 날짜를 누르면 그날 기록이 열려요.
      </p>
    </div>
  );
}
