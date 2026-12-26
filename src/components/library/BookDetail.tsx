// 이 파일이 하는 일: 책 상세 화면 — 진행률, 읽은 곳 기록, 독서 기록·완독 목표일, 책 메모, 책 관리(수정·삭제)
"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Cover, Empty, MoreLink, RowButton, ScreenHeader, SectionHead, Sheet, Track } from "@/components/ui/kit";
import { BookInfoSheet, DeleteBookSheet, EditBookSheet, STATUS_LABEL, TargetDateSheet, updateBook } from "@/components/library/BookForms";
import { localDateOfInstant } from "@/lib/date";
import { GENRE_INFO } from "@/lib/game/stats";
import { relativeDayLabel } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";
import { friendlyNoteDate } from "@/lib/notes";
import { bookPercent, shortDate, targetText } from "@/lib/reading/progress";
import { noteTags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, ReadingLog, ReadingNote } from "@/types/database";

interface Props {
  book: Book | undefined; // 다른 기기에서 지웠으면 없을 수 있다
  logs: ReadingLog[];
  bookNotes: ReadingNote[];
  today: string;
  onBack: () => void;
  onLog: (book: Book) => void;
  onMemo: (book: Book, startWriting?: boolean) => void;
  onOpenNote: (noteId: string) => void;
  onReadNotes: (bookId: string) => void;
  onOpenStats: () => void;
  onBooksChange: () => void;
  onDeleted: () => void; // 책이 지워진 뒤 (책 목록과 메모를 다시 받는다)
  onToast: (text: string) => void;
}

const FIRST_LOGS = 1;
const FIRST_NOTES = 5;

