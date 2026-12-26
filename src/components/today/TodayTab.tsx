// 이 파일이 하는 일: 첫 화면 "오늘" — 오늘 읽은 쪽수와 이번 주 막대, 읽는 중인 책(바로 기록), 오늘의 기록, 오늘의 성장(퀘스트)
// 서버가 먼저 그리는 화면이라 날짜는 today prop만 쓴다 (렌더 중에 new Date()를 부르지 않는다 — CLAUDE.md "날짜 처리 규칙")
"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { BookMark, Icon, type IconName } from "@/components/ui/Icon";
import { Cover, Empty, MoreLink, RowButton, SectionHead, Track } from "@/components/ui/kit";
import { QuestList } from "@/components/adventure/QuestList";
import { NO_BOOK_SLOT, SHARED_SLOT, hasDraft } from "@/components/notes/memo-draft";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useDateOfInstant } from "@/components/record/useToday";
import { daysBetween, parseLocalDate, weekStartOf } from "@/lib/date";
import { addDaysStr, emptyJournalText } from "@/lib/journal";
import { noteWriter, sourceAppLabel } from "@/lib/notes";
import { positionLabel } from "@/lib/memo-position";
import { bookPercent, byRecent, lastLogByBook, todayGoal } from "@/lib/reading/progress";
import { randomPastNote } from "@/lib/record/timeline";
import { plainNoteText } from "@/lib/wikilinks";
import type { QuestSet } from "@/lib/game/quests";
import type { Book, ReadingLog, ReadingNote, UserProfile } from "@/types/database";

interface Props {
  active: boolean; // 지금 보이는 화면인지 (다른 화면에서 돌아오면 오늘의 일기를 다시 읽는다)
  userId: string;
  books: Book[];
  logs: ReadingLog[];
  logsComplete: boolean; // 기록을 전부 받았는지 — 쉬고 있는 책은 전부 받은 뒤에만 고른다
  bookNotes: ReadingNote[]; // 책 메모
  profile: UserProfile;
  streak: number; // 지금 이어지는 연속 독서 일수
  quests: QuestSet;
  today: string;
  onOpenBook: (bookId: string) => void;
  onLog: (book: Book) => void;
  onMemo: (book: Book, startWriting?: boolean) => void;
  onQuickMemo: (slot: string) => void; // 책 없이 바로 쓰는 메모 (slot = 임시 저장 칸)
  onOpenNote: (noteId: string) => void;
  onOpenLibrary: () => void;
  onOpenRecord: (view: "journal" | "timeline" | "review") => void;
  onOpenStats: () => void;
  onOpenAdventure: () => void;
  onOpenShop: () => void;
  onOpenSettings: () => void;
}

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const READING_ROWS = 4; // 첫 화면에 보이는 읽는 중인 책 수
const RESTING_DAYS = 7; // 이만큼 읽지 않은 책은 "다시 펼쳐 볼 책"에 나온다

