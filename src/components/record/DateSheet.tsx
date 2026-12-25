// 이 파일이 하는 일: 날짜 고르기 창 — 달력에서 누르거나, 멀리 있는 날은 직접 입력해서 그날 일기로 간다
"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/kit";
import { MoodCalendar } from "@/components/record/MoodCalendar";
import type { TimelineDay } from "@/lib/record/timeline";

interface Props {
  days: Map<string, TimelineDay>;
  today: string;
  date: string;
  onPick: (date: string) => void;
  onClose: () => void;
}

export function DateSheet({ days, today, date, onPick, onClose }: Props) {
  const [typed, setTyped] = useState(date);
  return (
    <Sheet title="날짜 고르기" onClose={onClose}>
      <MoodCalendar days={days} today={today} selected={date} onPick={onPick} />
      <form
        className="mt-4 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed) onPick(typed > today ? today : typed);
        }}
      >
        <label htmlFor="record-date" className="text-[14px] font-semibold">
          날짜로 바로 가기
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="record-date"
            type="date"
            value={typed}
            max={today}
            onChange={(e) => setTyped(e.target.value)}
            className="bq-input min-w-0 flex-1"
          />
          <button type="submit" disabled={!typed} className="bq-outline flex-none">
            이동
          </button>
        </div>
      </form>
    </Sheet>
  );
}
