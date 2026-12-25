// 이 파일이 하는 일: 메모 하나를 다른 메모(책 메모·외부 메모·일기)와 연결/해제하는 선택 창
// 메모 상세(z 55) 위에 뜨므로 기본 z 60
"use client";

import { useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Empty, Sheet, Tabs } from "@/components/ui/kit";
import type { ReadingNote } from "@/types/database";
import { noteOriginLabel } from "@/lib/notes";
import { plainNoteText } from "@/lib/wikilinks";
import { noteKind, type NoteKind } from "@/lib/journal";

type Filter = "all" | NoteKind;

interface Props {
  sourceNote: ReadingNote;
  notes: ReadingNote[];               // 사용자 메모 전체
  bookTitleById: Map<string, string>;
  linkedIds: Set<string>;             // sourceNote와 이미 연결된 메모 id
  onToggle: (targetId: string, currentlyLinked: boolean) => Promise<void>;
  onClose: () => void;
  z?: number;
}

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "book", label: "책 메모" },
  { id: "external", label: "외부" },
  { id: "journal", label: "일기" },
];
const PAGE = 50; // 메모가 아주 많아도 느려지지 않게 나눠 보여 준다

export function LinkPickerModal({ sourceNote, notes, bookTitleById, linkedIds, onToggle, onClose, z = 60 }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다 (state는 그때까지 옛 값이라 막지 못한다)
  const [limit, setLimit] = useState(PAGE);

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
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(targetId);
    try {
      await onToggle(targetId, linkedIds.has(targetId));
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  return (
    <Sheet title="메모 연결" variant="full" z={z} onClose={onClose}>
      <p className="line-clamp-2 break-words text-[14px] text-muted">{plainNoteText(sourceNote.content)}</p>
      <div className="bq-search mt-4">
        <Icon name="search" size={19} />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
          placeholder="내용이나 책 제목으로 찾기"
          aria-label="이을 메모 찾기"
        />
      </div>
      <Tabs
        className="mt-2"
        label="메모 종류"
        options={FILTERS}
        value={filter}
        onChange={(f) => {
          setFilter(f);
          setLimit(PAGE);
        }}
      />

      {candidates.length === 0 ? (
        <Empty>이을 메모가 없어요</Empty>
      ) : (
        <>
          {candidates.slice(0, limit).map((n) => {
            const linked = linkedIds.has(n.id);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => handleToggle(n.id)}
                disabled={busyId !== null}
                aria-pressed={linked}
                className="block w-full border-b border-hair py-3.5 text-left last:border-b-0"
              >
                <span className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate text-muted">{noteOriginLabel(n, bookTitleById)}</span>
                  <span className={`flex flex-none items-center gap-1 font-semibold ${linked ? "text-accent" : "text-muted"}`}>
                    <Icon name={linked ? "check" : "plus"} size={16} />
                    {busyId === n.id ? "바꾸는 중…" : linked ? "연결됨" : "연결"}
                  </span>
                </span>
                <span className="mt-1.5 line-clamp-2 break-words text-[16px] leading-[1.7]">{plainNoteText(n.content)}</span>
              </button>
            );
          })}
          {candidates.length > limit && (
            <button type="button" onClick={() => setLimit((v) => v + PAGE)} className="bq-outline mt-4 w-full">
              더 보기 ({candidates.length - limit}개 남음)
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}
