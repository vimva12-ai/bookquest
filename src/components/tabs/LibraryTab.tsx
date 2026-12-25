// 이 파일이 하는 일: 서재 탭 — 책 목록(검색·상태별 보기·정렬)과 책 추가. 책을 누르면 책 상세로 간다
"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Cover, Empty, ScreenHeader, Tabs, Track } from "@/components/ui/kit";
import { AddBookSheet } from "@/components/library/AddBookSheet";
import { updateBook } from "@/components/library/BookForms";
import { localDateOfInstant } from "@/lib/date";
import { bookPercent, byRecent, lastLogByBook, shortDate, todayGoal } from "@/lib/reading/progress";
import type { Book, BookStatus, ReadingLog } from "@/types/database";

interface Props {
  books: Book[];
  logs: ReadingLog[];
  today: string;
  userId: string;
  onOpenBook: (bookId: string) => void;
  onBooksChange: () => void;
  onToast: (text: string) => void;
}

type Filter = BookStatus | "all";

const FILTERS = [
  { id: "reading", label: "읽는 중" },
  { id: "wishlist", label: "읽을 책" },
  { id: "complete", label: "완독" },
  { id: "all", label: "전체" },
] as const;

const SORTS = [
  { id: "recent", label: "최근 읽은 순" },
  { id: "target", label: "목표일 순" },
  { id: "progress", label: "진행률 순" },
  { id: "title", label: "제목순" },
] as const;
type Sort = (typeof SORTS)[number]["id"];

const fold = (text: string) => text.toLowerCase().replace(/\s+/g, "");

