// 이 파일이 하는 일: 독서 기록의 날짜(reading_logs.date)로 "연속 독서 일수"를 센다
//
// 왜 필요한가: 예전에는 users.streak에 "오늘 처음 기록하면 +1"만 했고 하루를 건너뛰어도 되돌리지 않았다.
// 그래서 그 숫자는 연속 일수가 아니라 "기록한 날 수의 누적"이었다 (운영에서 "연속 159일"인데 최근 7일 중 3일만 읽음).
// 지금은 화면에 보이는 연속 일수를 저장된 값이 아니라 기록 날짜로 직접 센다 — 하루를 건너뛰면 저절로 끊긴다.
//
// 날짜는 전부 "YYYY-MM-DD" 글자로만 계산한다(daysBetween). 기기 시간대가 달라도 결과가 같다.
import { daysBetween } from "@/lib/date";
import type { ReadingLog } from "@/types/database";

export interface ReadingStreak {
  /** 지금 이어지고 있는 연속 일수. 오늘 아직 안 읽었어도 어제까지 이어졌으면 그대로다(오늘 읽으면 +1). 어제도 안 읽었으면 0 */
  current: number;
  /** 지금까지 가장 길게 이어 읽은 날 수 — 업적·칭호처럼 "한 번 이루면 남는 것"은 이 값으로 판단한다 */
  longest: number;
}

/**
 * 읽은 날 목록 (같은 날은 한 번만, 오래된 날부터).
 * "읽은 날" = 그날 기록한 쪽수의 합이 1 이상인 날 — 통계 탭의 잔디·독서 습관 분석(analyzeReading)과 같은 기준이다
 */
export function readDatesOf(logs: Pick<ReadingLog, "date" | "pages_read">[]): string[] {
  const pagesByDate = new Map<string, number>();
  for (const log of logs) pagesByDate.set(log.date, (pagesByDate.get(log.date) ?? 0) + log.pages_read);
  return [...pagesByDate].filter(([, pages]) => pages > 0).map(([date]) => date).sort();
}

/**
 * 마지막으로 읽은 날과, 그날까지 하루도 빠지지 않고 이어진 날 수 (기록이 없으면 null / 0).
 * users.last_read_date · users.streak에 저장하는 값이다 — "오늘"이 들어가지 않아 언제 계산해도 같다.
 * readDates: readDatesOf가 돌려준 목록 (오래된 날부터)
 */
export function latestRun(readDates: string[]): { lastReadDate: string | null; days: number } {
  if (readDates.length === 0) return { lastReadDate: null, days: 0 };
  let days = 1;
  for (let i = readDates.length - 1; i > 0 && daysBetween(readDates[i - 1], readDates[i]) === 1; i--) days++;
  return { lastReadDate: readDates[readDates.length - 1], days };
}

/**
 * 지금 이어지고 있는 연속 일수.
 * - 마지막으로 읽은 날이 오늘이나 어제면, 그날부터 거꾸로 하루도 빠지지 않고 이어진 날 수
 * - 마지막으로 읽은 날이 그저께 이전이면 0 (끊김)
 * - 마지막으로 읽은 날이 오늘보다 뒤일 수도 있다(기록한 뒤 시간이 더 느린 나라로 옮긴 경우) — 끊긴 것이 아니므로 똑같이 센다
 * readDates: readDatesOf가 돌려준 목록 (오래된 날부터)
 */
export function currentStreak(readDates: string[], today: string): number {
  const { lastReadDate, days } = latestRun(readDates);
  if (lastReadDate === null || daysBetween(lastReadDate, today) > 1) return 0;
  return days;
}

/** 지금까지 가장 길게 이어 읽은 날 수. readDates: readDatesOf가 돌려준 목록 (오래된 날부터) */
export function longestStreak(readDates: string[]): number {
  let best = 0;
  let run = 0;
  for (let i = 0; i < readDates.length; i++) {
    run = i > 0 && daysBetween(readDates[i - 1], readDates[i]) === 1 ? run + 1 : 1;
    if (run > best) best = run;
  }
  return best;
}

/** 독서 기록 → 연속 독서 일수(지금 / 최장). today: 오늘(로컬 YYYY-MM-DD) */
export function readingStreak(logs: Pick<ReadingLog, "date" | "pages_read">[], today: string): ReadingStreak {
  const readDates = readDatesOf(logs);
  return { current: currentStreak(readDates, today), longest: longestStreak(readDates) };
}
