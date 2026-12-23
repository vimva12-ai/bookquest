// 이 파일이 하는 일: 글을 고친 뒤 공유하거나 복사하는 창의 공통 틀 (TagThreadModal 위, z-[55])
// ThreadSummaryModal(AI 요약)과 ThreadMemosModal(메모 모아서)이 함께 쓴다
// - 공유는 navigator.share, 없거나 막히면 클립보드 복사. 공유 창을 그냥 닫으면 아무것도 하지 않는다
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

interface Props {
  title: string;
  label: string; // 화면 읽기 프로그램용 창 이름
  text: string | null; // 없으면 글 칸과 공유 버튼을 숨긴다
  locked?: boolean; // 새 글을 만드는 중
  hint: string; // 글 칸 아래 안내
  left?: { label: string; onClick: () => void }; // 왼쪽 버튼 (다시 만들기 등)
  warning?: string; // 버튼 위 안내 (한 번 더 누르면 고친 글이 사라진다 등)
  onEdit: (text: string) => void;
  onClose: () => void;
  children?: ReactNode; // 글 칸 위에 넣을 것
}

export function ShareTextSheet({ title, label, text, locked = false, hint, left, warning, onEdit, onClose, children }: Props) {
  const [notice, setNotice] = useState<{ message: string; of: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // 복사한 뒤 글이 바뀌거나 새로 만들기 시작하면 안내를 지운다 (나중에 같은 글로 돌아와도 다시 뜨지 않게)
  if (notice && (notice.of !== text || locked)) setNotice(null);

  useEffect(() => {
    const opener = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function copy() {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ message: "📋 복사했어요. 원하는 곳에 붙여 넣으세요", of: text });
    } catch {
      textRef.current?.select();
      setNotice({ message: "복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요", of: text });
    }
  }

  async function share() {
    if (text === null) return;
    try {
      await navigator.share({ text });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) await copy();
    }
  }

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const canSend = Boolean(text?.trim()) && !locked;
  const secondary =
    "min-h-11 px-4 rounded-xl text-sm font-medium text-[#3D5A3E] dark:text-[#6BA368] bg-[#5B8C5A]/10 disabled:opacity-40";
  const primary = "flex-1 min-h-11 px-4 rounded-xl text-sm font-semibold text-white bg-[#3D5A3E] dark:bg-[#4E7A4C] disabled:opacity-40";

  return (
    <div
      className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40 dark:bg-black/60"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="w-full sm:max-w-lg max-h-[88dvh] bg-white dark:bg-[#242B24] rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-shrink-0 px-5 pt-4 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-gray-800 dark:text-gray-100">{title}</h2>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="flex-shrink-0 w-9 h-9 -mr-2 rounded-full text-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-3 flex flex-col gap-2.5">
          {children}
          {text !== null && (
            <>
              <textarea
                ref={textRef}
                value={text}
                onChange={(e) => onEdit(e.target.value)}
                disabled={locked}
                aria-label="공유할 글"
                rows={13}
                className="flex-shrink-0 w-full min-h-40 resize-none rounded-xl p-3.5 text-base leading-7 bg-[#F5F2ED] dark:bg-[#1A1F1A] text-gray-800 dark:text-gray-100 outline-none focus:ring-2 focus:ring-[#5B8C5A]/50 disabled:opacity-50"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>
            </>
          )}
        </div>

        {(left || text !== null) && (
          <div className="flex-shrink-0 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-gray-100 dark:border-white/10 flex flex-col gap-2">
            {notice && (
              <p role="status" className="text-[13px] text-center text-[#3D5A3E] dark:text-[#6BA368]">
                {notice.message}
              </p>
            )}
            {warning && (
              <p role="alert" className="text-[13px] text-center text-gray-600 dark:text-gray-300">
                {warning}
              </p>
            )}
            <div className="flex gap-2">
              {left && (
                <button onClick={left.onClick} disabled={locked} className={secondary}>
                  {left.label}
                </button>
              )}
              {text !== null && canShare && (
                <button onClick={copy} disabled={!canSend} className={secondary}>
                  복사
                </button>
              )}
              {text !== null && (
                <button onClick={canShare ? share : copy} disabled={!canSend} className={primary}>
                  {canShare ? "공유하기" : "복사하기"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
