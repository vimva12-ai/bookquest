// 이 파일이 하는 일: [[ 를 치면 다른 메모를 찾아 [[링크]]로 넣어주는 메모 입력창
// - 목록은 입력창 바로 아래에 (모달·스크롤 안에서 잘리지 않게 absolute가 아니라 일반 흐름으로) 보여준다
// - 입력창 아래에 도구 줄이 있다: [넘겨받은 tools(사진 붙이기·글자 읽기)] [체크] [[[링크]]] — 폭 320px에서도 한 줄
//   휴대폰 한글 자판에서 [ 입력이 번거로워서 "[[링크]]" 버튼으로도 시작할 수 있다
// - "체크" 버튼은 커서가 있는 줄을 할 일("- [ ] ")로 바꾸고, 할 일에서 줄을 바꾸면 다음 줄도 할 일이 된다 (src/lib/rich-text.ts)
// - 한글 조합 중 Enter는 무시한다 (조합 확정용 Enter가 항목 선택으로 먹히지 않게)
"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { bodyOf, continueChecklist, toggleChecklist, type TextEdit } from "@/lib/rich-text";
import { findWikiQuery, makeWikiToken, plainNoteText } from "@/lib/wikilinks";
import { friendlyNoteDate, noteOriginLabel } from "@/lib/notes";
import type { ReadingNote } from "@/types/database";

/** 도구 줄의 버튼 하나 */
export interface WritingTool {
  key: string;
  icon: IconName;
  label: string;
  name?: string; // 화면 읽기 프로그램용 긴 이름
  onClick: () => void;
  disabled?: boolean;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  notes: ReadingNote[];
  bookTitleById: Map<string, string>;
  excludeId?: string; // 수정 중인 메모 자신
  placeholder?: string;
  rows?: number;
  className?: string;
  tools?: WritingTool[]; // 도구 줄 앞쪽에 넣을 것 (useWritingTools)
  autoFocus?: boolean; // 열리자마자 커서를 글 끝에 둔다
  label?: string; // 화면 읽기 프로그램용 이름
}

const MAX_RESULTS = 6;

export function WikiTextarea({ value, onChange, notes, bookTitleById, excludeId, placeholder, rows = 3, className, tools = [], autoFocus, label }: Props) {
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

  // autoFocus 속성은 커서를 글 맨 앞에 둔다 → 이어 쓰기 좋게 직접 글 끝으로 옮긴다
  useLayoutEffect(() => {
    const el = ref.current;
    if (!autoFocus || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // 열릴 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  function applyEdit(edit: TextEdit) {
    onChange(edit.value);
    placeCaret(edit.caret);
  }

  function handleCheck() {
    const el = ref.current;
    applyEdit(toggleChecklist(value, el?.selectionStart ?? value.length, el?.selectionEnd ?? value.length));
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
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          setActive(0);
          const at = e.target.selectionStart;
          const next = continueChecklist(value, e.target.value, at);
          if (next) return applyEdit(next);
          onChange(e.target.value);
          setCaret(at);
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={syncCaret}
        onClick={syncCaret}
        onSelect={syncCaret}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        rows={rows}
        className={className ?? "bq-input resize-none"}
      />

      {open && (
        <div className="mt-1 border border-line bg-paper">
          <p className="px-3 py-2 text-[13px] text-muted">
            {wiki.query ? `"${wiki.query}" 메모 찾기` : "이을 메모를 고르거나, 이어서 검색어를 쳐 보세요"}
          </p>
          {results.length === 0 ? (
            <p className="px-3 pb-3 text-[14px] text-muted">찾는 메모가 없어요</p>
          ) : (
            results.map((n, i) => (
              <button
                key={n.id}
                type="button"
                // mousedown에서 막아야 입력창 포커스·커서가 유지된다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(n)}
                className={`block min-h-11 w-full border-t border-hair px-3 py-2 text-left ${i === activeIdx ? "bg-wash" : ""}`}
              >
                <span className="flex justify-between gap-3 text-[13px] text-muted">
                  <span className="min-w-0 truncate">{noteOriginLabel(n, bookTitleById)}</span>
                  {n.source !== "journal" && <span className="flex-none">{friendlyNoteDate(n.created_at)}</span>}
                </span>
                <span className="line-clamp-1 break-all text-[15px] text-ink">{plainNoteText(bodyOf(n)).trim() || `사진 ${n.photos?.length ?? 0}장`}</span>
              </button>
            ))
          )}
        </div>
      )}

      <div className="flex">
        {tools.map((t) => (
          <ToolButton key={t.key} icon={t.icon} label={t.label} name={t.name} onClick={t.onClick} disabled={t.disabled} />
        ))}
        <ToolButton icon="checklist" label="할 일" name="커서가 있는 줄을 할 일로 바꾸기" onClick={handleCheck} keepFocus />
        <ToolButton icon="link" label="메모 연결" name="다른 메모와 잇기" onClick={startLink} keepFocus />
      </div>
    </div>
  );
}

// keepFocus: 눌러도 입력창 초점(휴대폰 자판)이 유지되게 mousedown에서 막는다
function ToolButton({ icon, label, name, onClick, disabled, keepFocus }: Omit<WritingTool, "key"> & { keepFocus?: boolean }) {
  return (
    <button
      type="button"
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      title={name}
      className="flex min-h-[58px] min-w-0 flex-1 flex-col items-center justify-center gap-[3px] text-[13px] text-muted active:opacity-65 disabled:opacity-45"
    >
      <Icon name={icon} size={19} />
      {label}
    </button>
  );
}
