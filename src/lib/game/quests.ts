// 이 파일이 하는 일: 날짜 시드 기반 퀘스트 자동 생성 (PRD 4-6 기반)

import type { Book, ReadingLog, ReadingNote } from "@/types/database";
import { DEFAULT_TIME_ZONE, localDateOfInstant, parseLocalDate, todayInTimeZone, toLocalDateStr, weekStartOf } from "@/lib/date";

export interface Quest {
  id: string;
  title: string;
  reward: number;       // Gold
  progress: number;
  total: number;
  type: string;
  icon: string;
  completed: boolean;
  bookId?: string;      // "특정 책" 퀘스트가 가리키는 책. 진행도는 제목이 아니라 이 id로 센다 (같은 제목의 책이 둘일 수 있다)
}

export interface QuestSet {
  daily: Quest[];
  weekly: Quest[];
  monthly: Quest[];
}

// 사용자 독서 통계 (퀘스트 난이도 조정에 사용)
export interface UserReadingStats {
  avgDailyPages: number;
  avgWeeklyPages: number;
  avgMonthlyPages: number;
  avgMonthlyBooks: number;
  streak: number;
}

// 시드 기반 의사 난수 생성기 (같은 날짜 = 같은 퀘스트)
function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// 날짜 시드 계산
function getSeeds(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  // 주간 시드는 그 주 월요일 날짜로 만든다 → 주간 퀘스트는 월요일에만 바뀐다 (주간 진행도를 세는 기간과 같다).
  // 예전에는 "일 ÷ 7"을 써서 7·14·21·28일과 매달 1일에 바뀌었고, 진행도는 월요일부터 세서 주 중간에 퀘스트만 바뀌곤 했다.
  const [wy, wm, wd] = weekStartOf(today).split("-").map(Number);

  return {
    daily:   y * 10000 + m * 100 + d,
    weekly:  (wy * 10000 + wm * 100 + wd) * 10 + 7, // ×10+7: 일일 시드(8자리 날짜 숫자)보다 한 자리 길게 해서 겹치지 않게
    monthly: y * 100 + m,
  };
}