export function TodayTab(p: Props) {
  const { books, logs, today, bookNotes, onOpenBook } = p;
  const [picked, setPicked] = useState<string | null>(null); // 막대에서 고른 날 (null = 오늘)
  const dateOf = useDateOfInstant();
  const extra = useTodayNotes(p.userId, today, p.active);

  // 날짜별·오늘 책별 쪽수
  const { pagesByDate, todayByBook } = useMemo(() => {
    const pagesByDate = new Map<string, number>();
    const todayByBook = new Map<string, number>();
    for (const l of logs) {
      pagesByDate.set(l.date, (pagesByDate.get(l.date) ?? 0) + l.pages_read);
      if (l.date === today && l.book_id) todayByBook.set(l.book_id, (todayByBook.get(l.book_id) ?? 0) + l.pages_read);
    }
    return { pagesByDate, todayByBook };
  }, [logs, today]);
  const lastLogs = useMemo(() => lastLogByBook(logs), [logs]);
  const reading = useMemo(() => books.filter((b) => b.status === "reading").sort(byRecent(lastLogs)), [books, lastLogs]);

  const monday = weekStartOf(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDaysStr(monday, i);
    return { date, pages: pagesByDate.get(date) ?? 0, future: date > today };
  });
  // 고른 날이 이번 주가 아니면(주가 바뀌었으면) 오늘로 본다
  const day = picked && week.some((d) => d.date === picked) ? picked : today;
  const dayPages = pagesByDate.get(day) ?? 0;
  const yesterdayPages = pagesByDate.get(addDaysStr(today, -1)) ?? 0;
  const weekPages = week.reduce((sum, d) => sum + d.pages, 0);
  const diff = dayPages - yesterdayPages;

  const compare =
    day !== today
      ? `${dateText(day)} · 이번 주 ${weekPages}쪽`
      : dayPages === 0
        ? yesterdayPages > 0
          ? `어제는 ${yesterdayPages}쪽을 읽었어요`
          : "한 쪽부터 가볍게 시작해 보세요"
        : diff === 0
          ? "어제와 같은 쪽수를 읽었어요"
          : `어제보다 ${Math.abs(diff)}쪽 ${diff > 0 ? "더" : "적게"} 읽었어요`;

  // 7일 넘게 쉬고 있는 읽는 중인 책 (예전에는 앱을 열 때 팝업으로 떴다)
  const resting = useMemo(() => {
    if (!p.logsComplete) return [];
    return reading
      .map((book) => ({ book, days: daysBetween(lastLogs.get(book.id)?.date ?? dateOf(book.created_at), today) }))
      .filter((r) => r.days > RESTING_DAYS)
      .slice(0, 2);
  }, [p.logsComplete, reading, lastLogs, today, dateOf]);
  const pastNote = useMemo(() => randomPastNote(bookNotes, today), [bookNotes, today]);
  const titleOf = (id: string | null) => books.find((b) => b.id === id)?.title ?? "책";

  const todayDate = parseLocalDate(today);

  return (
    <>
      <header className="flex min-h-[76px] items-center justify-between gap-1.5">
        <button type="button" onClick={() => p.onOpenRecord("journal")} className="flex min-h-11 min-w-0 items-center gap-2">
          <BookMark />
          <h1 className="text-[23px] leading-tight tracking-[-0.055em] max-[375px]:text-[21px]">
            {todayDate.getMonth() + 1}월 {todayDate.getDate()}일{" "}
            <span className="text-[15px] font-normal text-muted">{DOW[todayDate.getDay()]}요일</span>
          </h1>
          <span className="sr-only">일기 열기</span>
        </button>
        <div className="flex flex-none items-center gap-0.5">
          <button type="button" onClick={p.onOpenShop} className="flex min-h-11 items-center gap-1 px-1 font-semibold text-gold">
            <Icon name="coin" size={18} />
            {/* 숫자 표기를 고정한다 — 서버와 브라우저의 언어 설정이 달라도 같은 글자가 나오게 */}
            <span>{p.profile.gold.toLocaleString("en-US")} G</span>
            <span className="sr-only">상점 열기</span>
          </button>
          <button type="button" onClick={p.onOpenSettings} aria-label="설정" className="bq-icon -mr-2.5">
            <Icon name="settings" />
          </button>
        </div>
      </header>

      {/* 오늘의 쪽수 + 이번 주 */}
      <section className="pb-[18px] pt-2">
        <div className="flex items-center justify-between gap-2.5">
          <button type="button" onClick={p.onOpenStats} className="bq-big flex min-h-11 items-baseline gap-px !text-[66px] !leading-[1.05]">
            {dayPages}
            <i>쪽</i>
            <Icon name="right" size={18} className="ml-1 self-center text-muted" />
            <span className="sr-only">독서 통계 열기</span>
          </button>
          <span className="flex items-center gap-1 font-semibold">
            <Icon name="fire" size={22} className={p.streak > 0 ? "text-accent" : "text-muted"} />
            {p.streak > 0 ? `${p.streak}일 연속` : p.logs.length > 0 ? "오늘부터 다시" : "오늘부터 시작"}
          </span>
        </div>
        <p className="mt-1.5 min-h-[21px] text-sm text-muted" aria-live="polite">{compare}</p>
        <WeekBars days={week} selected={day} onSelect={setPicked} />
      </section>

      <QuickMemoRows userId={p.userId} onOpen={p.onQuickMemo} />

      {/* 읽는 중 */}
      <section className="border-t-2 border-ink">
        <SectionHead title="읽는 중" count={reading.length > 0 ? `${reading.length}권` : undefined}>
          <MoreLink onClick={p.onOpenLibrary}>서재</MoreLink>
        </SectionHead>
        {reading.length === 0 && (
          <Empty action={p.books.length ? "서재 열기" : "서재에서 책 넣기"} onAction={p.onOpenLibrary}>
            {p.books.length ? "다음에 읽을 책을 골라 보세요" : "읽고 있는 책을 넣으면 여기에서 바로 기록할 수 있어요"}
          </Empty>
        )}
        {reading.slice(0, READING_ROWS).map((book) => (
          <ReadingRow
            key={book.id}
            book={book}
            todayPages={todayByBook.get(book.id) ?? 0}
            today={today}
            onOpen={() => onOpenBook(book.id)}
            onLog={() => p.onLog(book)}
            onMemo={() => p.onMemo(book, true)}
          />
        ))}
        {reading.length > READING_ROWS && (
          <button type="button" onClick={p.onOpenLibrary} className="bq-link w-full justify-center">
            {reading.length - READING_ROWS}권 더 보기
          </button>
        )}
      </section>

      <TodayEvents {...p} notes={extra} todayByBook={todayByBook} titleOf={titleOf} />

      <div className="flex gap-2.5">
        <button type="button" onClick={() => p.onOpenRecord("journal")} className="bq-outline flex-1">
          <Icon name="record" size={19} />
          {extra.some((n) => n.source === "journal") ? "일기 보기" : "일기 쓰기"}
        </button>
        <button type="button" onClick={() => p.onOpenRecord("review")} className="bq-outline flex-1">
          주간 회고
          <Icon name="right" size={16} />
        </button>
      </div>

      <section className="mt-6 border-t border-line">
        <SectionHead title="오늘의 성장">
          <MoreLink onClick={p.onOpenAdventure} label="모험 열기">Lv. {p.profile.level}</MoreLink>
        </SectionHead>
        <QuestList quests={p.quests} />
      </section>

      {(resting.length > 0 || pastNote) && (
        <section className="mt-3 border-t border-line">
          <SectionHead title="다시 펼쳐 보기" />
          {resting.map(({ book, days }) => (
            <RowButton key={book.id} onClick={() => onOpenBook(book.id)} title={book.title} sub={`${days}일 전에 ${book.read_pages}쪽까지 읽었어요`} />
          ))}
          {pastNote && (
            <RowButton
              onClick={() => p.onOpenNote(pastNote.id)}
              title={<span className="line-clamp-2 font-normal leading-[1.65]">{plainNoteText(pastNote.content)}</span>}
              sub={`${titleOf(pastNote.book_id)} · ${daysBetween(dateOf(pastNote.created_at), today)}일 전의 메모`}
            />
          )}
        </section>
      )}
    </>
  );
}

