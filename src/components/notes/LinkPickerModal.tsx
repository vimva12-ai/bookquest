// 이 파일이 하는 일: 메모 하나를 다른 메모(책 메모·외부 메모·일기)와 연결/해제하는 선택 모달
// MemoModal(z-50) 위에 뜨므로 z-[60]
"use client";

import { useMemo, useState } from "react";
import type { ReadingNote } from "@/types/database";
import { noteOriginLabel } from "@/lib/notes";
import { plainNoteText } from "@/lib/wikilinks";
import { noteIcon, noteKind, type NoteKind } from "@/lib/journal";

type Filter = "all" | NoteKind;

interface Props {
  sourceNote: ReadingNote;
  notes: ReadingNote[];               // 사용자 메모 전체
  bookTitleById: Map<string, string>;
  linkedIds: Set<string>;             // sourceNote와 이미 연결된 메모 id
  onToggle: (targetId: string, currentlyLinked: boolean) => Promise<void>;
  onClose: () => void;
}

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "book", label: "📖 책 메모" },
  { id: "external", label: "📥 외부 메모" },
  { id: "journal", label: "📔 일기" },
];

export function LinkPickerModal({ sourceNote, notes, bookTitleById, linkedIds, onToggle, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes
      .filter((n) => n.id !== sourceNote.id)
      .filter((n) => filter === "all" || noteKind(n) === filter)
      .filter((n) => {
        if (!q) return true;
        const haystack = `${plainNoteText(n.content)} ${noteOriginLabel(n, bookTitleById)}`.toLowerCase();
        return haystack.includes(q);
      })
      // 이미 연결된 메모를 위로 (notes는 최신순으로 들어옴)
      .sort((a, b) => Number(linkedIds.has(b.id)) - Number(linkedIds.has(a.id)));
  }, [notes, sourceNote.id, filter, query, bookTitleById, linkedIds]);

  async function handleToggle(targetId: string) {
    if (busyId) return;
    setBusyId(targetId);
    try {
      await onToggle(targetId, linkedIds.has(targetId));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[85vh] bg-white dark:bg-[#242B24] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-start justify-between px-4 pt-4 pb-2 border-b border-gray-100 dark:border-gray-800">
          <div className="min-w-0">
            <h2 className="font-bold text-gray-800 dark:text-gray-100 text-sm">🔗 메모 연결</h2>
            <p className="text-xs text-gray-400 dark:text-gray-500 line-clamp-2 break-words">
              {plainNoteText(sourceNote.content)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-lg flex-shrink-0 ml-2"
          >
            ✕
          </button>
        </div>

        {/* 검색 + 필터 */}
        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800 flex flex-col gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="내용이나 책 제목으로 찾기"
            className="w-full text-sm bg-gray-50 dark:bg-[#1A1F1A] rounded-xl px-3 py-2 focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-200 placeholder:text-gray-300 dark:placeholder:text-gray-600"
          />
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`text-[11px] px-2.5 py-1 rounded-full transition-colors ${
                  filter === f.id
                    ? "bg-[#3D5A3E] text-white dark:bg-[#6BA368] dark:text-[#1A1F1A]"
                    : "bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* 후보 목록 */}
        <div className="flex-1 overflow-y-auto px-4 py-3 scrollbar-hide">
          {candidates.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-6">연결할 메모가 없습니다</p>
          ) : (
            <div className="flex flex-col gap-2">
              {candidates.map((n) => {
                const linked = linkedIds.has(n.id);
                return (
                  <button
                    key={n.id}
                    onClick={() => handleToggle(n.id)}
                    disabled={busyId !== null}
                    className={`text-left rounded-xl px-3 py-2.5 border transition-colors disabled:opacity-60 ${
                      linked
                        ? "border-[#5B8C5A] bg-[#5B8C5A]/10 dark:bg-[#5B8C5A]/15"
                        : "border-transparent bg-gray-50 dark:bg-[#1A1F1A] hover:border-gray-200 dark:hover:border-gray-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
                        {noteIcon(n)} {noteOriginLabel(n, bookTitleById)}
                      </span>
                      <span
                        className={`text-[10px] flex-shrink-0 font-medium ${
                          linked ? "text-[#3D5A3E] dark:text-[#6BA368]" : "text-gray-400"
                        }`}
                      >
                        {busyId === n.id ? "..." : linked ? "✓ 연결됨" : "+ 연결"}
                      </span>
                    </div>
                    <p className="text-xs text-gray-700 dark:text-gray-300 mt-1 line-clamp-2 break-words">
                      {plainNoteText(n.content)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
