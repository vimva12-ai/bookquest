// 이 파일이 하는 일: 책 한 권의 진행 계산 — 진행률, 목표일까지 하루 몇 쪽, 기록하면 받을 보상 (DOM·DB 없음)
// 쪽수 입력 창의 미리보기와 실제 저장(AppShell.recordReading)이 같은 함수(readingReward)를 쓴다.
// 예전에는 따로 계산해서, 미리보기에는 빠른 완독 보너스가 없었고 전체 쪽수를 넘겨 적으면 실제보다 많이 보였다.
import {
  EXP_BONUS_COMPLETE,
  EXP_PER_PAGE,
  GOLD_BONUS_COMPLETE,
  GOLD_BONUS_FAST_COMPLETE,
  GOLD_PER_PAGE,
} from "@/lib/game/exp";
import { daysBetween, parseLocalDate } from "@/lib/date";
import type { Book, ReadingLog } from "@/types/database";

export function bookPercent(book: Pick<Book, "read_pages" | "total_pages">): number {
  if (book.total_pages <= 0) return 0;
  const percent = Math.round((book.read_pages / book.total_pages) * 100);
  // 아직 다 안 읽었는데 반올림으로 100%가 되지 않게
  return book.read_pages < book.total_pages ? Math.min(99, percent) : 100;
}

/** "1월 4일" (올해가 아니면 "2027년 1월 4일") */
export function shortDate(date: string, today: string): string {
  const d = parseLocalDate(date);
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return date.slice(0, 4) === today.slice(0, 4) || Math.abs(daysBetween(today, date)) < 180 ? base : `${d.getFullYear()}년 ${base}`;
}

export interface TargetPlan {
  daysLeft: number; // 0 = 오늘까지, 음수 = 지났음
  perDay: number | null; // 하루에 읽을 쪽수 (목표일이 지났으면 null)
}

/** 목표일까지 하루 몇 쪽인지. 목표일 당일도 읽는 날로 센다. today: 오늘(로컬 YYYY-MM-DD) */
export function targetPlan(targetDate: string | null | undefined, remainingPages: number, today: string): TargetPlan | null {
  if (!targetDate || remainingPages <= 0) return null;
  const daysLeft = daysBetween(today, targetDate);
  return { daysLeft, perDay: daysLeft >= 0 ? Math.ceil(remainingPages / (daysLeft + 1)) : null };
}

/** 목표일 안내 한 줄. 지난 날짜는 나무라지 않고 다시 정하도록 안내한다 */
export function targetText(targetDate: string, remainingPages: number, today: string): string {
  const plan = targetPlan(targetDate, remainingPages, today);
  const day = shortDate(targetDate, today);
  if (!plan) return day;
  if (plan.perDay === null) return `${day}이 지났어요 · 새 목표일을 정해 보세요`;
  return plan.daysLeft === 0 ? `오늘까지 · ${plan.perDay}쪽 남았어요` : `${day} · ${plan.daysLeft}일 남음 · 하루 ${plan.perDay}쪽씩`;
}

/**
 * 목표일이 있는 책의 "오늘 몇 쪽" — 오늘 읽기 시작하기 전의 남은 쪽수로 계산한다.
 * (남은 쪽수로 그때그때 계산하면 읽을수록 오늘 목표가 같이 줄어든다.) 목표일이 없거나 지났으면 null
 */
export function todayGoal(book: Book, todayPages: number, today: string): number | null {
  if (book.status !== "reading") return null;
  return targetPlan(book.target_date, book.total_pages - book.read_pages + todayPages, today)?.perDay ?? null;
}

export interface ReadingReward {
  pages: number;
  completes: boolean;
  exp: number;
  gold: number;
  fastDays: number | null; // 평균보다 빨리 완독했으면 며칠 빨랐는지 (아니면 null)
}

/** 쪽수를 기록한 결과 (AppShell.recordReading) — 쪽수 입력 창과 결과 화면이 쓴다 */
export interface RecordedReading {
  book: Book; // 기록하기 전의 책
  from: number;
  to: number;
  reward: ReadingReward;
  rewardSaved: boolean; // 경험치·골드까지 저장됐는지
  stat: { before: number; after: number } | null; // 이 책 장르의 능력치 (기록을 전부 받아 계산했을 때만)
  level: { before: number; after: number };
  newTitleIds: string[];
}
export type RecordResult = { ok: false; message: string } | ({ ok: true } & RecordedReading);

const DAY_MS = 24 * 60 * 60 * 1000;

/** book을 toPage까지 읽었다고 기록하면 받는 보상. books: 내 책 전부 (평균 완독 기간 계산용) */
export function readingReward(book: Book, toPage: number, books: Book[], now: number = Date.now()): ReadingReward {
  const to = Math.min(toPage, book.total_pages);
  const pages = Math.max(0, to - book.read_pages);
  const completes = pages > 0 && to >= book.total_pages;

  let fastDays: number | null = null;
  if (completes) {
    const others = books.filter((b) => b.status === "complete" && b.completed_at && b.id !== book.id);
    if (others.length > 0) {
      const daysOf = (b: Book, end: number) => (end - new Date(b.created_at).getTime()) / DAY_MS;
      const average = others.reduce((sum, b) => sum + daysOf(b, new Date(b.completed_at!).getTime()), 0) / others.length;
      const current = daysOf(book, now);
      if (current < average) fastDays = Math.round(average - current);
    }
  }

  return {
    pages,
    completes,
    exp: pages * EXP_PER_PAGE + (completes ? EXP_BONUS_COMPLETE : 0),
    gold: pages * GOLD_PER_PAGE + (completes ? GOLD_BONUS_COMPLETE : 0) + (fastDays !== null ? GOLD_BONUS_FAST_COMPLETE : 0),
    fastDays,
  };
}

/** 책마다 마지막으로 읽은 기록 (읽은 날짜, 같은 날이면 나중에 쓴 것) */
export function lastLogByBook(logs: ReadingLog[]): Map<string, ReadingLog> {
  const map = new Map<string, ReadingLog>();
  for (const log of logs) {
    if (!log.book_id) continue;
    const prev = map.get(log.book_id);
    if (!prev || log.date > prev.date || (log.date === prev.date && log.created_at > prev.created_at)) map.set(log.book_id, log);
  }
  return map;
}

/** 최근에 읽은 책이 앞. 읽은 적이 없으면 목표일이 가까운 책 → 최근에 넣은 책 순으로 뒤에 온다 */
export function byRecent(lastLogs: Map<string, ReadingLog>) {
  return (a: Book, b: Book): number => {
    const x = lastLogs.get(a.id)?.created_at ?? "";
    const y = lastLogs.get(b.id)?.created_at ?? "";
    if (x !== y) return x > y ? -1 : 1;
    const s = a.target_date ?? "9999";
    const t = b.target_date ?? "9999";
    if (s !== t) return s < t ? -1 : 1;
    return a.created_at > b.created_at ? -1 : a.created_at < b.created_at ? 1 : 0;
  };
}
