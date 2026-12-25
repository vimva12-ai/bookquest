// 이 파일이 하는 일: 외부 메모를 내 책의 메모로 옮기는 창 — 책 고르기 → 위치(쪽수·%, 선택) → 옮기기
// 책을 눌러도 바로 옮기지 않고 아래 버튼을 한 번 더 눌러야 옮긴다 (되돌리기는 옮긴 직후 몇 초만 뜬다 — useNoteWindows)
// 메모 상세(z 55) 위에 뜨므로 기본 z 60
"use client";

import { useMemo, useRef, useState } from "react";
import { PositionInput } from "@/components/notes/PositionInput";
import { SheetFooter } from "@/components/notes/SheetFooter";
import { Icon } from "@/components/ui/Icon";
import { Cover, Empty, Sheet } from "@/components/ui/kit";
import { parsePosition, type MemoPosition, type PositionUnit } from "@/lib/memo-position";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, ReadingNote } from "@/types/database";

interface Props {
  note: ReadingNote;
  books: Book[];
  unitForBook: (bookId: string) => PositionUnit; // 그 책에서 주로 쓰는 단위
  onMove: (book: Book, position: MemoPosition) => Promise<string | null>; // 실패하면 보여 줄 문장
  onClose: () => void;
  z?: number;
}

const STATUS_LABEL: Record<Book["status"], string> = { reading: "읽는 중", complete: "완독", wishlist: "읽을 책" };

export function MoveToBookModal({ note, books, unitForBook, onMove, onClose, z = 60 }: Props) {
  const [query, setQuery] = useState("");
  const [bookId, setBookId] = useState<string | null>(null);
  const [unit, setUnit] = useState<PositionUnit>("page");
  const [text, setText] = useState("");
  const [moving, setMoving] = useState(false);
  const movingRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다
  const [error, setError] = useState("");
  const selected = books.find((b) => b.id === bookId);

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
    <Sheet title="책 메모로 옮기기" variant="full" z={z} busy={moving} onClose={onClose}>
      <p className="line-clamp-2 break-words text-[14px] text-muted">{plainNoteText(note.content)}</p>

      {books.length === 0 ? (
        <Empty>
          서재에 책이 없어요.
          <br />
          서재에서 책을 먼저 추가해 주세요.
        </Empty>
      ) : (
        <>
          <div className="bq-search mt-4">
            <Icon name="search" size={19} />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setBookId(null); // 다시 찾는 중이면 고른 책을 푼다 — 목록에서 사라진 책으로 옮기지 않게
              }}
              placeholder="책 제목이나 저자로 찾기"
              aria-label="책 찾기"
            />
          </div>

          <div className="mt-2">
            {candidates.length === 0 && <Empty>찾는 책이 없어요</Empty>}
            {candidates.map((b) => {
              const on = b.id === bookId;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => choose(b)}
                  disabled={moving}
                  aria-pressed={on}
                  className="bq-item"
                >
                  <Cover url={b.cover_url} width={32} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-semibold ${on ? "text-accent" : ""}`}>{b.title}</span>
                    {b.author && <span className="block truncate text-[13px] text-muted">{b.author}</span>}
                  </span>
                  {on ? (
                    <Icon name="check" size={20} className="text-accent" />
                  ) : (
                    <span className="flex-none text-[13px] text-muted">{STATUS_LABEL[b.status]}</span>
                  )}
                </button>
              );
            })}
          </div>

          <SheetFooter>
            {error && (
              <p role="alert" className="mb-2 text-[14px] text-danger">
                {error}
              </p>
            )}
            {/* 목록을 내리면 고른 책이 안 보일 수 있으므로 어느 책인지 늘 보여 준다 */}
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-[14px] font-semibold">{selected ? selected.title : "위치 (선택)"}</p>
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
            </div>
            <button type="button" onClick={handleMove} disabled={!selected || moving} className="bq-btn mt-3 w-full">
              {moving ? "옮기는 중…" : selected ? "이 책으로 옮기기" : "책을 골라 주세요"}
            </button>
            <p className="mt-2 text-[13px] text-muted">
              복사가 아니라 이동이에요. 쓴 시각·태그·연결은 그대로 남아요. 나중에 이 책을 지우면 메모도 함께 지워져요.
            </p>
          </SheetFooter>
        </>
      )}
    </Sheet>
  );
}