export function LibraryTab({ books, logs, today, userId, onOpenBook, onBooksChange, onToast }: Props) {
  const [filter, setFilter] = useState<Filter>("reading");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [showDone, setShowDone] = useState(false); // "전체"에서 완독 책은 처음에 숨긴다
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);

  const lastLogs = useMemo(() => lastLogByBook(logs), [logs]);
  const todayPages = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of logs) if (l.date === today && l.book_id) map.set(l.book_id, (map.get(l.book_id) ?? 0) + l.pages_read);
    return map;
  }, [logs, today]);

  const doneCount = books.filter((b) => b.status === "complete").length;
  const q = fold(query);
  // 검색할 때는 완독 책도 숨기지 않는다 (있는 책이 "없다"고 나오지 않게)
  const hideDone = filter === "all" && !showDone && !q;

  const list = useMemo(() => {
    const recent = byRecent(lastLogs);
    const compare: Record<Sort, (a: Book, b: Book) => number> = {
      recent,
      target: (a, b) => (a.target_date ?? "9999").localeCompare(b.target_date ?? "9999") || recent(a, b),
      progress: (a, b) => bookPercent(b) - bookPercent(a) || recent(a, b),
      title: (a, b) => a.title.localeCompare(b.title, "ko"),
    };
    return books
      .filter((b) => filter === "all" || b.status === filter)
      .filter((b) => !(hideDone && b.status === "complete"))
      .filter((b) => !q || fold(b.title + b.author).includes(q))
      .sort((a, b) => Number(a.status === "complete") - Number(b.status === "complete") || compare[sort](a, b));
  }, [books, lastLogs, filter, hideDone, q, sort]);

  // 다른 상태에 있는 책을 찾는 중일 수 있다 → 전체에서 찾기로 안내
  const elsewhere = q && filter !== "all" ? books.filter((b) => fold(b.title + b.author).includes(q)).length : 0;

  async function startReading(book: Book) {
    if (starting) return;
    setStarting(book.id);
    const ok = await updateBook(book.id, { status: "reading" }).catch(() => false);
    setStarting(null);
    if (ok) {
      onBooksChange();
      onToast(`${book.title} 읽기를 시작했어요`);
    } else onToast("바꾸지 못했어요. 인터넷 연결을 확인해 주세요");
  }

  return (
    <>
      <ScreenHeader title="서재">
        <button type="button" onClick={() => setAdding(true)} className="bq-link !text-[15px] !text-accent">
          <Icon name="plus" size={19} />
          책 추가
        </button>
      </ScreenHeader>

      <label className="bq-search">
        <Icon name="search" size={20} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="제목이나 저자로 검색" aria-label="서재에서 검색" />
      </label>
      <Tabs className="mt-4" label="책 상태" options={FILTERS} value={filter} onChange={setFilter} />

      <div className="flex min-h-[56px] items-center justify-between gap-2.5 pt-1">
        <b>{list.length}권</b>
        <label className="bq-link">
          <Icon name="sort" size={17} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="정렬" className="min-h-11 appearance-none bg-transparent font-semibold">
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
      </div>

      {list.map((book) => {
        const goal = todayGoal(book, todayPages.get(book.id) ?? 0, today);
        const read = todayPages.get(book.id) ?? 0;
        return (
          <div key={book.id} className="flex items-center gap-3 border-b border-hair last:border-0">
            <button type="button" onClick={() => onOpenBook(book.id)} className="flex min-w-0 flex-1 items-center gap-4 py-[17px] text-left max-[375px]:gap-3">
              <Cover url={book.cover_url} width={55} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[17px] font-semibold leading-[1.4]">{book.title}</span>
                <span className="line-clamp-1 text-[13px] text-muted">{book.author}</span>
                {book.status === "reading" && (
                  <span className="mt-1 flex items-center gap-2 text-[13px] text-muted">
                    <span className="flex-none">{book.read_pages} / {book.total_pages}쪽</span>
                    <Track percent={bookPercent(book)} className="w-[55px]" />
                  </span>
                )}
                {goal !== null && (
                  <span className="block text-[13px] text-muted">
                    {read >= goal ? "오늘 목표 달성" : `오늘 ${read}/${goal}쪽 · ${shortDate(book.target_date!, today)}까지`}
                  </span>
                )}
                {book.status === "reading" && book.target_date && book.target_date < today && (
                  <span className="block text-[13px] text-muted">완독 목표일이 지났어요</span>
                )}
                {book.status === "complete" && (
                  <span className="block text-[13px] text-muted">
                    {book.completed_at ? `${shortDate(localDateOfInstant(book.completed_at), today)} 완독` : "완독"}
                  </span>
                )}
                {book.status === "wishlist" && <span className="block text-[13px] text-muted">{book.total_pages}쪽</span>}
              </span>
              {book.status === "reading" && <span className="flex-none font-semibold text-accent">{bookPercent(book)}%</span>}
              {book.status === "complete" && <Icon name="check" size={20} className="text-accent" />}
            </button>
            {book.status === "wishlist" && (
              <button type="button" onClick={() => startReading(book)} disabled={starting !== null} className="bq-outline bq-sm flex-none">
                읽기 시작
              </button>
            )}
          </div>
        );
      })}

      {list.length === 0 && (
        <ListEmpty
          filter={filter}
          query={query.trim()}
          total={books.length}
          elsewhere={elsewhere}
          onAll={() => setFilter("all")}
          onClear={() => setQuery("")}
          onAdd={() => setAdding(true)}
        />
      )}

      {filter === "all" && !q && doneCount > 0 && (
        <button type="button" onClick={() => setShowDone((v) => !v)} aria-pressed={showDone} className="bq-link mt-2 w-full justify-center">
          {showDone ? "완독한 책 숨기기" : `완독한 책 ${doneCount}권 보기`}
        </button>
      )}

      {adding && (
        <AddBookSheet
          userId={userId}
          today={today}
          onClose={() => setAdding(false)}
          onAdded={(message) => {
            setAdding(false);
            onBooksChange();
            onToast(message);
          }}
        />
      )}
    </>
  );
}

function ListEmpty(p: { filter: Filter; query: string; total: number; elsewhere: number; onAll: () => void; onClear: () => void; onAdd: () => void }) {
  if (p.total === 0) return <Empty action="첫 책 넣기" onAction={p.onAdd}>읽고 있는 책을 서재에 넣어 보세요</Empty>;
  if (p.query) {
    return p.elsewhere > 0 ? (
      <Empty action="전체에서 보기" onAction={p.onAll}>다른 상태의 책 중에 {p.elsewhere}권이 있어요</Empty>
    ) : (
      <Empty action="검색어 지우기" onAction={p.onClear}>&ldquo;{p.query}&rdquo;에 맞는 책이 없어요</Empty>
    );
  }
  if (p.filter === "complete") return <Empty>완독한 책이 여기에 모여요</Empty>;
  if (p.filter === "wishlist") return <Empty action="책 추가하기" onAction={p.onAdd}>다음에 읽고 싶은 책을 담아 두세요</Empty>;
  return <Empty action="책 추가하기" onAction={p.onAdd}>지금 읽는 중인 책이 없어요</Empty>;
}
