// 이 파일이 하는 일: 하루 기록(일기)·타임라인·회고에서 같이 쓰는 날짜·기분·메모 종류 헬퍼 (DOM·DB 없음)
// - 일기는 reading_notes에 source='journal'로 저장한다 (record_date = 그 일기의 날짜, mood = 기분 1~5)
//   → 태그 자동 생성·[[링크]]·연결 지도를 메모와 똑같이 쓴다. 하루에 하나 (DB 유니크 인덱스)
// - 날짜는 모두 로컬 "YYYY-MM-DD" 문자열 (toLocalDateStr). UTC 문자열을 slice하지 않는다 (CLAUDE.md Critical Rules #1)
import { toLocalDateStr } from "@/lib/date";
import type { ReadingNote } from "@/types/database";

export type NoteKind = "book" | "external" | "journal";

export function noteKind(n: Pick<ReadingNote, "source" | "book_id">): NoteKind {
  if (n.source === "journal") return "journal";
  if (n.source === "external" || !n.book_id) return "external";
  return "book";
}

export const isJournal = (n: Pick<ReadingNote, "source">) => n.source === "journal";

/** 메모 종류 아이콘: 📖 책 메모 · 📥 외부 메모 · 📔 일기 */
export function noteIcon(n: Pick<ReadingNote, "source" | "book_id">): string {
  const kind = noteKind(n);
  return kind === "journal" ? "📔" : kind === "external" ? "📥" : "📖";
}

// 기분 5단계 (1=힘듦 … 5=아주 좋음). color는 기분 달력 칸 색
export const MOODS = [
  { value: 1, emoji: "😣", label: "힘들었어요", color: "#8C9BB5" },
  { value: 2, emoji: "😕", label: "별로였어요", color: "#A9B7A0" },
  { value: 3, emoji: "😐", label: "그저 그래요", color: "#C9C2A6" },
  { value: 4, emoji: "🙂", label: "좋았어요", color: "#8DBF7E" },
  { value: 5, emoji: "😄", label: "아주 좋았어요", color: "#5B9C52" },
] as const;

export function moodInfo(mood: number | null | undefined) {
  return MOODS.find((m) => m.value === mood) ?? null;
}

// ── 날짜 ─────────────────────────────────────────────────

const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDaysStr(dateStr: string, n: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + n);
  return toLocalDateStr(d);
}

/** 그 날짜가 속한 주의 월요일 */
export function weekStartOf(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return addDaysStr(dateStr, -((d.getDay() + 6) % 7));
}

/** 같은 달·날의 n년 전 (2월 29일은 2월 28일로) */
export function yearsAgoStr(dateStr: string, years: number): string {
  const d = parseLocalDate(dateStr);
  const target = new Date(d.getFullYear() - years, d.getMonth(), 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return toLocalDateStr(target);
}

/** 같은 날의 n달 전 (31일 → 그 달 마지막 날) */
export function monthsAgoStr(dateStr: string, months: number): string {
  const d = parseLocalDate(dateStr);
  const target = new Date(d.getFullYear(), d.getMonth() - months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return toLocalDateStr(target);
}

/** "12월 22일 (화)" — 다른 해면 "2025년 12월 22일 (월)" */
export function dayLabel(dateStr: string, today: string = toLocalDateStr()): string {
  const d = parseLocalDate(dateStr);
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`;
  return dateStr.slice(0, 4) === today.slice(0, 4) ? base : `${d.getFullYear()}년 ${base}`;
}

/** "오늘" / "어제" / dayLabel */
export function relativeDayLabel(dateStr: string, today: string = toLocalDateStr()): string {
  if (dateStr === today) return "오늘";
  if (dateStr === addDaysStr(today, -1)) return "어제";
  return dayLabel(dateStr, today);
}

/** "12월 15일 – 21일" (주 범위) */
export function weekLabel(weekStart: string, today: string = toLocalDateStr()): string {
  const a = parseLocalDate(weekStart);
  const b = parseLocalDate(addDaysStr(weekStart, 6));
  const md = (d: Date) => `${d.getMonth() + 1}월 ${d.getDate()}일`;
  const year = a.getFullYear() !== parseLocalDate(today).getFullYear() ? `${a.getFullYear()}년 ` : "";
  return `${year}${md(a)} – ${a.getMonth() === b.getMonth() ? `${b.getDate()}일` : md(b)}`;
}

/** 메모가 "어느 날의 기록"인지: 일기는 record_date, 나머지는 쓴 시각의 로컬 날짜 */
export function noteDate(n: Pick<ReadingNote, "source" | "record_date" | "created_at">): string {
  if (n.source === "journal" && n.record_date) return n.record_date;
  return toLocalDateStr(new Date(n.created_at));
}
