// 이 파일이 하는 일: 독서 기록으로 습관을 분석해 독서 유형·습관 요약·독서법 팁·추천 책을 만든다
// 규칙 기반이라 외부 호출·비용이 없고, 같은 기록이면 항상 같은 결과가 나온다.
import type { Book, Genre, ReadingLog } from "@/types/database";
import { GENRE_INFO } from "@/lib/game/stats";
import { toLocalDateStr } from "@/lib/date";
import { DOW_MON_FIRST, mondayIndex } from "@/lib/reading/periods";
import {
  BOOK_PICKS, METHOD_BOOKS, STARTER_PICKS, normalizeTitle, type BookPick,
} from "@/lib/reading/book-picks";

// ─── 기준값 ──────────────────────────────────────────────
const RECENT_DAYS = 28;        // "최근 4주"
const WEEKDAY_WEEKS = 12;      // 요일 패턴은 최근 12주로 본다
const STALLED_DAYS = 14;       // 이만큼 기록이 없으면 "멈춘 책"
const MIN_ACTIVE_FOR_TYPE = 5; // 읽은 날이 이보다 적으면 유형 판단 보류

export type ReaderTypeId = "beginner" | "dormant" | "steady" | "binge" | "weekend" | "snack" | "wanderer";

export interface ReaderType { id: ReaderTypeId; emoji: string; name: string; desc: string }

export interface Tip { icon: string; title: string; body: string }

export interface ReadingInsights {
  type: ReaderType;
  facts: string[];
  tips: Tip[];
  methodBook: BookPick | null;
  /** 요일별(월~일) 하루 평균 페이지, 최근 12주 기준 */
  weekdayAvg: number[];
  bestWeekday: number | null;
  /** 추천에 쓰는 장르 — 가장 적게 읽은 장르, 가장 많이 읽은 장르 */
  weakGenre: Genre;
  topGenre: Genre | null;
  ownedTitles: string[];
}

const TYPES: Record<ReaderTypeId, ReaderType> = {
  beginner: { id: "beginner", emoji: "🌱", name: "견습 모험가", desc: "이제 막 독서 여정을 시작했어요. 기록이 쌓일수록 분석이 정확해져요." },
  dormant:  { id: "dormant",  emoji: "💤", name: "잠든 용사",   desc: "최근 4주 동안 기록이 없어요. 짧게라도 다시 시작해 볼까요?" },
  steady:   { id: "steady",   emoji: "🧘", name: "꾸준한 수도승", desc: "거의 매일 책을 펼치는 꾸준한 타입이에요." },
  binge:    { id: "binge",    emoji: "⚔️", name: "몰입형 광전사", desc: "읽는 날엔 한 번에 많이 읽는 몰입형이에요." },
  weekend:  { id: "weekend",  emoji: "🏕️", name: "주말 원정대", desc: "독서가 주말에 몰려 있는 타입이에요." },
  snack:    { id: "snack",    emoji: "🗝️", name: "틈새 탐험가", desc: "짧은 시간을 자주 활용해 조금씩 읽는 타입이에요." },
  wanderer: { id: "wanderer", emoji: "🧭", name: "자유로운 여행자", desc: "그때그때 마음 가는 대로 읽는 타입이에요." },
};

const TYPE_TIPS: Record<ReaderTypeId, Tip> = {
  beginner: { icon: "🌱", title: "하루 10쪽 규칙", body: "분량보다 습관이 먼저예요. 매일 10쪽만 읽고 바로 기록해 보세요. 연속 독서 일수도 함께 쌓여요." },
  dormant:  { icon: "🔥", title: "5쪽으로 다시 시작", body: "오늘 딱 5쪽만 읽고 기록해 보세요. 한 번 다시 펼치면 흐름은 금방 돌아와요." },
  steady:   { icon: "🎯", title: "목표일로 페이스 유지", body: "지금처럼 꾸준하다면 완독 목표일을 정해 보세요. 서재에서 목표일을 정하면 하루에 읽을 쪽수를 계산해 줘요." },
  binge:    { icon: "✍️", title: "몰입 후 한 줄 메모", body: "많이 읽은 날엔 책을 덮기 전에 기억에 남는 문장을 메모로 남겨 보세요. 긴 독서도 오래 남아요." },
  weekend:  { icon: "⏰", title: "평일 15분 만들기", body: "출퇴근길이나 잠들기 전처럼 평일에 15분짜리 독서 시간을 하나 정해 두세요. 주말에 다시 펼칠 때 흐름이 이어져요." },
  snack:    { icon: "📑", title: "장 단위로 끊어 읽기", body: "짧게 읽는 날엔 한 장(章)을 끝까지 읽고 멈추세요. 다음에 이어 읽을 질문을 하나 남겨 두면 다시 몰입하기 쉬워요." },
  wanderer: { icon: "📍", title: "독서 신호 만들기", body: "같은 시간, 같은 자리에서 읽는 습관을 하나 정해 보세요. 그 자리에 앉는 것만으로 독서 모드가 켜져요." },
};

