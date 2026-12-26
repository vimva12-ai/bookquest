// 이 파일이 하는 일: "연결해서 읽기" — 태그를 여러 개 골라 그 메모들을 시간순으로 한 줄로 이어 읽는다 (보기 전용)
// - bookId를 주면 태그 대신 그 책 한 권의 메모를 모두 이어 읽는다 (연결 지도의 책 별·책 상세에서 연다. 태그 고르기는 숨김)
//   이때는 쓴 날짜순(기본) / 쪽수순을 고를 수 있다
// - 책 메모·외부 메모·일기를 함께, 글 전체를 보여 준다. 메모를 누르면 메모 상세(NoteDetailModal)
// - 태그가 2개 이상이면 "하나라도 있는 메모 / 모두 있는 메모"를 고를 수 있다
// - 고르기·정렬은 src/lib/tag-thread.ts. DB에 저장하지 않고 화면에서 계산한다
// - 아래 버튼 두 개로 지금 읽는 메모를 글로 공유한다: "메모 모아서 공유"(원문을 하나씩 구분, ThreadMemosModal) /
//   "요약해서 공유"(AI 요약, ThreadSummaryModal)
// - 노트 탭, 태그 검색 결과, 연결 지도의 태그 별자리에서 연다. 메모 상세(z 55) 아래 → z 50
"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { PhotoGallery } from "@/components/notes/NotePhotos";
import { NoteText } from "@/components/notes/NoteText";
import { SheetFooter } from "@/components/notes/SheetFooter";
import { TagChips } from "@/components/notes/TagChips";
import { ThreadMemosModal } from "@/components/notes/ThreadMemosModal";
import { ThreadSummaryModal } from "@/components/notes/ThreadSummaryModal";
import { noteBookTag, noteTitle } from "@/components/notes/note-title";
import { Icon } from "@/components/ui/Icon";
import { Empty, Segment, Sheet } from "@/components/ui/kit";
import { dayLabel, moodInfo, noteDate, noteKind } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";
import { buildBookPlaces, buildBookThread, buildTagThread, threadGapLabel, type ThreadMode, type ThreadOrder } from "@/lib/tag-thread";
import { bodyOf } from "@/lib/rich-text";
import { noteTags, topTags } from "@/lib/tags";
import type { ReadingNote } from "@/types/database";

interface Props {
  notes: ReadingNote[];
  refIndex: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  initialTags: string[]; // 비어 있으면 태그 고르기부터 보여 준다
  bookId?: string; // 있으면 이 책의 메모만 (initialTags는 쓰지 않는다)
  bookPages?: number; // 그 책의 전체 쪽수 (쪽수와 퍼센트가 섞인 메모를 줄 세울 때)
  onOpen: (noteId: string) => void; // 메모 상세 열기
  onClose: () => void;
}

const MODES: { id: ThreadMode; label: string }[] = [
  { id: "any", label: "하나라도 있는 메모" },
  { id: "all", label: "모두 있는 메모" },
];

const SORTS = [
  { id: "date", label: "쓴 날짜순" },
  { id: "page", label: "쪽수순" },
] as const;

