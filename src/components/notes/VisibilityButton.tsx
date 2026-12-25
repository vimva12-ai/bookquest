// 이 파일이 하는 일: 책 메모의 공개 여부 — 누를 때마다 "나만 보기" ↔ "공개"
"use client";

import { Icon } from "@/components/ui/Icon";

export function VisibilityButton({ isPublic, onChange }: { isPublic: boolean; onChange: (isPublic: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!isPublic)}
      aria-pressed={isPublic}
      aria-label={isPublic ? "공개 메모 — 누르면 나만 보기로 바꿔요" : "나만 보는 메모 — 누르면 공개로 바꿔요"}
      className={`bq-link ${isPublic ? "text-accent" : ""}`}
    >
      <Icon name={isPublic ? "globe" : "lock"} size={18} />
      {isPublic ? "공개" : "나만 보기"}
    </button>
  );
}
