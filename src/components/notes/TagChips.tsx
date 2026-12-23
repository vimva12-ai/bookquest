// 이 파일이 하는 일: 메모 태그를 작은 칩으로 보여준다. onTagClick이 있으면 눌러서 그 태그로 찾기
// bookTag(책 제목 태그 — src/lib/tags.ts의 bookTitleTag)를 넘기면 맨 앞에 초록 칩으로 보여 준다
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

export function TagChips({ tags, bookTag, onBookTagClick, bookTagActive, onTagClick, activeTag, activeTags, pending, className }: Props) {
  if (tags.length === 0 && !pending && !bookTag) return null;
  const active = new Set([...(activeTag ? [activeTag] : []), ...(activeTags ?? [])].map((t) => t.toLowerCase()));
  // 같은 말을 직접 태그로도 달아 둔 경우 두 번 보이지 않게 책 제목 태그 쪽만 남긴다
  const shown = bookTag ? tags.filter((t) => t.toLowerCase() !== bookTag.toLowerCase()) : tags;
  // 그 책으로 걸러 보는 중이거나, 같은 말의 태그로 찾는 중이면 강조한다
  const bookOn = Boolean(bookTag) && (Boolean(bookTagActive) || active.has(bookTag!.toLowerCase()));
  const bookCls = `inline-flex items-center text-xs px-2.5 rounded-full transition-colors ${
    onBookTagClick ? "min-h-8" : "py-1"
  } ${
    bookOn
      ? "bg-[#3D5A3E] text-white"
      : "bg-[#5B8C5A]/12 text-[#3D5A3E] dark:bg-[#5B8C5A]/20 dark:text-[#6BA368]"
  }`;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className ?? ""}`}>
      {bookTag &&
        (onBookTagClick ? (
          <button
            type="button"
            title="이 책의 메모 보기"
            onClick={(e) => {
              e.stopPropagation();
              onBookTagClick();
            }}
            className={`${bookCls} ${bookOn ? "" : "hover:bg-[#5B8C5A]/25"}`}
          >
            #{bookTag}
          </button>
        ) : (
          <span title="책 제목 태그" className={bookCls}>
            #{bookTag}
          </span>
        ))}
      {shown.map((t) => {
        const isActive = active.has(t.toLowerCase());
        const cls = `inline-flex items-center text-xs px-2.5 rounded-full transition-colors ${
          onTagClick ? "min-h-8" : "py-1"
        } ${
          isActive
            ? "bg-[#8A6420] text-white"
            : "bg-[#C4933F]/12 text-[#8A6420] dark:bg-[#C4933F]/20 dark:text-[#E0B868]"
        }`;
        return onTagClick ? (
          <button
            key={t}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTagClick(t);
            }}
            className={`${cls} ${isActive ? "" : "hover:bg-[#C4933F]/25"}`}
          >
            #{t}
          </button>
        ) : (
          <span key={t} className={cls}>
            #{t}
          </span>
        );
      })}
      {pending && (
        <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-white/10 text-gray-500 dark:text-gray-400 animate-pulse">
          🏷 태그 만드는 중…
        </span>
      )}
    </div>
  );
}
