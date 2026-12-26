// 이 파일이 하는 일: 오늘 화면·책 상세에서 메모 하나(상세) 또는 책 한 권의 메모(연결해서 읽기)를 여는 얇은 묶음
// 메모 전체는 여기서 따로 불러온다 (useNoteGraph). 수정·삭제·연결·옮기기는 useNoteWindows가 맡는다
"use client";

import { TagThreadModal } from "@/components/notes/TagThreadModal";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { useNoteWindows } from "@/components/notes/useNoteWindows";
import { Empty, Sheet } from "@/components/ui/kit";
import type { Book } from "@/types/database";

interface Props {
  userId: string;
  books: Book[];
  open: { kind: "note"; id: string } | { kind: "book"; bookId: string };
  onClose: () => void;
  onMemoChange?: () => void;
  onOpenDay?: (date: string) => void; // 일기 상세에서 그날의 기록으로
}

export function NoteViewer({ userId, books, open, onClose, onMemoChange, onOpenDay }: Props) {
  const graph = useNoteGraph(userId);
  const isNote = open.kind === "note";
  const { windows, bookTitleById, openDetail } = useNoteWindows({
    userId,
    books,
    graph,
    initialNoteId: isNote ? open.id : undefined,
    onDetailClosed: isNote ? onClose : undefined,
    onMemoChange,
    onOpenDay,
  });

  return (
    <>
      {!isNote &&
        (graph.loading ? (
          <Sheet title="연결해서 읽기" variant="full" onClose={onClose}>
            <p className="py-[38px] text-center text-muted">불러오는 중…</p>
          </Sheet>
        ) : graph.failed ? (
          <Sheet title="연결해서 읽기" variant="full" onClose={onClose}>
            <Empty action="다시 불러오기" onAction={() => void graph.reload()}>
              메모를 불러오지 못했어요
            </Empty>
          </Sheet>
        ) : (
          <TagThreadModal
            notes={graph.notes}
            refIndex={graph.refIndex}
            bookTitleById={bookTitleById}
            initialTags={[]}
            bookId={open.bookId}
            bookPages={books.find((b) => b.id === open.bookId)?.total_pages}
            onOpen={openDetail}
            onClose={onClose}
          />
        ))}
      {windows}
    </>
  );
}