/* ─── 빠른 메모 (쓰다 만 글이 있으면 이어 쓰기) ─────────── */
// 다른 탭에서 쓴 초안은 storage 이벤트로 안다 (이 탭에서 쓴 것은 메모 창이 닫힐 때 이 화면이 다시 그려지며 읽는다)
const onOtherTab = (changed: () => void) => {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
};

function QuickMemoRows({ userId, onOpen }: { userId: string; onOpen: (slot: string) => void }) {
  // 임시 저장은 이 기기에만 있어서 서버가 그린 화면에서는 늘 "없음"으로 시작한다. 메모 창이 닫히면 이 화면도 다시 그려져 새로 읽는다
  const memo = useSyncExternalStore(onOtherTab, () => hasDraft(userId, NO_BOOK_SLOT), () => false);
  const shared = useSyncExternalStore(onOtherTab, () => hasDraft(userId, SHARED_SLOT), () => false);
  return (
    <div className="border-t border-hair">
      {shared && <QuickRow draft onClick={() => onOpen(SHARED_SLOT)}>공유받은 글 이어 쓰기</QuickRow>}
      <QuickRow draft={memo} onClick={() => onOpen(NO_BOOK_SLOT)}>
        {memo ? "쓰던 메모 이어 쓰기" : "떠오른 생각을 적어 두세요"}
      </QuickRow>
    </div>
  );
}

