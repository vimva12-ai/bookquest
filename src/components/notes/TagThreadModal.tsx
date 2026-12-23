// 이 파일이 하는 일: "🧵 연결해서 읽기" — 태그를 여러 개 골라 그 메모들을 시간순으로 한 줄로 이어 읽는다 (보기 전용)
// - bookId를 주면 태그 대신 그 책 한 권의 메모를 모두 이어 읽는다 (연결 지도의 책 별에서 연다. 태그 고르기는 숨김)
//   이때는 쓴 날짜순(기본) / 쪽수순을 고를 수 있다
// - 책 메모·외부 메모·일기를 함께, 글 전체를 보여 준다. 메모를 누르면 메모 상세(NoteDetailModal)
// - 태그가 2개 이상이면 "하나라도 있는 메모 / 모두 있는 메모"를 고를 수 있다
// - 고르기·정렬은 src/lib/tag-thread.ts. DB에 저장하지 않고 화면에서 계산한다
// - 아래 버튼 두 개로 지금 읽는 메모를 글로 공유한다: "📝 메모 모아서 공유"(원문을 하나씩 구분, ThreadMemosModal) /
//   "✨ 요약해서 공유"(AI 요약, ThreadSummaryModal)
// - 노트 탭의 태그 줄·태그 검색 결과, 연결 지도의 태그 별자리에서 연다. NoteDetailModal(z-[55]) 아래 → z-50
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NoteText } from "@/components/notes/NoteText";
import { TagChips } from "@/components/notes/TagChips";
import { ThreadMemosModal } from "@/components/notes/ThreadMemosModal";
import { ThreadSummaryModal } from "@/components/notes/ThreadSummaryModal";
import { dayLabel, moodInfo, noteDate, noteIcon, noteKind, type NoteKind } from "@/lib/journal";
import { noteOriginLabel } from "@/lib/notes";
import { positionLabel } from "@/lib/memo-position";
import { buildBookPlaces, buildBookThread, buildTagThread, threadGapLabel, type ThreadMode, type ThreadOrder } from "@/lib/tag-thread";
import { bookTitleTag, noteTags, topTags } from "@/lib/tags";
import type { ReadingNote } from "@/types/database";

interface Props {
  notes: ReadingNote[];
  refIndex: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  initialTags: string[]; // 비어 있으면 태그 고르기부터 보여 준다
  bookId?: string; // 있으면 이 책의 메모만 (initialTags는 쓰지 않는다)
  bookPages?: number; // 그 책의 전체 쪽수 (쪽수와 퍼센트가 섞인 메모를 줄 세울 때)
  onOpen: (noteId: string) => void; // 메모 상세 열기
  covered: boolean; // 위에 다른 창(메모 상세·메모 잇기)이 떠 있음 → Esc로 이 창을 닫지 않는다
  onClose: () => void;
}

const MODES: { id: ThreadMode; label: string }[] = [
  { id: "any", label: "하나라도 있는 메모" },
  { id: "all", label: "모두 있는 메모" },
];

const SORTS = [
  { byPage: false, label: "쓴 날짜순" },
  { byPage: true, label: "쪽수순" },
];

const ORIGIN_COLOR: Record<NoteKind, string> = {
  book: "text-[#3D5A3E] dark:text-[#6BA368]",
  external: "text-[#B0652A] dark:text-[#E0A060]",
  journal: "text-[#5566A8] dark:text-[#A9B8F0]",
};

