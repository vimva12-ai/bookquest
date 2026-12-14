// 이 파일이 하는 일: 통계 탭의 기간(일간/주간/월간/연간) 계산
// offset으로 이전 날·주·달·해로 이동하고, 비교할 이전 기간의 날짜 범위를 만든다.
// 날짜는 모두 로컬 기준 "YYYY-MM-DD" 문자열이라 문자열 비교로 범위를 판단할 수 있다.
import { toLocalDateStr } from "@/lib/date";

export type Period = "daily" | "weekly" | "monthly" | "yearly";

/** 양 끝을 포함하는 날짜 범위 */
export interface DateRange { start: string; end: string }

/** 차트 막대 하나 */
export interface DateGroup extends DateRange { label: string; fullLabel: string }

export interface PeriodView {
  /** 네비게이터에 보이는 기간 이름 — "12월 7일 (월)", "12월 7일 – 13일", "2026년 12월", "2026년" */
  title: string;
  /** 지금 기준 상대 이름 — "오늘", "지난 주", "3주 전" … 해당 없으면 null */
  relative: string | null;
  /** 차트 막대들 */
  groups: DateGroup[];
  /** 차트 전체 범위와 이름 (일간은 기준일까지 7일) */
  chartRange: DateRange;
  chartLabel: string;
  /** 헤드라인 숫자의 범위 (일간은 기준일 하루, 나머지는 기간 전체) */
  focus: DateRange;
  /** 비교 대상 — 진행 중인 기간이면 이전 기간의 "같은 기간"만 */
  prev: DateRange;
  prevLabel: string;
  /** 진행 중인 기간일 때 이전 기간 전체 (참고용) */
  prevFull: DateRange | null;
  prevFullLabel: string | null;
  /** 오늘이 포함된 기간인지 */
  isCurrent: boolean;
  /** focus 범위에서 오늘까지 지난 일수 (하루 평균 계산용) */
  elapsedDays: number;
}

const DOW_SUN_FIRST = ["일", "월", "화", "수", "목", "금", "토"];
export const DOW_MON_FIRST = ["월", "화", "수", "목", "금", "토", "일"];

