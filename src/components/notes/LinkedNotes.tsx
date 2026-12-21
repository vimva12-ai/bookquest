// 이 파일이 하는 일: 메모 카드 아래에 "연결된 메모"와 "같은 태그 메모"를 보여준다
// - 연결된 메모: note_links로 직접 이은 메모
// - 같은 태그: 태그가 겹치는 메모 (src/lib/tags.ts의 tagRelated — DB에 저장하지 않고 계산)
// 카드 안에 카드를 또 넣지 않고 왼쪽 세로줄로 묶는다. onOpen이 있으면 탭하면 메모 상세로, 없으면 그 자리에서 펼친다
"use client";

import { useState } from "react";
import type { ReadingNote } from "@/types/database";
import { noteOriginLabel } from "@/lib/notes";
import { plainNoteText } from "@/lib/wikilinks";
import type { TagRelated } from "@/lib/tags";
import { noteIcon } from "@/lib/journal";

interface Props {
  linkedIds: Set<string> | undefined;
  noteById: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  onOpen?: (noteId: string) => void;
  tagRelated?: TagRelated[];
}

const COLLAPSED_TAG_ITEMS = 2;

export function LinkedNotes({ linkedIds, noteById, bookTitleById, onOpen, tagRelated }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAllTag, setShowAllTag] = useState(false);

  const linked = linkedIds
    ? [...linkedIds].map((id) => noteById.get(id)).filter((n): n is ReadingNote => Boolean(n))
    : [];
  const byTag = (tagRelated ?? [])
    .map((r) => ({ note: noteById.get(r.noteId), shared: r.shared }))
    .filter((r): r is { note: ReadingNote; shared: string[] } => Boolean(r.note));
  if (linked.length === 0 && byTag.length === 0) return null;

  const tagShown = showAllTag ? byTag : byTag.slice(0, COLLAPSED_TAG_ITEMS);

  // 렌더 중 컴포넌트를 새로 만들면 매번 다시 마운트되므로 함수로 그린다
  function renderItem(n: ReadingNote, hint?: string) {
    const expanded = expandedId === n.id;
    return (
      <button
        key={n.id}
        onClick={() => (onOpen ? onOpen(n.id) : setExpandedId(expanded ? null : n.id))}
        className="block w-full text-left py-1 rounded-md hover:bg-[#5B8C5A]/5 transition-colors"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-xs text-gray-500 dark:text-gray-400 truncate">
            {noteIcon(n)} {noteOriginLabel(n, bookTitleById)}
          </span>
          {hint && <span className="flex-shrink-0 text-[11px] text-[#8A6420] dark:text-[#E0B868]">{hint}</span>}
        </span>
        <span
          className={`text-[13px] leading-5 text-gray-700 dark:text-gray-300 break-words ${
            expanded ? "block whitespace-pre-wrap" : "line-clamp-2"
          }`}
        >
          {plainNoteText(n.content)}
        </span>
      </button>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3">
      {linked.length > 0 && (
        <div className="border-l-2 border-[#5B8C5A]/50 pl-3">
          <p className="text-xs font-semibold text-[#3D5A3E] dark:text-[#6BA368] mb-0.5">🔗 연결된 메모 {linked.length}</p>
          {linked.map((n) => renderItem(n))}
        </div>
      )}
      {byTag.length > 0 && (
        <div className="border-l-2 border-[#C4933F]/50 pl-3">
          <p className="text-xs font-semibold text-[#8A6420] dark:text-[#E0B868] mb-0.5">🏷 같은 태그 메모 {byTag.length}</p>
          {tagShown.map((r) => renderItem(r.note, r.shared.map((t) => `#${t}`).join(" ")))}
          {byTag.length > COLLAPSED_TAG_ITEMS && (
            <button
              onClick={() => setShowAllTag((v) => !v)}
              className="text-xs py-1 text-gray-500 dark:text-gray-400 hover:text-[#8A6420]"
            >
              {showAllTag ? "접기" : `${byTag.length - COLLAPSED_TAG_ITEMS}개 더 보기`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
