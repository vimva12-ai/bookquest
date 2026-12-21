// 이 파일이 하는 일: 한 주(월~일) 기록의 숫자 요약 — 화면(기록 탭 회고)과 서버(/api/review/weekly)가 같이 쓴다
// 숫자는 여기서 계산하고, AI에게는 해석·문장만 맡긴다 (AI가 숫자를 틀리지 않게)
// DOM·DB 없음. 메모 시각 → 날짜 변환은 호출하는 쪽이 localDate로 넘긴다 (브라우저: 로컬, 서버: 사용자 시간대)
import { addDaysStr } from "@/lib/journal";
import { noteTags } from "@/lib/tags";

export interface WeekJournal {
  record_date: string;
  mood: number | null;
  content: string;
  tags?: string[] | null;
}

export interface WeekMemo {
  content: string;
  created_at: string;
  book_id: string | null;
  tags?: string[] | null;
}

export interface WeekLog {
  date: string;
  pages_read: number;
  book_id: string | null;
}

export interface WeekCompleted {
  title: string;
  completed_at: string;
}

export interface WeekFacts {
  weekStart: string;
  weekEnd: string;
  pages: number;
  readingDays: number;
  books: { title: string; pages: number }[];
  completed: string[];
  journalDays: number;
  moods: (number | null)[]; // 월~일 (기록 없으면 null)
  moodDays: number;
  moodAvg: number | null; // 소수 1자리
  memoCount: number;
  topTags: string[];
}

export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysStr(weekStart, i));
}

/** 많이 나온 태그 5개 (AI 태그 + 본문 #해시태그) */
export function topTags(notes: { tags?: string[] | null; content: string }[]): string[] {
  const count = new Map<string, number>();
  for (const n of notes) {
    for (const t of noteTags({ tags: n.tags ?? null, content: n.content })) count.set(t, (count.get(t) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
}

export function buildWeekFacts(input: {
  weekStart: string;
  journals: WeekJournal[];
  memos: WeekMemo[];
  logs: WeekLog[];
  completed: WeekCompleted[];
  bookTitleById: Map<string, string>;
  localDate: (iso: string) => string;
}): WeekFacts {
  const dates = weekDates(input.weekStart);
  const weekEnd = dates[6];
  const inWeek = (d: string) => d >= input.weekStart && d <= weekEnd;

  const journals = input.journals.filter((j) => inWeek(j.record_date));
  const memos = input.memos.filter((m) => inWeek(input.localDate(m.created_at)));
  const logs = input.logs.filter((l) => inWeek(l.date) && l.pages_read > 0);
  const completed = input.completed.filter((c) => inWeek(input.localDate(c.completed_at)));

  const perBook = new Map<string, number>();
  for (const l of logs) {
    const title = (l.book_id && input.bookTitleById.get(l.book_id)) || "삭제된 책";
    perBook.set(title, (perBook.get(title) ?? 0) + l.pages_read);
  }

  const moodByDate = new Map(journals.filter((j) => j.mood).map((j) => [j.record_date, j.mood as number]));
  const moods = dates.map((d) => moodByDate.get(d) ?? null);
  const moodValues = moods.filter((m): m is number => m !== null);


  return {
    weekStart: input.weekStart,
    weekEnd,
    pages: logs.reduce((s, l) => s + l.pages_read, 0),
    readingDays: new Set(logs.map((l) => l.date)).size,
    books: [...perBook.entries()].map(([title, pages]) => ({ title, pages })).sort((a, b) => b.pages - a.pages),
    completed: completed.map((c) => c.title),
    journalDays: journals.length,
    moods,
    moodDays: moodValues.length,
    moodAvg: moodValues.length ? Math.round((moodValues.reduce((a, b) => a + b, 0) / moodValues.length) * 10) / 10 : null,
    memoCount: memos.length,
    topTags: topTags([...journals, ...memos]),
  };
}

/** AI 회고를 만들 만큼 기록이 있는지 (일기·메모·독서 중 합쳐서 2개 이상) */
export function hasEnoughForReview(f: WeekFacts): boolean {
  return f.journalDays + f.memoCount + f.readingDays >= 2;
}