function startOfDay(d: Date): Date {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r;
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

function parseLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function inRange(date: string, r: DateRange): boolean {
  return date >= r.start && date <= r.end;
}

/** 두 날짜 사이 일수 (양 끝 포함) */
export function daysInclusive(start: string, end: string): number {
  return Math.round((parseLocal(end).getTime() - parseLocal(start).getTime()) / 86_400_000) + 1;
}

/** 월요일=0 … 일요일=6 */
export function mondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

function monthDay(d: Date): string {
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** "12월 7일 – 13일" / "11월 30일 – 12월 6일" / 다른 해면 연도 포함 */
function rangeTitle(a: Date, b: Date, today: Date): string {
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getFullYear()}년 ${monthDay(a)} – ${b.getFullYear()}년 ${monthDay(b)}`;
  }
  const yearPrefix = a.getFullYear() !== today.getFullYear() ? `${a.getFullYear()}년 ` : "";
  const tail = a.getMonth() === b.getMonth() ? `${b.getDate()}일` : monthDay(b);
  return `${yearPrefix}${monthDay(a)} – ${tail}`;
}

export function getPeriodView(period: Period, offset: number, now: Date = new Date()): PeriodView {
  const today = startOfDay(now);
  const s = toLocalDateStr;

  if (period === "daily") {
    const anchor = addDays(today, -offset);
    const groups: DateGroup[] = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(anchor, i - 6);
      const back = offset + (6 - i); // 오늘로부터 며칠 전인지
      const label = back === 0 ? "오늘" : back === 1 ? "어제" : `${d.getMonth() + 1}/${d.getDate()}`;
      return { label, fullLabel: `${monthDay(d)} (${DOW_SUN_FIRST[d.getDay()]})`, start: s(d), end: s(d) };
    });
    const yearPrefix = anchor.getFullYear() !== today.getFullYear() ? `${anchor.getFullYear()}년 ` : "";
    const prevDay = addDays(anchor, -1);
    return {
      title: `${yearPrefix}${monthDay(anchor)} (${DOW_SUN_FIRST[anchor.getDay()]})`,
      relative: offset === 0 ? "오늘" : offset === 1 ? "어제" : null,
      groups,
      chartRange: { start: groups[0].start, end: groups[6].end },
      chartLabel: offset === 0 ? "최근 7일" : rangeTitle(addDays(anchor, -6), anchor, today),
      focus: { start: s(anchor), end: s(anchor) },
      prev: { start: s(prevDay), end: s(prevDay) },
      prevLabel: offset === 0 ? "어제" : "전날",
      prevFull: null,
      prevFullLabel: null,
      isCurrent: offset === 0,
      elapsedDays: 1,
    };
  }

  if (period === "weekly") {
    const fromMon = mondayIndex(today);
    const monday = addDays(today, -fromMon - 7 * offset);
    const sunday = addDays(monday, 6);
    const groups: DateGroup[] = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(monday, i);
      return {
        label: DOW_MON_FIRST[i],
        fullLabel: `${DOW_MON_FIRST[i]}요일 (${d.getMonth() + 1}/${d.getDate()})`,
        start: s(d),
        end: s(d),
      };
    });
    const prevMonday = addDays(monday, -7);
    const prevSunday = addDays(monday, -1);
    const isCurrent = offset === 0;
    const relative = offset === 0 ? "이번 주" : offset === 1 ? "지난 주" : `${offset}주 전`;
    const focus = { start: s(monday), end: s(sunday) };
    return {
      title: rangeTitle(monday, sunday, today),
      relative,
      groups,
      chartRange: focus,
      chartLabel: relative,
      focus,
      prev: isCurrent
        ? { start: s(prevMonday), end: s(addDays(prevMonday, fromMon)) }
        : { start: s(prevMonday), end: s(prevSunday) },
      prevLabel: isCurrent ? "지난 주 같은 기간" : "전 주",
      prevFull: isCurrent ? { start: s(prevMonday), end: s(prevSunday) } : null,
      prevFullLabel: isCurrent ? "지난 주 전체" : null,
      isCurrent,
      elapsedDays: isCurrent ? fromMon + 1 : 7,
    };
  }

  if (period === "monthly") {
    const first = new Date(today.getFullYear(), today.getMonth() - offset, 1);
    const y = first.getFullYear();
    const m0 = first.getMonth();
    const len = new Date(y, m0 + 1, 0).getDate();
    const groups: DateGroup[] = Array.from({ length: Math.ceil(len / 7) }, (_, w) => {
      const startDay = w * 7 + 1;
      const endDay = Math.min((w + 1) * 7, len);
      return {
        label: `${w + 1}주`,
        fullLabel: `${w + 1}주차 (${startDay}–${endDay}일)`,
        start: s(new Date(y, m0, startDay)),
        end: s(new Date(y, m0, endDay)),
      };
    });
    const prevFirst = new Date(y, m0 - 1, 1);
    const prevLen = new Date(prevFirst.getFullYear(), prevFirst.getMonth() + 1, 0).getDate();
    const prevWhole = { start: s(prevFirst), end: s(new Date(prevFirst.getFullYear(), prevFirst.getMonth(), prevLen)) };
    const isCurrent = offset === 0;
    const focus = { start: s(first), end: s(new Date(y, m0, len)) };
    const title = `${y}년 ${m0 + 1}월`;
    return {
      title,
      relative: offset === 0 ? "이번 달" : offset === 1 ? "지난 달" : null,
      groups,
      chartRange: focus,
      chartLabel: offset === 0 ? "이번 달" : title,
      focus,
      prev: isCurrent
        ? { start: prevWhole.start, end: s(new Date(prevFirst.getFullYear(), prevFirst.getMonth(), Math.min(today.getDate(), prevLen))) }
        : prevWhole,
      prevLabel: isCurrent ? "지난 달 같은 기간" : `${prevFirst.getMonth() + 1}월`,
      prevFull: isCurrent ? prevWhole : null,
      prevFullLabel: isCurrent ? "지난 달 전체" : null,
      isCurrent,
      elapsedDays: isCurrent ? today.getDate() : len,
    };
  }

  // yearly
  const year = today.getFullYear() - offset;
  const groups: DateGroup[] = Array.from({ length: 12 }, (_, m) => ({
    label: `${m + 1}월`,
    fullLabel: `${year}년 ${m + 1}월`,
    start: s(new Date(year, m, 1)),
    end: s(new Date(year, m + 1, 0)),
  }));
  const isCurrent = offset === 0;
  const focus = { start: `${year}-01-01`, end: `${year}-12-31` };
  const prevWhole = { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` };
  // 작년 같은 날짜까지 (2/29는 문자열 비교라 2/28까지로 자연스럽게 처리됨)
  const sameDayLastYear = `${year - 1}${s(today).slice(4)}`;
  return {
    title: `${year}년`,
    relative: offset === 0 ? "올해" : offset === 1 ? "작년" : null,
    groups,
    chartRange: focus,
    chartLabel: offset === 0 ? "올해" : `${year}년`,
    focus,
    prev: isCurrent ? { start: prevWhole.start, end: sameDayLastYear } : prevWhole,
    prevLabel: isCurrent ? "작년 같은 기간" : `${year - 1}년`,
    prevFull: isCurrent ? prevWhole : null,
    prevFullLabel: isCurrent ? "작년 전체" : null,
    isCurrent,
    elapsedDays: isCurrent ? daysInclusive(focus.start, s(today)) : daysInclusive(focus.start, focus.end),
  };
}

/** 오프셋 0으로 돌아가는 버튼 이름 */
export const RESET_LABEL: Record<Period, string> = {
  daily: "오늘로",
  weekly: "이번 주로",
  monthly: "이번 달로",
  yearly: "올해로",
};
