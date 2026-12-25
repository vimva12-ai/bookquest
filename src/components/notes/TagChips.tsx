// 이 파일이 하는 일: 메모 태그를 "#성장 #자아"처럼 보여준다. onTagClick이 있으면 눌러서 그 태그로 찾기
// bookTag(책 제목 태그 — src/lib/tags.ts의 bookTitleTag)를 넘기면 맨 앞에 검은 글자로 보여 준다
"use client";

interface Props {
  tags: string[];
  bookTag?: string; // 책 메모의 책 제목 태그 (# 없이). DB에 저장된 태그가 아니라 책 제목에서 만든 값
  onBookTagClick?: () => void; // 책 제목 태그를 누르면: 그 책의 메모 보기
  bookTagActive?: boolean; // 지금 그 책으로 걸러 보는 중 (강조)
  onTagClick?: (tag: string) => void;
  activeTag?: string; // 지금 검색 중인 태그 (강조)
  activeTags?: string[]; // 강조할 태그가 여러 개일 때 (연결해서 읽기)
  pending?: boolean; // 자동 태그를 만드는 중
  className?: string;
}

const ON = "font-semibold underline decoration-2 underline-offset-4";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center text-left";

export function TagChips({ tags, bookTag, onBookTagClick, bookTagActive, onTagClick, activeTag, activeTags, pending, className }: Props) {
  if (tags.length === 0 && !pending && !bookTag) return null;
  const active = new Set([...(activeTag ? [activeTag] : []), ...(activeTags ?? [])].map((t) => t.toLowerCase()));
  // 같은 말을 직접 태그로도 달아 둔 경우 두 번 보이지 않게 책 제목 태그 쪽만 남긴다
  const shown = bookTag ? tags.filter((t) => t.toLowerCase() !== bookTag.toLowerCase()) : tags;
  // 그 책으로 걸러 보는 중이거나, 같은 말의 태그로 찾는 중이면 강조한다
  const bookOn = Boolean(bookTag) && (Boolean(bookTagActive) || active.has(bookTag!.toLowerCase()));
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-3 text-[14px] ${className ?? ""}`}>
      {bookTag &&
        (onBookTagClick ? (
          <button
            type="button"
            title="이 책의 메모 보기"
            aria-pressed={bookOn}
            onClick={(e) => {
              e.stopPropagation();
              onBookTagClick();
            }}
            className={`${BUTTON} text-ink ${bookOn ? ON : ""}`}
          >
            #{bookTag}
          </button>
        ) : (
          <span title="책 제목 태그" className={`text-ink ${bookOn ? ON : ""}`}>
            #{bookTag}
          </span>
        ))}
      {shown.map((t) => {
        const isActive = active.has(t.toLowerCase());
        return onTagClick ? (
          <button
            key={t}
            type="button"
            aria-pressed={isActive}
            onClick={(e) => {
              e.stopPropagation();
              onTagClick(t);
            }}
            className={`${BUTTON} text-accent ${isActive ? ON : ""}`}
          >
            #{t}
          </button>
        ) : (
          <span key={t} className={`text-accent ${isActive ? ON : ""}`}>
            #{t}
          </span>
        );
      })}
      {pending && <span className="animate-pulse text-[13px] text-muted">태그 만드는 중…</span>}
    </div>
  );
}
