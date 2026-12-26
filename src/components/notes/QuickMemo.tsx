// 이 파일이 하는 일: 오늘 화면의 빠른 메모와 다른 앱에서 공유로 받은 글 — 책 없이 쓰는 메모 창을 바로 연다
// 메모 전체([[링크]]·태그에 필요)는 여기서 따로 불러온다. 받기 전에도 글은 바로 쓸 수 있다
"use client";

import { useMemo } from "react";
import { LooseNoteSheet } from "@/components/notes/NewNoteSheet";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import type { Book } from "@/types/database";

export function QuickMemo({ userId, books, slot, onNotice, onClose }: { userId: string; books: Book[]; slot: string; onNotice: (message: string) => void; onClose: () => void }) {
  const graph = useNoteGraph(userId);
  const bookTitleById = useMemo(() => new Map(books.map((b) => [b.id, b.title])), [books]);
  return <LooseNoteSheet userId={userId} graph={graph} bookTitleById={bookTitleById} slot={slot} onNotice={onNotice} onClose={onClose} />;
}
