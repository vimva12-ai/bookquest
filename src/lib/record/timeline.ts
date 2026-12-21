// 이 파일이 하는 일: 기록 탭의 통합 타임라인·과거의 나 계산 (DOM·DB 없음 — 받은 배열만 합친다)
// - 날짜 기준: 일기는 record_date, 독서 기록은 reading_logs.date, 메모·완독·칭호는 시각을 로컬 날짜로 바꾼 값
// - 책 삭제 후 남은 독서 기록(book_id NULL)은 "삭제된 책"으로 묶는다
import { toLocalDateStr } from "@/lib/date";
import { ALL_TITLES } from "@/lib/game/titles";
import { addDaysStr, monthsAgoStr, noteDate, yearsAgoStr } from "@/lib/journal";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, ReadingLog, ReadingNote, UserTitle } from "@/types/database";

export interface ReadingItem {
  bookId: string | null;
  title: string;
  pages: number;
}

export interface TimelineDay {
  date: string;
  journal: ReadingNote | null;
  reading: ReadingItem[]; // 책별 합계 (많이 읽은 순)
  pages: number;
  memos: ReadingNote[]; // 책 메모 + 외부 메모 (쓴 시각 순)
  completed: Book[];
  titles: { id: string; name: string; icon: string }[];
}

export type TimelineFilter = "all" | "journal" | "reading" | "memo";

function emptyDay(date: string): TimelineDay {
  return { date, journal: null, reading: [], pages: 0, memos: [], completed: [], titles: [] };
}

/** 날짜 → 그날의 기록 (기록이 있는 날만) */
export function buildTimeline(input: {
  notes: ReadingNote[];
  logs: ReadingLog[];
  books: Book[];
  titles: UserTitle[];
}): Map<string, TimelineDay> {
  const days = new Map<string, TimelineDay>();
  const day = (date: string) => {
    let d = days.get(date);
    if (!d) {
      d = emptyDay(date);
      days.set(date, d);
    }
    return d;
  };
  const titleById = new Map(input.books.map((b) => [b.id, b.title]));

  for (const n of input.notes) {
    if (n.source === "journal") {
      if (n.record_date) day(n.record_date).journal = n;
    } else {
      day(noteDate(n)).memos.push(n);
    }
  }

  const perDayBook = new Map<string, Map<string, ReadingItem>>();
  for (const l of input.logs) {
    if (!l.date || !(l.pages_read > 0)) continue;
    const key = l.book_id ?? "deleted";
    let books = perDayBook.get(l.date);
    if (!books) {
      books = new Map();
      perDayBook.set(l.date, books);
    }
    const item = books.get(key) ?? { bookId: l.book_id, title: (l.book_id && titleById.get(l.book_id)) || "삭제된 책", pages: 0 };
    item.pages += l.pages_read;
    books.set(key, item);
  }
  for (const [date, books] of perDayBook) {
    const d = day(date);
    d.reading = [...books.values()].sort((a, b) => b.pages - a.pages);
    d.pages = d.reading.reduce((s, r) => s + r.pages, 0);
  }

  for (const b of input.books) {
    if (b.status === "complete" && b.completed_at) day(toLocalDateStr(new Date(b.completed_at))).completed.push(b);
  }

  const titleDefs = new Map(ALL_TITLES.map((t) => [t.id, t]));
  for (const t of input.titles) {
    const def = titleDefs.get(t.title_id);
    if (!def || !t.unlocked_at) continue;
    day(toLocalDateStr(new Date(t.unlocked_at))).titles.push({ id: def.id, name: def.name, icon: def.icon });
  }

  for (const d of days.values()) d.memos.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return days;
}

/** 필터에 맞는 내용이 있는 날인지 */
export function dayMatches(d: TimelineDay, filter: TimelineFilter): boolean {
  if (filter === "journal") return d.journal !== null;
  if (filter === "reading") return d.reading.length > 0 || d.completed.length > 0;
  if (filter === "memo") return d.memos.length > 0;
  return d.journal !== null || d.reading.length > 0 || d.memos.length > 0 || d.completed.length > 0 || d.titles.length > 0;
}

/** 기록 있는 날짜 (최신순, 오늘 이후 제외) */
export function timelineDates(days: Map<string, TimelineDay>, filter: TimelineFilter, today: string): string[] {
  return [...days.values()]
    .filter((d) => d.date <= today && dayMatches(d, filter))
    .map((d) => d.date)
    .sort((a, b) => b.localeCompare(a));
}

// ── 과거의 나 만나기 ──────────────────────────────────────

export interface PastMoment {
  label: string; // "1년 전 오늘" · "한 달 전 오늘" · "일주일 전 오늘"
  day: TimelineDay;
}

const MAX_YEARS_BACK = 5;

/** 기준 날짜의 n년 전·한 달 전·일주일 전 같은 날 기록 (먼 과거부터, 기록 있는 날만) */
export function pastMoments(days: Map<string, TimelineDay>, date: string): PastMoment[] {
  const out: PastMoment[] = [];
  const seen = new Set<string>();
  const push = (label: string, d: string) => {
    if (seen.has(d)) return;
    seen.add(d);
    const day = days.get(d);
    if (day && dayMatches(day, "all")) out.push({ label, day });
  };
  for (let y = MAX_YEARS_BACK; y >= 1; y--) push(`${y}년 전 오늘`, yearsAgoStr(date, y));
  push("한 달 전 오늘", monthsAgoStr(date, 1));
  push("일주일 전 오늘", addDaysStr(date, -7));
  return out;
}

// 같은 날짜면 같은 값 (랜덤 회상 고르기)
function dateSeed(dateStr: string): number {
  let h = 0;
  for (const ch of dateStr) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** 위 날들에 기록이 없을 때: 14일 넘은 일기·메모 하나를 날짜 시드로 (같은 날엔 같은 기록) */
export function randomPastNote(notes: ReadingNote[], date: string, minDays = 14): ReadingNote | null {
  const cutoff = addDaysStr(date, -minDays);
  const old = notes.filter((n) => noteDate(n) <= cutoff && plainNoteText(n.content).trim());
  if (old.length === 0) return null;
  return [...old].sort((a, b) => a.id.localeCompare(b.id))[dateSeed(date) % old.length];
}

/** 두 날짜 사이 일수 (b - a) */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}
