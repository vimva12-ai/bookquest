// 이 파일이 하는 일: 메모 하나를 공유하는 "공유" 버튼 (서재 메모 창 · 노트 탭 카드 · 메모 상세가 함께 쓴다)
// - 일기는 밖으로 공유하지 않으므로 버튼 자체를 그리지 않는다 (shareableNotes)
// - 공유 창이 없어서 복사했거나 실패했을 때만 onNotice로 알린다. 안내를 어디에 띄울지는 부르는 쪽이 정한다
"use client";

import { useRef } from "react";
import { shareText } from "@/lib/share";
import { buildNoteText, shareableNotes } from "@/lib/thread-share";
import type { ReadingNote } from "@/types/database";

const DOUBLE_TAP_MS = 1000;

interface Props {
  note: ReadingNote;
  bookTitleById: Map<string, string>;
  onNotice: (message: string) => void;
}

export function ShareNoteButton({ note, bookTitleById, onNotice }: Props) {
  const lastTapAt = useRef(0);
  if (shareableNotes([note]).length === 0) return null;

  async function handleShare() {
    // 빠르게 두 번 눌러 공유 창이 두 번 열리지 않게. 공유가 끝날 때까지 막지는 않는다
    // (공유 창을 닫아도 끝났다고 알려 주지 않는 브라우저에서 버튼이 계속 멈추지 않게)
    const now = Date.now();
    if (now - lastTapAt.current < DOUBLE_TAP_MS) return;
    lastTapAt.current = now;
    const result = await shareText(buildNoteText(note, bookTitleById));
    if (result === "copied") onNotice("📋 복사했어요. 원하는 곳에 붙여 넣으세요");
    if (result === "failed") onNotice("공유하지 못했어요. 잠시 뒤 다시 눌러 주세요");
  }

  return (
    <button
      onClick={handleShare}
      className="min-h-9 px-2.5 rounded-lg text-[13px] font-medium transition-colors text-[#4A7A8A] dark:text-[#7FB0BF] hover:bg-[#4A7A8A]/10"
    >
      공유
    </button>
  );
}
