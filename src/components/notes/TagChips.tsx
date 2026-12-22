// 이 파일이 하는 일: 메모 태그를 작은 칩으로 보여준다. onTagClick이 있으면 눌러서 그 태그로 찾기
"use client";

interface Props {
  tags: string[];
  onTagClick?: (tag: string) => void;
  activeTag?: string; // 지금 검색 중인 태그 (강조)
  activeTags?: string[]; // 강조할 태그가 여러 개일 때 (연결해서 읽기)
  pending?: boolean; // 자동 태그를 만드는 중
  className?: string;
}

export function TagChips({ tags, onTagClick, activeTag, activeTags, pending, className }: Props) {
  if (tags.length === 0 && !pending) return null;
  const active = new Set([...(activeTag ? [activeTag] : []), ...(activeTags ?? [])].map((t) => t.toLowerCase()));
  return (
    <div className={`flex flex-wrap gap-1.5 ${className ?? ""}`}>
      {tags.map((t) => {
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