function QuickRow({ draft, onClick, children }: { draft: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[54px] w-full items-center gap-3 border-b border-hair text-left last:border-b-0">
      <Icon name="record" size={19} className="text-accent" />
      <span className={`min-w-0 flex-1 text-[15px] ${draft ? "font-semibold" : "text-muted"}`}>{children}</span>
      {draft && <span className="flex-none text-[12px] text-muted">임시 저장</span>}
    </button>
  );
}

function dateText(date: string): string {
  const d = parseLocalDate(date);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`;
}

/* ─── 이번 주 막대 (누르면 그날 쪽수가 위 큰 숫자에) ─────── */
const BAR_MAX = 57;

function WeekBars({ days, selected, onSelect }: { days: { date: string; pages: number; future: boolean }[]; selected: string; onSelect: (date: string) => void }) {
  const peak = Math.max(1, ...days.map((d) => d.pages));
  return (
    <div className="relative mt-[21px] flex h-[110px]">
      <span aria-hidden className="absolute inset-x-0 bottom-7 border-b border-line" />
      {days.map((d) => {
        const on = d.date === selected;
        const label = DOW[parseLocalDate(d.date).getDay()];
        return (
          <button
            key={d.date}
            type="button"
            disabled={d.future}
            aria-pressed={on}
            aria-label={`${label}요일 ${d.pages}쪽`}
            onClick={() => onSelect(d.date)}
            className={`relative flex min-w-0 flex-1 flex-col items-center justify-end text-[13px] ${on ? "font-semibold text-accent" : "text-muted"}`}
          >
            {!d.future && d.pages > 0 && d.pages}
            <i
              className={`mt-1 w-[48%] rounded-t-[2px] ${on ? "bg-accent" : "bg-bar"} ${d.future ? "opacity-0" : ""}`}
              style={{ height: Math.max(2, (d.pages / peak) * BAR_MAX) }}
            />
            <span className={`flex h-7 items-center px-[3px] ${on ? "border-b-2 border-current" : ""}`}>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ─── 읽는 중인 책 한 줄 ───────────────────────────────── */
function ReadingRow({ book, todayPages, today, onOpen, onLog, onMemo }: { book: Book; todayPages: number; today: string; onOpen: () => void; onLog: () => void; onMemo: () => void }) {
  const goal = todayGoal(book, todayPages, today);
  return (
    <div className="flex min-h-[79px] items-center gap-2 border-b border-hair last:border-0">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left max-[375px]:gap-2">
        <Cover url={book.cover_url} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[17px] font-semibold leading-[1.35] tracking-[-0.045em] max-[375px]:text-base">{book.title}</span>
          <span className="mt-1.5 flex items-center gap-2 text-[13px] font-semibold text-muted">
            <span className="flex-none">{book.read_pages}쪽</span>
            <Track percent={bookPercent(book)} className="max-w-[74px] flex-1" />
          </span>
          {goal !== null && (
            <span className="mt-0.5 block text-[13px] text-muted">
              {todayPages >= goal ? "오늘 목표 달성" : `오늘 ${todayPages}/${goal}쪽`}
            </span>
          )}
        </span>
      </button>
      <button type="button" onClick={onLog} aria-label={`${book.title} 쪽수 기록`} className="bq-btn bq-sm flex-none max-[375px]:!px-2">
        <Icon name="plus" size={16} />
        기록
      </button>
      <button type="button" onClick={onMemo} aria-label={`${book.title} 메모 쓰기`} className="bq-icon rounded border border-line">
        <Icon name="record" size={20} />
      </button>
    </div>
  );
}

/* ─── 오늘의 기록 ──────────────────────────────────────── */
interface TodayEvent {
  key: string;
  icon: IconName;
  title: string;
  text?: string;
  at?: string;
  onClick: () => void;
}

function TodayEvents(p: Props & { notes: ReadingNote[]; todayByBook: Map<string, number>; titleOf: (id: string | null) => string }) {
  const { books, bookNotes, notes, today, todayByBook, titleOf } = p;
  const dateOf = useDateOfInstant();
  const events: TodayEvent[] = [];

  for (const [bookId, pages] of todayByBook) {
    const book = books.find((b) => b.id === bookId);
    if (!book || pages <= 0) continue;
    const done = book.status === "complete" && book.completed_at !== null && dateOf(book.completed_at) === today;
    events.push({
      key: `r-${bookId}`,
      icon: done ? "trophy" : "book",
      title: done ? `${book.title} 완독` : `${book.title} ${pages}쪽`,
      text: done ? `오늘 ${pages}쪽을 읽고 마쳤어요` : `${book.read_pages}쪽까지 읽었어요`,
      onClick: () => p.onOpenBook(bookId),
    });
  }
  const journal = notes.find((n) => n.source === "journal");
  if (journal) events.push({ key: "journal", icon: "record", title: "오늘의 일기", text: plainNoteText(journal.content).trim() || emptyJournalText(journal), onClick: () => p.onOpenRecord("journal") });

  const memos = [...bookNotes.filter((n) => dateOf(n.created_at) === today), ...notes.filter((n) => n.source === "external")].sort((a, b) =>
    a.created_at < b.created_at ? 1 : -1
  );
  for (const n of memos.slice(0, 3)) {
    events.push({
      key: n.id,
      icon: "notes",
      title: n.book_id ? `${titleOf(n.book_id)} 메모` : noteWriter(n) === "me" ? "메모" : `${sourceAppLabel(n.source_app)} 메모`,
      text: plainNoteText(n.content),
      at: [positionLabel(n), n.photos?.length && `사진 ${n.photos.length}`].filter(Boolean).join(" · ") || undefined,
      onClick: () => p.onOpenNote(n.id),
    });
  }

  return (
    <section className="mt-4 border-t border-line pb-1">
      <SectionHead title="오늘의 기록">
        <MoreLink onClick={() => p.onOpenRecord("timeline")}>전체 보기</MoreLink>
      </SectionHead>
      {events.length === 0 ? (
        <p className="pb-6 pt-1 text-muted">읽은 곳이나 메모를 남기면 여기에 모여요.</p>
      ) : (
        <div className="pt-1">
          {events.map((e) => (
            <EventRow key={e.key} icon={e.icon} title={e.title} at={e.at} onClick={e.onClick}>
              {e.text}
            </EventRow>
          ))}
        </div>
      )}
    </section>
  );
}

function EventRow({ icon, title, at, children, onClick }: { icon: IconName; title: string; at?: string; children?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="bq-event">
      <span className="grid h-6 w-[23px] flex-none place-items-center text-accent">
        <Icon name={icon} size={19} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2.5">
          <b className="min-w-0">{title}</b>
          {at && <span className="flex-none text-[13px] text-muted">{at}</span>}
        </span>
        {children && <span className="mt-1 line-clamp-2 text-muted leading-[1.65]">{children}</span>}
      </span>
    </button>
  );
}

/* ─── 오늘 쓴 일기·외부 메모 (책 메모는 AppShell이 준다) ── */
function useTodayNotes(userId: string, today: string, active: boolean): ReadingNote[] {
  const [notes, setNotes] = useState<ReadingNote[]>([]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = async () => {
      const { data, error } = await getSupabaseBrowserClient()
        .from("reading_notes")
        .select("*")
        .eq("user_id", userId)
        .or(
          `and(source.eq.journal,record_date.eq.${today}),and(source.eq.external,created_at.gte.${parseLocalDate(today).toISOString()})`
        )
        .order("created_at", { ascending: false })
        .limit(20);
      if (!cancelled && !error && data) setNotes(data as ReadingNote[]);
    };
    load();
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, today, active]);
  return notes;
}
