// 이 파일이 하는 일: 긴 창(Sheet)의 맨 아래에 붙어 있는 버튼 줄. 내용을 스크롤해도 늘 보인다
"use client";

import type { ReactNode } from "react";

export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    // 아래쪽 음수 값들은 Sheet의 아래 안쪽 여백까지 덮기 위한 것 (버튼 줄 아래로 글이 비치지 않게)
    <div className="sticky bottom-[calc(-24px-env(safe-area-inset-bottom))] z-10 -mx-[var(--pad)] mt-6 -mb-[calc(24px+env(safe-area-inset-bottom))] border-t border-line bg-paper px-[var(--pad)] pt-3 pb-[calc(16px+env(safe-area-inset-bottom))]">
      {children}
    </div>
  );
}