// today: 오늘(로컬 YYYY-MM-DD). 화면에서는 useToday() 값을 넘긴다 — 서버(UTC)와 브라우저의 날짜가 달라도 같은 퀘스트가 나오게
// logs: 독서 기록. "특정 책" 퀘스트의 목표를 기간이 시작할 때 기준으로 고정하는 데 쓴다 (안 넘기면 지금 읽은 쪽수가 기준이 된다)
export function generateQuests(
  books: Book[],
  userStats: UserReadingStats,
  today: string = toLocalDateStr(),
  logs: ReadingLog[] = [],
): QuestSet {
  const seeds = getSeeds(today);
  const weekStart = weekStartOf(today);
  const monthStart = `${today.slice(0, 7)}-01`; // today는 로컬 YYYY-MM-DD 글자라 앞 7글자가 그대로 연-월이다

  // ── "특정 책" 퀘스트는 기간(오늘·이번 주·이번 달)이 시작할 때의 상태로 만든다 ──
  // 지금 상태로 만들면 읽을수록 목표가 줄고("남은 쪽의 절반"을 매번 다시 계산), 그 책을 다 읽는 순간 퀘스트가 다른 책으로 바뀐다.
  // 후보 = 지금 읽는 중인 책 + 이 기간에 완독한 책 가운데, 기간이 시작하기 전에 서재에 넣은 책 (id 순으로 고정).
  //   · 기간 도중에 넣은 책은 다음 기간부터 후보가 된다.
  //   · 쪽수를 세는 퀘스트(pagesOnly)는 "기록"으로 끝까지 읽은 완독만 후보에 남긴다. 책 수정 화면에서 상태만 완독으로
  //     바꾸면 읽은 쪽이 그대로라서, 남겨 두면 더는 기록할 수 없는데 쪽수 목표만 남는 퀘스트가 된다.
  //   · 그래도 달라질 수 있는 경우: 후보인 책을 지울 때, 전체 쪽수를 고칠 때, 찜 ↔ 읽는 중 ↔ 완독처럼 상태만 바꿀 때
  //     (상태를 언제 바꿨는지는 기록이 남지 않는다).
  // 책을 넣은 날·다 읽은 날은 서버와 브라우저가 언제나 같은 답을 내도록 기본 시간대(한국) 날짜로 바꾼다.
  // localDateOfInstant는 브라우저에서 기기 시간대를 쓰기 때문에, 해외 시간대로 맞춘 기기에서는 서버가 고른 책과
  // 브라우저가 고른 책이 달라져 첫 화면이 어긋난다(하이드레이션 오류). 한국 시간 기기에서는 두 방법의 결과가 같다.
  // 시각 → 날짜 변환은 느려서(Intl) 한 번 계산한 값은 다시 쓴다.
  const localDates = new Map<string, string>();
  function localDate(instant: string): string {
    let d = localDates.get(instant);
    if (d === undefined) {
      d = todayInTimeZone(DEFAULT_TIME_ZONE, new Date(instant)) ?? localDateOfInstant(instant);
      localDates.set(instant, d);
    }
    return d;
  }
  function booksAtStart(periodStart: string, pagesOnly: boolean): Book[] {
    return books
      .filter((b) => {
        if (b.status === "reading") return localDate(b.created_at) < periodStart;
        if (b.status !== "complete" || !b.completed_at) return false;
        if (pagesOnly && b.read_pages < b.total_pages) return false;
        return localDate(b.completed_at) >= periodStart && localDate(b.created_at) < periodStart;
      })
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  // 기간이 시작할 때 그 책을 몇 쪽까지 읽었는지 = 지금 읽은 쪽 − 기간 안에 기록한 쪽
  function readPagesAtStart(book: Book, periodStart: string): number {
    let readInPeriod = 0;
    for (const log of logs) {
      if (log.book_id === book.id && log.date >= periodStart && log.date <= today) readInPeriod += log.pages_read;
    }
    return Math.min(Math.max(book.read_pages - readInPeriod, 0), book.total_pages);
  }

  // ── 일일 퀘스트 풀 ────────────────────────────────────
  const dailyPool = [
    () => ({
      title: `오늘 ${Math.round(userStats.avgDailyPages * 1.1)}쪽 읽기`,
      reward: 20, total: Math.round(userStats.avgDailyPages * 1.1), type: "pages_today", icon: "📖",
    }),
    () => ({
      title: `오늘 ${Math.max(15, Math.round(userStats.avgDailyPages * 0.5))}쪽 이상 읽기`,
      reward: 15, total: Math.max(15, Math.round(userStats.avgDailyPages * 0.5)), type: "pages_today", icon: "📖",
    }),
    (r: () => number) => {
      const candidates = booksAtStart(today, true);
      if (!candidates.length) return null;
      const book = candidates[Math.floor(r() * candidates.length)];
      // 오늘 시작할 때 읽은 쪽 + 20쪽 (책 끝을 넘지 않게) — 오늘 읽어도 "몇 쪽까지"가 뒤로 밀리지 않는다
      const start = readPagesAtStart(book, today);
      const target = Math.min(start + 20, book.total_pages);
      if (target <= start) return null;
      return { title: `“${book.title}” ${target}쪽까지 읽기`, reward: 25, total: target - start, type: "specific_book", icon: "🎯", bookId: book.id };
    },
    () => ({ title: "오늘도 독서 기록 남기기", reward: 15, total: 1, type: "record_today", icon: "🔥" }),
    () => ({ title: "독서 메모 1개 작성", reward: 20, total: 1, type: "memo", icon: "✏️" }),
    () => ({ title: "앱 접속하기", reward: 10, total: 1, type: "login", icon: "👋" }),
    () => ({ title: `도전! ${Math.round(userStats.avgDailyPages * 1.1)}쪽 읽기 (평균보다 10% 더)`, reward: 30, total: Math.round(userStats.avgDailyPages * 1.1), type: "pages_challenge", icon: "⚡" }),
    () => ({ title: "자기계발 책 읽기", reward: 20, total: 1, type: "genre_read", icon: "📚" }),
  ];

  // ── 주간 퀘스트 풀 ────────────────────────────────────
  const weeklyPool = [
    () => ({
      title: `이번 주 ${Math.round(userStats.avgWeeklyPages * 1.1)}쪽 읽기 (평균보다 10% 더)`,
      reward: 100, total: Math.round(userStats.avgWeeklyPages * 1.1), type: "weekly_pages", icon: "📊",
    }),
    () => ({ title: "이번 주 1권 완독하기", reward: 120, total: 1, type: "weekly_complete", icon: "🏆" }),
    () => ({ title: "7일 연속 독서하기", reward: 100, total: 7, type: "weekly_streak", icon: "🔥" }),
    () => ({ title: "5일 이상 독서하기", reward: 60, total: 5, type: "weekly_days", icon: "📅" }),
    () => ({ title: "2가지 이상 장르 읽기", reward: 80, total: 2, type: "weekly_genre_variety", icon: "🌈" }),
    () => ({ title: "독서 메모 3개 작성하기", reward: 70, total: 3, type: "weekly_memo", icon: "✏️" }),
    (r: () => number) => {
      const candidates = booksAtStart(weekStart, true);
      if (!candidates.length) return null;
      const book = candidates[Math.floor(r() * candidates.length)];
      // 이번 주가 시작할 때 남아 있던 쪽의 절반 (최대 150쪽) — 주중에 읽어도 목표가 줄지 않는다
      const target = Math.min(Math.round((book.total_pages - readPagesAtStart(book, weekStart)) * 0.5), 150);
      if (target <= 0) return null;
      return { title: `“${book.title}” ${target}쪽 더 읽기`, reward: 90, total: target, type: "weekly_specific", icon: "🎯", bookId: book.id };
    },
  ];

  // ── 월간 퀘스트 풀 ────────────────────────────────────
  const monthlyPool = [
    () => ({
      title: `이번 달 ${Math.round(userStats.avgMonthlyPages * 1.1)}쪽 읽기 (평균보다 10% 더)`,
      reward: 500, total: Math.round(userStats.avgMonthlyPages * 1.1), type: "monthly_pages", icon: "📊",
    }),
    () => ({
      title: `이번 달 ${Math.max(1, Math.round(userStats.avgMonthlyBooks * 1.1))}권 완독하기`,
      reward: 400, total: Math.max(1, Math.round(userStats.avgMonthlyBooks * 1.1)), type: "monthly_books", icon: "📚",
    }),
    () => ({ title: "20일 이상 독서하기", reward: 400, total: 20, type: "monthly_days", icon: "🔥" }),
    () => ({ title: "15일 연속 독서 달성", reward: 500, total: 15, type: "monthly_streak", icon: "💎" }),
    () => ({ title: "3가지 이상 장르 읽기", reward: 300, total: 3, type: "monthly_genre", icon: "🌈" }),
    () => ({ title: "새로운 장르 도전하기", reward: 250, total: 1, type: "monthly_new_genre", icon: "🌟" }),
    (r: () => number) => {
      // 이번 달에 그 책을 다 읽어도(상태만 완독으로 바꿔도) 후보에 남는다 → 퀘스트가 다른 책으로 바뀌지 않고 "완료"로 보인다
      const candidates = booksAtStart(monthStart, false);
      if (!candidates.length) return null;
      const book = candidates[Math.floor(r() * candidates.length)];
      return { title: `“${book.title}” 완독하기`, reward: 350, total: 1, type: "monthly_specific_complete", icon: "🎯", bookId: book.id };
    },
  ];

  function pickQuests(
    pool: Array<(r: () => number) => { title: string; reward: number; total: number; type: string; icon: string; bookId?: string } | null>,
    count: number,
    seed: number
  ): Quest[] {
    const r = seededRandom(seed);
    // 시드 기반 Fisher–Yates 셔플. `sort(() => r() - 0.5)`는 결과가 JS 엔진(Node·Chrome·Safari)의
    // 정렬 구현에 따라 달라져 서버/브라우저 퀘스트가 어긋나고 하이드레이션 오류가 났다.
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const result: Quest[] = [];

    for (const gen of shuffled) {
      if (result.length >= count) break;
      const q = gen(r);
      if (q) {
        result.push({
          ...q,
          id: `q_${seed}_${result.length}`,
          progress: 0,
          completed: false,
        });
      }
    }
    return result;
  }

  return {
    daily:   pickQuests(dailyPool,   3, seeds.daily),
    weekly:  pickQuests(weeklyPool,  3, seeds.weekly),
    monthly: pickQuests(monthlyPool, 3, seeds.monthly),
  };
}

// 기본 사용자 통계 (데이터 없을 때 사용)
export const DEFAULT_USER_READING_STATS: UserReadingStats = {
  avgDailyPages: 30,
  avgWeeklyPages: 210,
  avgMonthlyPages: 840,
  avgMonthlyBooks: 1,
  streak: 0,
};

// ── 퀘스트 진행도 계산 ────────────────────────────────────

interface QuestContext {
  todayPages: number;
  todayLogCount: number;
  todayGenres: Set<string>;
  weekPages: number;
  weekReadDays: number;
  weekGenres: number;
  weekCompleted: number;
  monthPages: number;
  monthReadDays: number;
  monthGenres: number;
  monthCompleted: number;
  weekBestRun: number;   // 이번 주 안에서 가장 길게 이어 읽은 날 수
  monthBestRun: number;  // 이번 달 안에서 가장 길게 이어 읽은 날 수
  todayPagesByBook: Map<string, number>; // 책 id → 오늘 읽은 쪽
  weekPagesByBook: Map<string, number>;  // 책 id → 이번 주 읽은 쪽
  todayMemoCount: number;
  weekMemoCount: number;
}

// start~end(둘 다 포함, 로컬 YYYY-MM-DD) 안에서 가장 길게 이어 읽은 날 수.
// "N일 연속 독서" 퀘스트는 이 값으로 센다. 프로필의 전체 연속 기록(streak)을 쓰면 지난 기간부터 이어 읽은 사람은
// 월요일·1일에 읽지 않아도 바로 달성된다. 가장 긴 연속을 쓰므로 한 번 오른 진행도는 그 기간 안에서 내려가지 않는다.
function longestRunInRange(readDays: Set<string>, start: string, end: string): number {
  let best = 0;
  let run = 0;
  const d = parseLocalDate(start);
  for (let day = start; day <= end; d.setDate(d.getDate() + 1), day = toLocalDateStr(d)) {
    run = readDays.has(day) ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

function buildQuestContext(
  logs: ReadingLog[],
  books: Book[],
  notes: ReadingNote[],
  todayStr: string,
): QuestContext {
  const monthPrefix = todayStr.slice(0, 7); // "YYYY-MM"

  // 이번 주 시작일 (월요일) — 주간 퀘스트를 고르는 기준(getSeeds)과 같다
  const weekStartStr = weekStartOf(todayStr);

  let todayPages = 0;
  let todayLogCount = 0;
  const todayGenres = new Set<string>();
  let weekPages = 0;
  const weekDays = new Set<string>();
  const weekGenresSet = new Set<string>();
  let monthPages = 0;
  const monthDays = new Set<string>();
  const monthGenresSet = new Set<string>();
  const todayPagesByBook = new Map<string, number>();
  const weekPagesByBook = new Map<string, number>();

  for (const log of logs) {
    // 오늘
    if (log.date === todayStr) {
      todayPages += log.pages_read;
      todayLogCount++;
      if (log.genre) todayGenres.add(log.genre);
      if (log.book_id) todayPagesByBook.set(log.book_id, (todayPagesByBook.get(log.book_id) || 0) + log.pages_read);
    }

    // 이번 주 (월~일)
    if (log.date >= weekStartStr && log.date <= todayStr) {
      weekPages += log.pages_read;
      weekDays.add(log.date);
      if (log.genre) weekGenresSet.add(log.genre);
      if (log.book_id) weekPagesByBook.set(log.book_id, (weekPagesByBook.get(log.book_id) || 0) + log.pages_read);
    }

    // 이번 달
    if (log.date.startsWith(monthPrefix)) {
      monthPages += log.pages_read;
      monthDays.add(log.date);
      if (log.genre) monthGenresSet.add(log.genre);
    }
  }

  // 이번 주/달 완독 수 — completed_at은 UTC timestamptz이므로 로컬 날짜로 변환 (Critical Rules #1)
  const completedDates = books
    .filter((b) => b.status === "complete" && b.completed_at)
    .map((b) => localDateOfInstant(b.completed_at!));

  const weekCompleted = completedDates.filter((d) => d >= weekStartStr && d <= todayStr).length;

  const monthCompleted = completedDates.filter((d) => d.startsWith(monthPrefix)).length;

  // 메모 카운트
  let todayMemoCount = 0;
  let weekMemoCount = 0;
  for (const note of notes) {
    // created_at은 UTC timestamptz → 로컬 날짜로 변환 (Critical Rules #1)
    const noteDate = localDateOfInstant(note.created_at);
    if (noteDate === todayStr) todayMemoCount++;
    if (noteDate >= weekStartStr && noteDate <= todayStr) weekMemoCount++;
  }

  return {
    todayPages,
    todayLogCount,
    todayGenres,
    weekPages,
    weekReadDays: weekDays.size,
    weekGenres: weekGenresSet.size,
    weekCompleted,
    monthPages,
    monthReadDays: monthDays.size,
    monthGenres: monthGenresSet.size,
    monthCompleted,
    weekBestRun: longestRunInRange(weekDays, weekStartStr, todayStr),
    monthBestRun: longestRunInRange(monthDays, `${monthPrefix}-01`, todayStr),
    todayPagesByBook,
    weekPagesByBook,
    todayMemoCount,
    weekMemoCount,
  };
}

function computeSingleProgress(quest: Quest, ctx: QuestContext): number {
  switch (quest.type) {
    // ── 일일 ──
    case "pages_today":
    case "pages_challenge":
      return ctx.todayPages;
    case "specific_book":
      return quest.bookId ? (ctx.todayPagesByBook.get(quest.bookId) || 0) : 0;
    case "record_today":
      return ctx.todayLogCount > 0 ? 1 : 0;
    case "memo":
      return ctx.todayMemoCount;
    case "login":
      return 1;
    case "genre_read":
      // "자기계발 책 읽기" — 자기계발 = insight 장르 (GENRE_INFO). 다른 장르만 읽은 날은 미완료
      return ctx.todayGenres.has("insight") ? 1 : 0;

    // ── 주간 ──
    case "weekly_pages":
      return ctx.weekPages;
    case "weekly_complete":
      return ctx.weekCompleted;
    case "weekly_streak":
      // 이번 주(월~일) 안에서 이어 읽은 날 수 — 7일은 월요일부터 일요일까지 매일 읽어야 채워진다
      return ctx.weekBestRun;
    case "weekly_days":
      return ctx.weekReadDays;
    case "weekly_genre_variety":
      return ctx.weekGenres;
    case "weekly_memo":
      return ctx.weekMemoCount;
    case "weekly_specific":
      return quest.bookId ? (ctx.weekPagesByBook.get(quest.bookId) || 0) : 0;

    // ── 월간 ──
    case "monthly_pages":
      return ctx.monthPages;
    case "monthly_books":
      return ctx.monthCompleted;
    case "monthly_days":
      return ctx.monthReadDays;
    case "monthly_streak":
      // 이번 달 안에서 이어 읽은 날 수 (지난달에서 이어진 연속은 1일부터 다시 센다)
      return ctx.monthBestRun;
    case "monthly_genre":
      return ctx.monthGenres;
    case "monthly_new_genre":
      return ctx.monthGenres > 0 ? 1 : 0;
    case "monthly_specific_complete":
      return 0; // 완독 여부는 책 목록이 있어야 알 수 있어서 아래 applyQuestProgress에서 처리한다

    default:
      return 0;
  }
}

export function applyQuestProgress(
  quests: QuestSet,
  logs: ReadingLog[],
  books: Book[],
  notes: ReadingNote[] = [],
  today: string = toLocalDateStr(),
): QuestSet {
  const ctx = buildQuestContext(logs, books, notes, today);

  function applyToList(list: Quest[]): Quest[] {
    return list.map((q) => {
      let progress: number;
      if (q.type === "monthly_specific_complete") {
        // 그 책(id)이 완독 상태인지 본다. 후보가 "읽는 중이거나 이번 달에 완독한 책"이라서 완독이면 이번 달에 끝낸 것이다
        progress = q.bookId && books.some((b) => b.id === q.bookId && b.status === "complete") ? 1 : 0;
      } else {
        progress = computeSingleProgress(q, ctx);
      }
      progress = Math.min(progress, q.total);
      return { ...q, progress, completed: progress >= q.total };
    });
  }

  return {
    daily: applyToList(quests.daily),
    weekly: applyToList(quests.weekly),
    monthly: applyToList(quests.monthly),
  };
}