export function TagThreadModal({ notes, refIndex, bookTitleById, initialTags, bookId, bookPages, onOpen, covered, onClose }: Props) {
  const [selected, setSelected] = useState<string[]>(initialTags);
  const [mode, setMode] = useState<ThreadMode>("any");
  const [order, setOrder] = useState<ThreadOrder>("old");
  const [pageSort, setPageSort] = useState(false);
  const [picking, setPicking] = useState(!bookId && initialTags.length === 0);
  const [sharing, setSharing] = useState<"memos" | "summary" | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 키보드로 열어도 바로 이 창을 쓸 수 있게 포커스를 옮기고, 닫으면 눌렀던 버튼으로 돌려준다
  useEffect(() => {
    const opener = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    if (covered || sharing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [covered, sharing, onClose]);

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
    listRef.current?.scrollTo({ top: 0 });
  }

  function changeMode(next: ThreadMode) {
    setMode(next);
    listRef.current?.scrollTo({ top: 0 });
  }

  function changeSort(next: boolean) {
    setPageSort(next);
    listRef.current?.scrollTo({ top: 0 });
  }

  function flipOrder() {
    setOrder((o) => (o === "old" ? "new" : "old"));
    listRef.current?.scrollTo({ top: 0 });
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
        onClick={onClose}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={bookId ? "책 메모 연결해서 읽기" : "태그로 연결해서 읽기"}
          className="w-full sm:max-w-lg h-[92dvh] sm:h-[85dvh] bg-[#F5F2ED] dark:bg-[#1A1F1A] rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden outline-none"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 제목 + 고른 태그 */}
          <div className="flex-shrink-0 px-4 pt-4 pb-3 bg-white dark:bg-[#242B24] border-b border-[#E3DED5] dark:border-[#333D33] flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-gray-800 dark:text-gray-100">🧵 연결해서 읽기</h2>
              <button
                onClick={onClose}
                aria-label="닫기"
                className="flex-shrink-0 w-9 h-9 -mr-2 rounded-full text-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
              >
                ✕
              </button>
            </div>

            {bookId && (
              <p className="text-sm font-semibold text-[#3D5A3E] dark:text-[#6BA368] line-clamp-2 break-words">
                📖 {bookTitleById.get(bookId) ?? "삭제된 책"}
              </p>
            )}

            {/* 태그 목록을 펼친 동안에는 고른 태그를 한 줄로 줄여 메모 읽을 자리를 남긴다 */}
            <div className={bookId ? "hidden" : "flex items-start gap-1.5"}>
              {selected.length > 0 && (
                <div
                  className={`flex gap-1.5 min-w-0 scrollbar-hide ${
                    picking ? "overflow-x-auto" : "flex-wrap max-h-[4.75rem] overflow-y-auto"
                  }`}
                >
                  {selected.map((tag) => (
                    <button
                      key={tag.toLowerCase()}
                      onClick={() => toggleTag(tag)}
                      aria-label={`#${tag} 빼기`}
                      className="shrink-0 min-h-8 px-2.5 rounded-full text-[13px] bg-[#8A6420] text-white"
                    >
                      #{tag} <span aria-hidden className="opacity-70">✕</span>
                    </button>
                  ))}
                </div>
              )}
              <button
                onClick={() => setPicking((v) => !v)}
                aria-expanded={picking}
                className="shrink-0 min-h-8 px-2.5 rounded-full text-[13px] font-medium border border-[#C4933F]/50 text-[#8A6420] dark:text-[#E0B868] hover:bg-[#C4933F]/10"
              >
                {picking ? "태그 목록 접기" : "＋ 태그 더하기"}
              </button>
            </div>

            {picking && (
              <div className="flex flex-wrap gap-1.5 max-h-[min(10rem,22dvh)] overflow-y-auto overscroll-contain rounded-xl p-2.5 bg-[#F5F2ED] dark:bg-[#1A1F1A]">
                {allTags.length === 0 && (
                  <p className="text-[13px] text-gray-500 dark:text-gray-400">아직 태그가 붙은 메모가 없어요</p>
                )}
                {allTags.map(({ tag, count: n }) => {
                  const on = isSelected(tag);
                  return (
                    <button
                      key={tag.toLowerCase()}
                      onClick={() => toggleTag(tag)}
                      aria-pressed={on}
                      className={`min-h-8 px-2.5 rounded-full text-[13px] transition-colors ${
                        on
                          ? "bg-[#8A6420] text-white"
                          : "bg-[#C4933F]/12 text-[#8A6420] dark:bg-[#C4933F]/20 dark:text-[#E0B868] hover:bg-[#C4933F]/25"
                      }`}
                    >
                      #{tag} <span className="opacity-70">{n}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {selected.length >= 2 && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#E9E5DD] dark:bg-[#1A1F1A] rounded-xl">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => changeMode(m.id)}
                    aria-pressed={mode === m.id}
                    className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                      mode === m.id
                        ? "bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] shadow-sm"
                        : "text-gray-600 dark:text-gray-400"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            {/* 책 한 권: 쓴 날짜순 / 쪽수순 (위치를 적은 메모가 있을 때만) */}
            {placed.length > 0 && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#E9E5DD] dark:bg-[#1A1F1A] rounded-xl">
                {SORTS.map((s) => (
                  <button
                    key={s.label}
                    onClick={() => changeSort(s.byPage)}
                    aria-pressed={byPage === s.byPage}
                    className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                      byPage === s.byPage
                        ? "bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] shadow-sm"
                        : "text-gray-600 dark:text-gray-400"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {count > 0 && (
              <div className="flex items-center justify-between gap-2 min-h-8">
                <p className="text-[13px] text-gray-600 dark:text-gray-300">
                  메모 {count}개 · {range[0]}
                  {range.length > 1 && ` → ${range[range.length - 1]}`}
                </p>
                {!byPage && (
                  <button
                    onClick={flipOrder}
                    className="flex-shrink-0 min-h-8 px-2.5 -mr-2.5 rounded-lg text-[13px] font-medium text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10"
                  >
                    ⇅ {order === "old" ? "오래된 글부터" : "최신 글부터"}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 이어진 메모 */}
          <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            {bookId && count === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-10">이 책에 남긴 메모가 없어요</p>
            ) : !bookId && selected.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-10 leading-relaxed">
                읽고 싶은 태그를 골라 주세요.
                <br />
                여러 개를 고르면 메모가 한 줄로 이어져요.
              </p>
            ) : count === 0 ? (
              <div className="text-center py-10">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {selected.length > 1 && mode === "all" ? "고른 태그가 모두 붙은 메모는 없어요" : "이 태그가 붙은 메모가 없어요"}
                </p>
                {selected.length > 1 && mode === "all" && (
                  <button
                    onClick={() => changeMode("any")}
                    className="mt-2 min-h-9 px-3 rounded-lg text-[13px] font-medium text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10"
                  >
                    하나라도 있는 메모 보기
                  </button>
                )}
              </div>
            ) : (
              <ol className="ml-1.5 border-l-2 border-[#C4933F]/40">
                {groups.map((group) => (
                  <li key={group.key} className="pl-4 pb-5 last:pb-0">
                    {group.gap && <p className="pb-4 text-xs text-gray-500 dark:text-gray-400">⋯ {group.gap}</p>}
                    <h3 className="relative text-[13px] font-semibold text-[#8A6420] dark:text-[#E0B868]">
                      <span
                        aria-hidden
                        className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-[#C4933F] ring-4 ring-[#F5F2ED] dark:ring-[#1A1F1A]"
                      />
                      {group.title}
                    </h3>
                    <div className="mt-2 flex flex-col gap-2.5">
                      {group.notes.map((note) => {
                        const kind = noteKind(note);
                        const mood = kind === "journal" ? moodInfo(note.mood) : null;
                        return (
                          <article key={note.id} className="rounded-2xl p-4 bg-white dark:bg-[#242B24] shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className={`text-[13px] font-semibold truncate ${ORIGIN_COLOR[kind]}`}>
                                {noteIcon(note)}{" "}
                                {kind === "journal"
                                  ? "일기"
                                  : byPage
                                    ? dayLabel(noteDate(note)) // 위치는 묶음 제목에 있으니 쓴 날짜
                                    : bookId
                                      ? (positionLabel(note) ?? "책 메모") // 책 제목은 위에 있으니 위치만
                                      : noteOriginLabel(note, bookTitleById)}
                                {mood && ` ${mood.emoji}`}
                              </span>
                              <button
                                onClick={() => onOpen(note.id)}
                                className="flex-shrink-0 min-h-8 px-2 -my-1 -mr-2 rounded-lg text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
                              >
                                자세히 ›
                              </button>
                            </div>
                            <p
                              onClick={() => onOpen(note.id)}
                              className="mt-1.5 text-[15px] leading-7 text-gray-800 dark:text-gray-100 whitespace-pre-wrap break-words cursor-pointer"
                            >
                              <NoteText content={note.content} refIndex={refIndex} onOpen={onOpen} />
                            </p>
                            <TagChips
                              bookTag={note.source === "book" && note.book_id ? bookTitleTag(bookTitleById.get(note.book_id)) : undefined}
                              tags={noteTags(note)}
                              activeTags={selected}
                              className="mt-2"
                            />
                          </article>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {count > 0 && (
            <div className="flex-shrink-0 grid grid-cols-2 gap-2 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-[#242B24] border-t border-[#E3DED5] dark:border-[#333D33]">
              <button
                onClick={() => setSharing("memos")}
                className="min-h-11 rounded-xl text-sm font-semibold text-[#3D5A3E] dark:text-[#6BA368] bg-[#5B8C5A]/15"
              >
                📝 메모 모아서 공유
              </button>
              <button
                onClick={() => setSharing("summary")}
                className="min-h-11 rounded-xl text-sm font-semibold text-white bg-[#3D5A3E] dark:bg-[#4E7A4C]"
              >
                ✨ 요약해서 공유
              </button>
            </div>
          )}
        </div>
      </div>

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