const METHOD_BY_TYPE: Record<ReaderTypeId, Array<keyof typeof METHOD_BOOKS>> = {
  beginner: ["habit", "feeling", "deep"],
  dormant:  ["habit", "feeling", "deep"],
  snack:    ["habit", "deep", "feeling"],
  steady:   ["deep", "feeling", "habit"],
  binge:    ["deep", "feeling", "habit"],
  weekend:  ["feeling", "habit", "deep"],
  wanderer: ["feeling", "deep", "habit"],
};

// ─── 한국어 조사 ──────────────────────────────────────────
function hasBatchim(word: string): boolean {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  return /[0-9lmnLMN]$/.test(ch) && !/[2459]$/.test(ch); // 숫자·영문은 대략적으로
}
/** josa("문학", "이", "가") → "문학이" */
export function josa(word: string, withBatchim: string, without: string): string {
  return word + (hasBatchim(word) ? withBatchim : without);
}

function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}

function daysSince(dateStr: string, today: Date): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Math.round((today.getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000);
}

// ─── 분석 ────────────────────────────────────────────────
export function analyzeReading(logs: ReadingLog[], books: Book[], currentStreak: number, now: Date = new Date()): ReadingInsights {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const pagesByDate = new Map<string, number>();
  for (const l of logs) pagesByDate.set(l.date, (pagesByDate.get(l.date) ?? 0) + l.pages_read);
  const activeDates = [...pagesByDate].filter(([, p]) => p > 0).map(([d]) => d).sort();
  const totalActive = activeDates.length;

  // 최근 4주
  const recentStart = toLocalDateStr(addDays(today, -(RECENT_DAYS - 1)));
  let active28 = 0, pages28 = 0;
  for (const d of activeDates) if (d >= recentStart) { active28++; pages28 += pagesByDate.get(d)!; }
  const avg28 = active28 > 0 ? Math.round(pages28 / active28) : 0;

  // 최근 2주 vs 그 전 2주
  const last14Start = toLocalDateStr(addDays(today, -13));
  let last14 = 0, prev14 = 0;
  for (const d of activeDates) {
    if (d >= last14Start) last14 += pagesByDate.get(d)!;
    else if (d >= recentStart) prev14 += pagesByDate.get(d)!;
  }

  // 요일 패턴 (최근 12주)
  const weekdayStart = toLocalDateStr(addDays(today, -(WEEKDAY_WEEKS * 7 - 1)));
  const weekdaySum = [0, 0, 0, 0, 0, 0, 0];
  let activeWeekdayWindow = 0;
  for (const d of activeDates) {
    if (d < weekdayStart) continue;
    const [y, m, day] = d.split("-").map(Number);
    weekdaySum[mondayIndex(new Date(y, m - 1, day))] += pagesByDate.get(d)!;
    activeWeekdayWindow++;
  }
  const weekdayTotal = weekdaySum.reduce((a, b) => a + b, 0);
  const weekdayAvg = weekdaySum.map((p) => Math.round(p / WEEKDAY_WEEKS));
  const bestWeekday = activeWeekdayWindow >= 4 && weekdayTotal > 0 ? weekdaySum.indexOf(Math.max(...weekdaySum)) : null;
  const weekendShare = weekdayTotal > 0 ? (weekdaySum[5] + weekdaySum[6]) / weekdayTotal : 0;

  // 최장 연속 독서
  let longest = 0, run = 0, prevDate: string | null = null;
  for (const d of activeDates) {
    if (prevDate !== null && toLocalDateStr(addDays(new Date(`${prevDate}T00:00:00`), 1)) === d) run++;
    else run = 1;
    longest = Math.max(longest, run);
    prevDate = d;
  }

  // 장르 (전체 기간 — 캐릭터 스탯과 같은 기준)
  const genreKeys = Object.keys(GENRE_INFO) as Genre[];
  const genrePages = Object.fromEntries(genreKeys.map((g) => [g, 0])) as Record<Genre, number>;
  for (const l of logs) if (l.genre) genrePages[l.genre] += l.pages_read;
  const genreTotal = genreKeys.reduce((s, g) => s + genrePages[g], 0);
  const sortedGenres = [...genreKeys].sort((a, b) => genrePages[b] - genrePages[a]);
  const topGenre = genreTotal > 0 ? sortedGenres[0] : null;
  const weakGenre = sortedGenres[sortedGenres.length - 1];
  const topShare = topGenre ? genrePages[topGenre] / genreTotal : 0;

  // 책 상태
  const lastLogByBook = new Map<string, string>();
  for (const l of logs) {
    if (!l.book_id) continue;
    const prev = lastLogByBook.get(l.book_id);
    if (!prev || l.date > prev) lastLogByBook.set(l.book_id, l.date);
  }
  const readingBooks = books.filter((b) => b.status === "reading");
  const stalled = readingBooks
    .map((b) => {
      const last = lastLogByBook.get(b.id) ?? toLocalDateStr(new Date(b.created_at));
      return { book: b, idle: daysSince(last, today) };
    })
    .filter((s) => s.idle >= STALLED_DAYS)
    .sort((a, b) => b.idle - a.idle);
  const completed = books.filter((b) => b.status === "complete" && b.completed_at);
  const avgCompletionDays = completed.length > 0
    ? Math.round(
        completed.reduce((s, b) => s + (new Date(b.completed_at!).getTime() - new Date(b.created_at).getTime()) / 86_400_000, 0) /
          completed.length
      )
    : null;

  // ── 유형 ──
  let typeId: ReaderTypeId;
  if (totalActive < MIN_ACTIVE_FOR_TYPE) typeId = "beginner";
  else if (active28 === 0) typeId = "dormant";
  else if (active28 >= 16) typeId = "steady";
  else if (avg28 >= 50 && active28 <= 10) typeId = "binge";
  else if (weekendShare >= 0.55 && activeWeekdayWindow >= 4) typeId = "weekend";
  else if (avg28 < 20 && active28 >= 8) typeId = "snack";
  else typeId = "wanderer";

  // ── 습관 요약 ──
  const facts: string[] = [];
  if (totalActive > 0) {
    facts.push(
      active28 > 0
        ? `최근 4주 중 ${active28}일 읽었고, 읽은 날엔 평균 ${avg28}쪽을 읽었어요`
        : `최근 4주 동안은 기록이 없어요 (전체 ${totalActive}일 기록)`
    );
  }
  if (last14 + prev14 > 0 && active28 > 0) {
    if (prev14 === 0) facts.push("최근 2주에 독서를 다시 시작했어요");
    else {
      const pct = Math.round(((last14 - prev14) / prev14) * 100);
      facts.push(
        Math.abs(pct) < 5
          ? "최근 2주 독서량이 그 전 2주와 비슷해요"
          : `최근 2주 독서량이 그 전 2주보다 ${Math.abs(pct)}% ${pct > 0 ? "늘었어요" : "줄었어요"}`
      );
    }
  }
  if (bestWeekday !== null) {
    const weekendNote = weekendShare >= 0.55 ? ` · 주말 비중 ${Math.round(weekendShare * 100)}%` : "";
    facts.push(`${DOW_MON_FIRST[bestWeekday]}요일에 가장 많이 읽어요${weekendNote}`);
  }
  if (topGenre && genreTotal >= 50) {
    const top = GENRE_INFO[topGenre];
    facts.push(`${josa(top.label, "이", "가")} 전체의 ${Math.round(topShare * 100)}%예요`);
  }
  if (longest >= 3) {
    facts.push(
      currentStreak >= longest
        ? `지금 ${currentStreak}일 연속으로 최장 기록을 이어 가고 있어요`
        : `최장 연속 독서는 ${longest}일이에요`
    );
  }

  // ── 독서법 팁 (최대 3개) ──
  const tips: Tip[] = [TYPE_TIPS[typeId]];
  if (stalled.length > 0) {
    const s = stalled[0];
    const more = stalled.length > 1 ? ` 외 ${stalled.length - 1}권도 쉬고 있어요.` : "";
    tips.push({
      icon: "⏸️",
      title: "멈춘 책 다시 보기",
      body: `『${s.book.title}』${hasBatchim(s.book.title) ? "을" : "를"} ${s.idle}일째 쉬고 있어요.${more} 마지막으로 읽은 부분을 훑어보고 다시 시작하거나, 지금 맞지 않는 책이면 잠시 내려놓아도 괜찮아요.`,
    });
  }
  if (topGenre && topShare >= 0.6 && genreTotal >= 100 && weakGenre !== topGenre) {
    const top = GENRE_INFO[topGenre];
    const weak = GENRE_INFO[weakGenre];
    tips.push({
      icon: "⚖️",
      title: "장르 균형 맞추기",
      body: `${top.label} 비중이 ${Math.round(topShare * 100)}%예요. 다음엔 ${weak.label}(${weak.sublabel}) 한 권을 섞어 보세요. ${weak.stat} 스탯도 함께 올라요.`,
    });
  }
  if (readingBooks.length >= 3) {
    tips.push({
      icon: "📚",
      title: "동시에 읽는 책 줄이기",
      body: `지금 ${readingBooks.length}권을 함께 읽고 있어요. 장르가 다른 2권 정도로 좁히면 완독이 빨라져요.`,
    });
  }
  if (avgCompletionDays !== null && avgCompletionDays > 30 && typeId !== "steady") {
    tips.push({
      icon: "📅",
      title: "완독 목표일 정하기",
      body: `완독까지 평균 ${avgCompletionDays}일 걸렸어요. 서재에서 목표일을 정하면 하루에 읽을 쪽수를 알려 줘요.`,
    });
  }

  // ── 독서법 책 (이미 가진 책은 건너뜀) ──
  const ownedTitles = books.map((b) => normalizeTitle(b.title));
  const methodBook =
    METHOD_BY_TYPE[typeId].map((k) => METHOD_BOOKS[k]).find((b) => !isOwned(b.title, ownedTitles)) ?? null;

  return {
    type: TYPES[typeId],
    facts: facts.slice(0, 4),
    tips: tips.slice(0, 3),
    methodBook,
    weekdayAvg,
    bestWeekday,
    weakGenre,
    topGenre,
    ownedTitles,
  };
}