export function BookDetail(p: Props) {
  const { book, today } = p;
  const [sheet, setSheet] = useState<"menu" | "edit" | "delete" | "target" | "info" | null>(null);
  const [allLogs, setAllLogs] = useState(false);
  const [starting, setStarting] = useState(false);

  const logs = useMemo(
    () =>
      p.logs
        .filter((l) => l.book_id === book?.id)
        .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.created_at < b.created_at ? 1 : -1)),
    [p.logs, book?.id]
  );
  const notes = useMemo(
    () => p.bookNotes.filter((n) => n.book_id === book?.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [p.bookNotes, book?.id]
  );

  if (!book) {
    return (
      <>
        <ScreenHeader title="책 상세" onBack={p.onBack} />
        <Empty action="돌아가기" onAction={p.onBack}>서재에 없는 책이에요</Empty>
      </>
    );
  }

  const info = GENRE_INFO[book.genre];
  const left = book.total_pages - book.read_pages;
  const saved = (message: string) => {
    setSheet(null);
    p.onBooksChange();
    p.onToast(message);
  };

  async function startReading() {
    if (!book || starting) return;
    setStarting(true);
    const ok = await updateBook(book.id, { status: "reading" }).catch(() => false);
    setStarting(false);
    if (ok) p.onBooksChange();
    else p.onToast("바꾸지 못했어요. 인터넷 연결을 확인해 주세요");
  }

  return (
    <>
      <ScreenHeader title="책 상세" onBack={p.onBack}>
        <button type="button" onClick={() => setSheet("menu")} aria-label="책 관리" className="bq-icon -mr-2.5">
          <Icon name="more" />
        </button>
      </ScreenHeader>

      <div className="flex items-center gap-[22px] pt-2">
        <Cover url={book.cover_url} width={94} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted">{info.label} · {info.stat}</p>
          <h2 className="my-1.5 text-[27px] leading-[1.3] tracking-[-0.055em]">{book.title}</h2>
          <p className="text-muted">{book.author}</p>
        </div>
      </div>

      <div className="mb-3 mt-6 flex items-end justify-between gap-3">
        <p className="bq-big !text-[56px]">{bookPercent(book)}<i>%</i></p>
        <p className="pb-1.5 font-semibold">{book.read_pages} <span className="text-muted">/ {book.total_pages}쪽</span></p>
      </div>
      <Track percent={bookPercent(book)} />

      <div className="mt-6 flex gap-2.5">
        {book.status === "wishlist" ? (
          <button type="button" onClick={startReading} disabled={starting} className="bq-btn flex-1">
            <Icon name="plus" size={19} />
            읽기 시작
          </button>
        ) : (
          // 완독한 책에는 기록하지 않는다 — 전체 쪽수를 늘리면 완독 보너스를 또 받게 된다. 더 읽으려면 상태를 바꾼다
          book.status === "reading" && left > 0 && (
            <button type="button" onClick={() => p.onLog(book)} className="bq-btn flex-1">
              <Icon name="plus" size={19} />
              읽은 곳 기록
            </button>
          )
        )}
        <button type="button" onClick={() => p.onMemo(book, true)} className="bq-outline flex-1">
          <Icon name="record" size={18} />
          메모 쓰기
        </button>
      </div>

      <section className="mt-6 border-t border-line">
        <SectionHead title="독서 기록">
          <MoreLink onClick={p.onOpenStats}>통계</MoreLink>
        </SectionHead>
        {logs.length === 0 && <p className="pb-4 text-muted">아직 기록이 없어요</p>}
        <ul>
          {(allLogs ? logs : logs.slice(0, FIRST_LOGS)).map((l) => (
            <li key={l.id} className="flex min-h-[56px] items-center justify-between gap-3 border-b border-hair py-2 last:border-0">
              <b>{relativeDayLabel(l.date, today)}</b>
              <span className="flex-none text-right">
                {l.pages_read}쪽 <span className="ml-1 text-[13px] text-muted">{l.from_page - 1} → {l.to_page}쪽</span>
              </span>
            </li>
          ))}
        </ul>
        {logs.length > FIRST_LOGS && !allLogs && (
          <button type="button" onClick={() => setAllLogs(true)} className="bq-link w-full justify-center">
            기록 {logs.length}개 모두 보기
          </button>
        )}
        {book.status === "complete" ? (
          <p className="border-t border-hair py-4">
            <b>{book.completed_at ? `${shortDate(localDateOfInstant(book.completed_at), today)}에 완독했어요` : "완독한 책이에요"}</b>
          </p>
        ) : (
          <div className="border-t border-hair">
            <RowButton
              onClick={() => setSheet("target")}
              title="완독 목표일"
              sub={book.target_date ? targetText(book.target_date, left, today) : "목표일을 정하면 하루에 읽을 쪽수를 알려 드려요"}
            />
          </div>
        )}
      </section>

      <section className="border-t border-line">
        <SectionHead title="책 메모" count={notes.length}>
          {notes.length > 1 && <MoreLink onClick={() => p.onReadNotes(book.id)}>이어 읽기</MoreLink>}
        </SectionHead>
        {notes.length === 0 && (
          <Empty action="메모 쓰기" onAction={() => p.onMemo(book, true)}>기억에 남는 문장을 적어 보세요</Empty>
        )}
        {notes.slice(0, FIRST_NOTES).map((n) => {
          const tags = noteTags(n);
          return (
            <button key={n.id} type="button" onClick={() => p.onOpenNote(n.id)} className="block w-full border-b border-hair py-[18px] text-left last:border-0">
              <span className="flex justify-between gap-3 text-[13px] text-muted">
                <span>{positionLabel(n) ?? "위치 없음"}</span>
                <span>{[n.photos?.length && `사진 ${n.photos.length}`, friendlyNoteDate(n.created_at)].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="mt-1.5 line-clamp-4 whitespace-pre-line text-base leading-[1.75]">{plainNoteText(n.content)}</span>
              {tags.length > 0 && <span className="mt-1.5 block text-sm text-accent">{tags.map((t) => `#${t}`).join("  ")}</span>}
            </button>
          );
        })}
        {notes.length > 0 && (
          <button type="button" onClick={() => p.onMemo(book)} className="bq-link w-full justify-center">
            메모 {notes.length}개 모두 보기
          </button>
        )}
      </section>

      <div className="border-t border-line">
        <RowButton onClick={() => setSheet("info")} title="도서 정보" sub={[book.publisher, STATUS_LABEL[book.status]].filter(Boolean).join(" · ")} />
      </div>

      {sheet === "menu" && (
        <Sheet title="책 관리" onClose={() => setSheet(null)}>
          <RowButton icon="record" title="정보 수정" sub="제목·쪽수·장르·상태" onClick={() => setSheet("edit")} />
          {book.status !== "complete" && <RowButton icon="target" title="완독 목표일" onClick={() => setSheet("target")} />}
          <RowButton icon="info" title="도서 정보" onClick={() => setSheet("info")} />
          <RowButton icon="trash" title={<span className="text-danger">책 지우기</span>} onClick={() => setSheet("delete")} />
        </Sheet>
      )}
      {sheet === "edit" && <EditBookSheet book={book} onClose={() => setSheet(null)} onSaved={() => saved("책 정보를 고쳤어요")} />}
      {sheet === "target" && <TargetDateSheet book={book} today={today} onClose={() => setSheet(null)} onSaved={() => saved("완독 목표일을 저장했어요")} />}
      {sheet === "info" && <BookInfoSheet book={book} today={today} onClose={() => setSheet(null)} />}
      {sheet === "delete" && (
        <DeleteBookSheet
          book={book}
          memoCount={notes.length}
          onClose={() => setSheet(null)}
          onDeleted={() => {
            setSheet(null);
            p.onDeleted();
            p.onToast("책을 지웠어요");
            p.onBack();
          }}
        />
      )}
    </>
  );
}
