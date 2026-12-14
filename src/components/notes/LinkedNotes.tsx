// 이 파일이 하는 일: 메모 카드 아래에 "연결된 메모" 목록을 보여준다 (탭하면 전체 내용 펼침)
"use client";

import { useState } from "react";
import type { ReadingNote } from "@/types/database";
import { noteOriginLabel } from "@/lib/notes";

interface Props {
  linkedIds: Set<string> | undefined;
  noteById: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
}

export function LinkedNotes({ linkedIds, noteById, bookTitleById }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const linked = linkedIds
    ? [...linkedIds].map((id) => noteById.get(id)).filter((n): n is ReadingNote => Boolean(n))
    : [];
  if (linked.length === 0) return null;

  return (
    <div className="mt-2 pt-2 border-t border-gray-200/70 dark:border-gray-700/60">
      <p className="text-[10px] font-medium text-[#3D5A3E] dark:text-[#6BA368] mb-1">
        🔗 연결된 메모 {linked.length}
      </p>
      <div className="flex flex-col gap-1">
        {linked.map((n) => {
          const expanded = expandedId === n.id;
          return (
            <button
              key={n.id}
              onClick={() => setExpandedId(expanded ? null : n.id)}
              className="text-left rounded-lg px-2 py-1.5 bg-white/70 dark:bg-[#242B24] hover:bg-white dark:hover:bg-[#2C352C] transition-colors"
            >
              <span className="block text-[10px] text-gray-400 dark:text-gray-500 truncate">
                {n.source === "external" ? "📥" : "📖"} {noteOriginLabel(n, bookTitleById)}
              </span>
              <span
                className={`block text-xs text-gray-600 dark:text-gray-300 break-words ${
                  expanded ? "whitespace-pre-wrap" : "line-clamp-1"
                }`}
              >
                {n.content}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
