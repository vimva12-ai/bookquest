// 이 파일이 하는 일: [[ 를 치면 다른 메모를 찾아 [[링크]]로 넣어주는 메모 입력창
// - 목록은 입력창 바로 아래에 (모달·스크롤 안에서 잘리지 않게 absolute가 아니라 일반 흐름으로) 보여준다
// - 휴대폰 한글 자판에서 [ 입력이 번거로워서 버튼으로도 시작할 수 있다
//   toolbar를 넘기면 입력창 아래 줄에 "🔗 메모 잇기" 버튼과 함께 그리고, 없으면 입력창 오른쪽 아래에 겹쳐 그린다
// - 한글 조합 중 Enter는 무시한다 (조합 확정용 Enter가 항목 선택으로 먹히지 않게)
"use client";

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { findWikiQuery, makeWikiToken, plainNoteText } from "@/lib/wikilinks";
import { noteOriginLabel } from "@/lib/notes";
import type { ReadingNote } from "@/types/database";
import { noteIcon } from "@/lib/journal";

interface Props {
  value: string;
  onChange: (value: string) => void;
  notes: ReadingNote[];
  bookTitleById: Map<string, string>;
  excludeId?: string; // 수정 중인 메모 자신
  placeholder?: string;
  rows?: number;
  className?: string;
  // 입력창 아래 줄: [start] [🔗 메모 잇기] ··· [end]  (예: 쪽수·공개 여부 / 저장 버튼)
  toolbar?: { start?: ReactNode; end?: ReactNode };
}

const MAX_RESULTS = 6;

export function WikiTextarea({ value, onChange, notes, bookTitleById, excludeId, placeholder, rows = 3, className, toolbar }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null); // Esc로 닫은 [[ 위치
  // 값을 바꾼 뒤 커서를 옮길 위치. 새 값이 그려진 직후(useLayoutEffect)에 적용한다
  // (requestAnimationFrame은 백그라운드 탭에서 멈추고, 그리기 전에 옮기면 React가 값을 바꾸며 커서가 끝/처음으로 튄다)
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const pos = pendingCaret.current;
    const el = ref.current;
    if (pos === null || !el) return;
    pendingCaret.current = null;
    el.focus();
    el.setSelectionRange(pos, pos);
  });

  const wiki = useMemo(() => {
    const q = findWikiQuery(value, caret);
    return q && q.start !== dismissedAt ? q : null;
  }, [value, caret, dismissedAt]);

  const results = useMemo(() => {
    if (!wiki) return [];
    const q = wiki.query.trim().toLowerCase();
    return notes
      .filter((n) => n.id !== excludeId)
      .filter((n) => !q || `${plainNoteText(n.content)} ${noteOriginLabel(n, bookTitleById)}`.toLowerCase().includes(q))
      .slice(0, MAX_RESULTS);
  }, [wiki, notes, excludeId, bookTitleById]);

  const open = wiki !== null;
  const activeIdx = Math.min(active, Math.max(results.length - 1, 0));

  function syncCaret() {
    const el = ref.current;
    if (el) setCaret(el.selectionStart);
  }

  function placeCaret(pos: number) {
    pendingCaret.current = pos;
    setCaret(pos);
  }

  function pick(target: ReadingNote) {
    if (!wiki) return;
    const token = `${makeWikiToken(target)} `;
    const next = value.slice(0, wiki.start) + token + value.slice(caret);
    onChange(next);
    setActive(0);
    placeCaret(wiki.start + token.length);
  }

  function startLink() {
    const el = ref.current;
    const at = el ? el.selectionStart : value.length;
    const needsSpace = at > 0 && !/\s/.test(value[at - 1]);
    const insert = `${needsSpace ? " " : ""}[[`;
    onChange(value.slice(0, at) + insert + value.slice(at));
    setDismissedAt(null);
    placeCaret(at + insert.length);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!open || e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" && results.length) {
      e.preventDefault();
      setActive((activeIdx + 1) % results.length);
    } else if (e.key === "ArrowUp" && results.length) {
      e.preventDefault();
      setActive((activeIdx - 1 + results.length) % results.length);
    } else if ((e.key === "Enter" || e.key === "Tab") && results.length) {
      e.preventDefault();
      pick(results[activeIdx]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setDismissedAt(wiki.start);
    }
  }

  return (
    <div>
      <div className="relative">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setCaret(e.target.selectionStart);
            setActive(0);
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={syncCaret}
          onClick={syncCaret}
          onSelect={syncCaret}
          placeholder={placeholder}
          rows={rows}
          className={`${className ?? ""} ${toolbar ? "" : "pb-6"}`}
        />
        {!toolbar && (
        <button
          type="button"
          // mousedown에서 막아야 입력창 포커스(휴대폰 자판)가 유지된다
          onMouseDown={(e) => e.preventDefault()}
          onClick={startLink}
          title="다른 메모 연결하기"
          className="absolute right-2 bottom-2.5 text-[10px] px-1.5 py-0.5 rounded-md bg-white/90 dark:bg-[#242B24]/90 text-[#3D5A3E] dark:text-[#6BA368] shadow-sm hover:bg-[#5B8C5A]/10"
        >
          [[ ]] 메모 링크
        </button>
        )}
      </div>

      {open && (
        <div className="mt-1 rounded-xl border border-[#5B8C5A]/40 bg-white dark:bg-[#1A1F1A] overflow-hidden">
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] text-gray-400 dark:text-gray-500">
            {wiki.query ? `"${wiki.query}" 메모 찾기` : "연결할 메모를 고르거나, 이어서 검색어를 쳐 보세요"}
          </p>
          {results.length === 0 ? (
            <p className="px-2.5 pb-2 text-xs text-gray-400">찾는 메모가 없어요</p>
          ) : (
            results.map((n, i) => (
              <button
                key={n.id}
                type="button"
                // mousedown에서 막아야 입력창 포커스·커서가 유지된다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(n)}
                className={`block w-full text-left px-2.5 py-1.5 border-t border-gray-100 dark:border-gray-800 ${
                  i === activeIdx ? "bg-[#5B8C5A]/10" : "hover:bg-gray-50 dark:hover:bg-[#242B24]"
                }`}
              >
                <span className="block text-[10px] text-gray-400 dark:text-gray-500 truncate">
                  {noteIcon(n)} {noteOriginLabel(n, bookTitleById)}
                </span>
                <span className="text-xs text-gray-700 dark:text-gray-300 line-clamp-1 break-all">
                  {plainNoteText(n.content)}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {toolbar && (
        <div className="flex items-center justify-between gap-2 mt-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {toolbar.start}
            <button
              type="button"
              // mousedown에서 막아야 입력창 포커스(휴대폰 자판)가 유지된다
              onMouseDown={(e) => e.preventDefault()}
              onClick={startLink}
              title="다른 메모와 잇기 — 입력창에 [[ 를 넣고 메모를 고른다"
              className="min-h-9 px-2.5 rounded-lg text-xs font-medium text-[#3D5A3E] dark:text-[#6BA368] bg-[#5B8C5A]/10 hover:bg-[#5B8C5A]/20 transition-colors"
            >
              🔗 메모 잇기
            </button>
          </div>
          {toolbar.end}
        </div>
      )}
    </div>
  );
}
