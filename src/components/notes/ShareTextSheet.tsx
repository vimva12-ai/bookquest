// 이 파일이 하는 일: 글을 고친 뒤 공유하거나 복사하는 창의 공통 틀 (TagThreadModal 위, z 55)
// ThreadSummaryModal(AI 요약)과 ThreadMemosModal(메모 모아서)이 함께 쓴다
// - 공유는 navigator.share, 없거나 막히면 클립보드 복사. 공유 창을 그냥 닫으면 아무것도 하지 않는다
"use client";

import { useRef, useState, type ReactNode } from "react";
import { SheetFooter } from "@/components/notes/SheetFooter";
import { Sheet } from "@/components/ui/kit";

interface Props {
  title: string;
  text: string | null; // 없으면 글 칸과 공유 버튼을 숨긴다
  locked?: boolean; // 새 글을 만드는 중
  hint: string; // 글 칸 아래 안내
  left?: { label: string; onClick: () => void }; // 왼쪽 버튼 (다시 만들기 등)
  warning?: string; // 버튼 위 안내 (한 번 더 누르면 고친 글이 사라진다 등)
  onEdit: (text: string) => void;
  onClose: () => void;
  children?: ReactNode; // 글 칸 위에 넣을 것
}

export function ShareTextSheet({ title, text, locked = false, hint, left, warning, onEdit, onClose, children }: Props) {
  const [notice, setNotice] = useState<{ message: string; of: string } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // 복사한 뒤 글이 바뀌거나 새로 만들기 시작하면 안내를 지운다 (나중에 같은 글로 돌아와도 다시 뜨지 않게)
  if (notice && (notice.of !== text || locked)) setNotice(null);

  async function copy() {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ message: "복사했어요. 원하는 곳에 붙여 넣으세요", of: text });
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

  return (
    // 글을 고치다 바깥을 스쳐도 닫히지 않게 ✕·뒤로·Esc로만 닫는다 (고친 글은 다시 열면 그대로 있다)
    <Sheet title={title} variant="full" z={55} closeOnOutside={false} onClose={onClose}>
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
            className="bq-input mt-3 min-h-[45svh] resize-none disabled:opacity-50"
          />
          <p className="mt-2 text-[13px] text-muted">{hint}</p>
        </>
      )}

      {(left || text !== null) && (
        <SheetFooter>
          {notice && (
            <p role="status" className="mb-2 text-center text-[14px] font-semibold text-accent">
              {notice.message}
            </p>
          )}
          {warning && (
            <p role="alert" className="mb-2 text-center text-[14px] text-muted">
              {warning}
            </p>
          )}
          <div className="flex gap-2">
            {left && (
              <button type="button" onClick={left.onClick} disabled={locked} className="bq-outline flex-none">
                {left.label}
              </button>
            )}
            {text !== null && canShare && (
              <button type="button" onClick={copy} disabled={!canSend} className="bq-outline flex-none">
                복사
              </button>
            )}
            {text !== null && (
              <button type="button" onClick={canShare ? share : copy} disabled={!canSend} className="bq-btn flex-1">
                {canShare ? "공유하기" : "복사하기"}
              </button>
            )}
          </div>
        </SheetFooter>
      )}
    </Sheet>
  );
}
