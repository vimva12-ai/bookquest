// 이 파일이 하는 일: 외부 메모를 내 책의 메모로 옮기는 창 — 책 고르기 → 위치(쪽수·%, 선택) → 옮기기
// 책을 눌러도 바로 옮기지 않고 아래 버튼을 한 번 더 눌러야 옮긴다 (되돌리기는 옮긴 직후 몇 초만 뜬다 — NotesTab)
// NoteDetailModal(z-[55]) 위에 뜨므로 z-[60]
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PositionInput } from "@/components/notes/PositionInput";
import { parsePosition, type MemoPosition, type PositionUnit } from "@/lib/memo-position";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, ReadingNote } from "@/types/database";

interface Props {
  note: ReadingNote;
  books: Book[];
  unitForBook: (bookId: string) => PositionUnit; // 그 책에서 주로 쓰는 단위
  onMove: (book: Book, position: MemoPosition) => Promise<string | null>; // 실패하면 보여 줄 문장
  onClose: () => void;
}

const STATUS_LABEL: Record<Book["status"], string> = { reading: "읽는 중", complete: "완독", wishlist: "읽을 책" };

export function MoveToBookModal({ note, books, unitForBook, onMove, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [bookId, setBookId] = useState<string | null>(null);
  const [unit, setUnit] = useState<PositionUnit>("page");
  const [text, setText] = useState("");
  const [moving, setMoving] = useState(false);
  const movingRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다
  const [error, setError] = useState("");
  const selected = books.find((b) => b.id === bookId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !moving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moving, onClose]);

  // 읽는 중인 책을 위로 (books는 최근에 추가한 순). 띄어쓰기는 무시하고 찾는다
  const candidates = useMemo(() => {
    const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");
    const q = squash(query);
    return books
      .filter((b) => !q || squash(`${b.title} ${b.author}`).includes(q))
      .sort((a, b) => Number(b.status === "reading") - Number(a.status === "reading"));
  }, [books, query]);

  function choose(book: Book) {
    setBookId(book.id);
    setError("");
    if (!text) setUnit(unitForBook(book.id));
  }

  async function handleMove() {
    if (!selected || movingRef.current) return;
    const position = parsePosition(unit, text);
    if ("error" in position) {
      setError(position.error);
      return;
    }
    movingRef.current = true;
    setMoving(true);
    setError("");
    const message = await onMove(selected, position);
    // 성공하면 부모가 이 창을 닫는다
    if (message) {
      setError(message);
      setMoving(false);
      movingRef.current = false;
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
      onClick={() => !moving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="책 메모로 옮기기"
        className="w-full sm:max-w-md max-h-[85dvh] bg-white dark:bg-[#242B24] rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h2 className="font-bold text-gray-900 dark:text-gray-50 text-lg leading-snug">📖 책 메모로 옮기기</h2>
            <p className="text-[13px] text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2 break-words">
              {plainNoteText(note.content)}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={moving}
            aria-label="닫기"
            className="w-9 h-9 -mr-2 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 dark:text-gray-400 text-lg flex-shrink-0 ml-2"
          >
            ✕
          </button>
        </div>

        {books.length === 0 ? (
          <p className="px-5 pb-8 pt-4 text-sm text-gray-500 dark:text-gray-400 text-center leading-relaxed">
            서재에 책이 없어요.
            <br />
            서재 탭에서 책을 먼저 추가해 주세요.
          </p>
        ) : (
          <>
            <div className="px-5 pb-3">
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setBookId(null); // 다시 찾는 중이면 고른 책을 푼다 — 목록에서 사라진 책으로 옮기지 않게
                }}
                placeholder="책 제목·저자로 찾기"
                aria-label="책 찾기"
                className="w-full h-11 rounded-xl px-3 text-base bg-gray-50 dark:bg-[#1A1F1A] border border-gray-200 dark:border-gray-700 focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-400"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-3 scrollbar-hide flex flex-col gap-1.5">
              {candidates.length === 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">찾는 책이 없어요</p>
              )}
              {candidates.map((b) => (
                <button
                  key={b.id}
                  onClick={() => choose(b)}
                  disabled={moving}
                  aria-pressed={b.id === bookId}
                  className={`flex items-center justify-between gap-2 text-left min-h-11 rounded-xl px-3 py-2 border transition-colors ${
                    b.id === bookId
                      ? "border-[#5B8C5A] bg-[#5B8C5A]/10 dark:bg-[#5B8C5A]/20"
                      : "border-transparent bg-gray-50 dark:bg-[#1A1F1A] hover:border-gray-200 dark:hover:border-gray-700"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{b.title}</span>
                    {b.author && <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{b.author}</span>}
                  </span>
                  <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400">
                    {b.id === bookId ? "✓" : STATUS_LABEL[b.status]}
                  </span>
                </button>
              ))}
            </div>

            <div className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-gray-100 dark:border-gray-800">
              {error && (
                <p role="alert" className="mb-2 text-[13px] text-[#B85C4A] dark:text-[#E08A78]">
                  {error}
                </p>
              )}
              {/* 목록을 내리면 고른 책이 안 보일 수 있으므로 어느 책인지 늘 보여 준다 */}
              {selected && (
                <p className="mb-2 text-[13px] text-gray-600 dark:text-gray-300 truncate">
                  옮길 책 <b className="font-semibold text-[#3D5A3E] dark:text-[#6BA368]">{selected.title}</b>
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <PositionInput
                  unit={unit}
                  text={text}
                  onUnitChange={(u) => {
                    setUnit(u);
                    setError("");
                  }}
                  onTextChange={(t) => {
                    setText(t);
                    setError("");
                  }}
                />
                <button
                  onClick={handleMove}
                  disabled={!selected || moving}
                  className="flex-shrink-0 min-h-11 px-5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white text-sm font-semibold rounded-xl transition-colors"
                >
                  {moving ? "옮기는 중…" : selected ? "이 책으로 옮기기" : "책을 골라 주세요"}
                </button>
              </div>
              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                복사가 아니라 이동이에요. 쓴 시각·태그·연결은 그대로 남아요. 나중에 이 책을 지우면 메모도 함께 지워져요.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
