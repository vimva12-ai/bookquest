// 이 파일이 하는 일: 기록 화면의 이동 줄 "‹ 가운데 ›" (하루·주·기간)와 날짜 이름
"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { addDaysStr, dayLabel } from "@/lib/journal";

/** "12월 26일 토요일" (다른 해면 앞에 연도) */
export function longDayLabel(date: string, today: string): string {
  return dayLabel(date, today).replace(/\((.)\)$/, "$1요일");
}

/** "12월 26일 토요일 · 오늘" */
export function dayHeading(date: string, today: string): string {
  const near = date === today ? " · 오늘" : date === addDaysStr(today, -1) ? " · 어제" : "";
  return longDayLabel(date, today) + near;
}

interface Props {
  prevLabel: string;
  nextLabel: string;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  children: ReactNode; // 가운데
}

export function StepNav({ prevLabel, nextLabel, onPrev, onNext, prevDisabled, nextDisabled, children }: Props) {
  return (
    <div className="flex items-center justify-between gap-1">
      <button type="button" onClick={onPrev} disabled={prevDisabled} aria-label={prevLabel} className="bq-icon -ml-2.5">
        <Icon name="left" />
      </button>
      <div className="flex min-w-0 flex-1 flex-col items-center text-center">{children}</div>
      <button type="button" onClick={onNext} disabled={nextDisabled} aria-label={nextLabel} className="bq-icon -mr-2.5">
        <Icon name="right" />
      </button>
    </div>
  );
}