function isOwned(title: string, ownedTitles: string[]): boolean {
  const t = normalizeTitle(title);
  // 서재 제목에 부제가 붙어 있어도 같은 책으로 본다
  return ownedTitles.some((o) => o === t || o.startsWith(t) || t.startsWith(o));
}

// ─── 추천 책 ─────────────────────────────────────────────
export interface PickWithReason extends BookPick { genre: Genre; reason: string }

/** rotation을 바꾸면 같은 조건에서 다른 책을 보여 준다 */
export function pickBooks(insights: ReadingInsights, rotation: number): PickWithReason[] {
  const owned = insights.ownedTitles;
  const take = (genre: Genre, count: number, reason: string, skip: Set<string>): PickWithReason[] => {
    const list = BOOK_PICKS[genre].filter((b) => !isOwned(b.title, owned) && !skip.has(b.title));
    if (list.length === 0) return [];
    const out: PickWithReason[] = [];
    for (let i = 0; i < Math.min(count, list.length); i++) {
      const b = list[(rotation * count + i) % list.length];
      out.push({ ...b, genre, reason });
      skip.add(b.title);
    }
    return out;
  };

  // 습관 카드에서 이미 권한 독서법 책은 겹치지 않게 뺀다
  const used = new Set<string>(insights.methodBook ? [insights.methodBook.title] : []);

  // 기록이 거의 없으면 장르별 입문 책
  if (insights.type.id === "beginner" || insights.topGenre === null) {
    const picks: PickWithReason[] = [];
    for (const s of STARTER_PICKS) {
      const info = GENRE_INFO[s.genre];
      const starter = BOOK_PICKS[s.genre].find((b) => b.title === s.title);
      if (starter && rotation % 2 === 0 && !isOwned(starter.title, owned) && !used.has(starter.title)) {
        picks.push({ ...starter, genre: s.genre, reason: `${info.label} 입문으로 좋아요` });
        used.add(starter.title);
      } else {
        if (starter) used.add(starter.title); // "다른 책 보기"를 눌렀을 때 같은 입문 책이 또 나오지 않게
        picks.push(...take(s.genre, 1, `${info.label} 입문으로 좋아요`, used));
      }
    }
    return picks;
  }

  const weak = GENRE_INFO[insights.weakGenre];
  const top = GENRE_INFO[insights.topGenre];
  return [
    ...take(insights.weakGenre, 2, `${weak.stat} 스탯 보충 · ${weak.label}`, used),
    ...take(insights.topGenre, 1, `좋아하는 ${top.label}에서 한 권 더`, used),
  ];
}