export function TagThreadModal({ notes, refIndex, bookTitleById, initialTags, bookId, bookPages, onOpen, onClose }: Props) {
  const [selected, setSelected] = useState<string[]>(initialTags);
  const [mode, setMode] = useState<ThreadMode>("any");
  const [order, setOrder] = useState<ThreadOrder>("old");
  const [pageSort, setPageSort] = useState(false);
  const [picking, setPicking] = useState(!bookId && initialTags.length === 0);
  const [sharing, setSharing] = useState<"memos" | "summary" | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // 고른 것이 바뀌면 목록을 처음부터 읽게 창을 맨 위로 올린다
  const toTop = () => topRef.current?.closest('[role="dialog"]')?.scrollTo({ top: 0 });

  const allTags = useMemo(() => topTags(notes, Infinity), [notes]);
  const days = useMemo(
    () => (bookId ? buildBookThread(notes, bookId, order) : buildTagThread(notes, selected, mode, order)),
    [notes, bookId, selected, mode, order]
  );
  const count = days.reduce((sum, d) => sum + d.notes.length, 0);
  const places = useMemo(() => (bookId ? buildBookPlaces(notes, bookId, bookPages ?? 0) : []), [notes, bookId, bookPages]);
  const placed = places.filter((p) => p.label !== null);
  const byPage = pageSort && placed.length > 0;
  const groups = byPage
    ? places.map((p) => ({ key: p.label ?? "none", title: p.label ?? "쪽수 없음", gap: null, notes: p.notes }))
    : days.map((d) => ({ key: d.date, title: dayLabel(d.date), gap: threadGapLabel(d.gapDays, order), notes: d.notes }));
  const range = (byPage ? placed.map((p) => p.label) : groups.map((g) => g.title)) as string[];

  const isSelected = (tag: string) => selected.some((t) => t.toLowerCase() === tag.toLowerCase());

  const closeShare = useCallback(() => setSharing(null), []);
  const ShareModal = sharing === "memos" ? ThreadMemosModal : ThreadSummaryModal;

  function toggleTag(tag: string) {
    const next = isSelected(tag) ? selected.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...selected, tag];
    setSelected(next);
    if (next.length === 0) setPicking(true);
    toTop();
  }

  function changeMode(next: ThreadMode) {
    setMode(next);
    toTop();
  }

  function changeSort(next: boolean) {
    setPageSort(next);
    toTop();
  }

  function flipOrder() {
    setOrder((o) => (o === "old" ? "new" : "old"));
    toTop();
  }

  // 메모 한 줄의 이름: 책 제목·날짜가 이미 위에 있으면 겹치지 않는 것을 보여 준다
  function headingOf(note: ReadingNote): string {
    if (noteKind(note) === "journal") {
      const mood = moodInfo(note.mood);
      return mood ? `일기 · ${mood.label}` : "일기";
    }
    if (byPage) return dayLabel(noteDate(note)); // 위치는 묶음 제목에 있으니 쓴 날짜
    const position = positionLabel(note);
    if (bookId) return position ?? "책 메모"; // 책 제목은 위에 있으니 위치만
    return [noteTitle(note, bookTitleById), position].filter(Boolean).join(" · ");
  }

  return (
    <>
      <Sheet title="연결해서 읽기" variant="full" onClose={onClose}>
        <div ref={topRef} className="flex flex-col gap-3">
          {bookId && <p className="line-clamp-2 break-words text-[17px] font-semibold">{bookTitleById.get(bookId) ?? "삭제된 책"}</p>}

          {/* 고른 태그 + 태그 목록 */}
          {!bookId && (
            <div>
              <div className="flex flex-wrap items-center gap-x-4">
                {selected.map((tag) => (
                  <button
                    key={tag.toLowerCase()}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    aria-label={`#${tag} 빼기`}
                    className="inline-flex min-h-11 items-center gap-1 text-[15px] font-semibold text-accent"
                  >
                    #{tag}
                    <Icon name="close" size={14} />
                  </button>
                ))}
                <button type="button" onClick={() => setPicking((v) => !v)} aria-expanded={picking} className="bq-link">
                  {!picking && <Icon name="plus" size={16} />}
                  {picking ? "태그 목록 접기" : "태그 더하기"}
                </button>
              </div>
              {picking && (
                <div className="max-h-[min(13rem,28dvh)] overflow-y-auto overscroll-contain border-y border-line py-1">
                  {allTags.length === 0 && <p className="py-3 text-[14px] text-muted">아직 태그가 붙은 메모가 없어요</p>}
                  <div className="flex flex-wrap gap-x-4">
                    {allTags.map(({ tag, count: n }) => {
                      const on = isSelected(tag);
                      return (
                        <button
                          key={tag.toLowerCase()}
                          type="button"
                          onClick={() => toggleTag(tag)}
                          aria-pressed={on}
                          className={`inline-flex min-h-11 min-w-11 items-center gap-1 text-[15px] ${on ? "font-semibold text-accent" : ""}`}
                        >
                          #{tag} <span className="text-[13px] font-normal text-muted">{n}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {selected.length >= 2 && <Segment options={MODES} value={mode} onChange={changeMode} label="태그 맞추기" />}

          {/* 책 한 권: 쓴 날짜순 / 쪽수순 (위치를 적은 메모가 있을 때만) */}
          {placed.length > 0 && (
            <Segment options={SORTS} value={byPage ? "page" : "date"} onChange={(id) => changeSort(id === "page")} label="읽는 순서" />
          )}

          {count > 0 && (
            <div className="flex min-h-11 items-center justify-between gap-2">
              <p className="min-w-0 text-[13px] text-muted">
                메모 {count}개 · {range[0]}
                {range.length > 1 && ` → ${range[range.length - 1]}`}
              </p>
              {!byPage && (
                <button type="button" onClick={flipOrder} className="bq-link flex-none">
                  <Icon name="sort" size={17} />
                  {order === "old" ? "오래된 글부터" : "최신 글부터"}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 이어진 메모 */}
        <div className="mt-2 border-t-2 border-ink pt-5">
          {bookId && count === 0 ? (
            <Empty>이 책에 남긴 메모가 없어요</Empty>
          ) : !bookId && selected.length === 0 ? (
            <Empty>
              읽고 싶은 태그를 골라 주세요.
              <br />
              여러 개를 고르면 메모가 한 줄로 이어져요.
            </Empty>
          ) : count === 0 ? (
            selected.length > 1 && mode === "all" ? (
              <Empty action="하나라도 있는 메모 보기" onAction={() => changeMode("any")}>
                고른 태그가 모두 붙은 메모는 없어요
              </Empty>
            ) : (
              <Empty>이 태그가 붙은 메모가 없어요</Empty>
            )
          ) : (
            <ol className="ml-[5px] border-l border-line">
              {groups.map((group) => (
                <li key={group.key} className="pb-6 pl-5 last:pb-0">
                  {group.gap && <p className="pb-5 text-[13px] text-muted">⋯ {group.gap}</p>}
                  <h3 className="relative text-[15px] text-accent">
                    <span
                      aria-hidden
                      className="absolute top-[6px] -left-[26px] size-[11px] rounded-full border-2 border-accent bg-paper"
                    />
                    {group.title}
                  </h3>
                  {group.notes.map((note) => (
                    <article key={note.id} className="border-b border-hair pb-4 last:border-b-0">
                      <div className="flex min-h-11 items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-[13px] text-muted">{headingOf(note)}</span>
                        <button type="button" onClick={() => onOpen(note.id)} className="bq-link flex-none justify-end">
                          자세히
                          <Icon name="right" size={15} />
                        </button>
                      </div>
                      {bodyOf(note).trim() !== "" && (
                        <p
                          onClick={() => onOpen(note.id)}
                          className="cursor-pointer whitespace-pre-wrap break-words text-[16px] leading-[1.8]"
                        >
                          <NoteText content={note.content} refIndex={refIndex} onOpen={onOpen} />
                        </p>
                      )}
                      <PhotoGallery photos={note.photos} className="mt-2.5" />
                      <TagChips
                        bookTag={noteBookTag(note, bookTitleById) || undefined}
                        tags={noteTags(note)}
                        activeTags={selected}
                        className="mt-2.5"
                      />
                    </article>
                  ))}
                </li>
              ))}
            </ol>
          )}
        </div>

        {count > 0 && (
          <SheetFooter>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setSharing("memos")} className="bq-outline">
                메모 모아서 공유
              </button>
              <button type="button" onClick={() => setSharing("summary")} className="bq-btn">
                요약해서 공유
              </button>
            </div>
          </SheetFooter>
        )}
      </Sheet>

      {sharing && (
        <ShareModal
          notes={groups.flatMap((g) => g.notes)}
          tags={selected}
          bookId={bookId}
          bookTitleById={bookTitleById}
          onClose={closeShare}
        />
      )}
    </>
  );
}
