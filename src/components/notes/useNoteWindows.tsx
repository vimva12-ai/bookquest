// 이 파일이 하는 일: 메모 상세와 거기서 이어지는 창·동작을 한데 모은 훅 — 상세 → 수정 / 연결 관리 / 책으로 옮기기(8초 되돌리기) / 삭제
// 노트 탭·책 메모 창(MemoModal)·NoteViewer가 함께 쓴다. 돌려주는 windows를 화면 맨 끝에 그리면 된다
// - 겹치는 순서: 부르는 화면의 창(z) < 상세(z+5) < 수정·연결·옮기기·삭제(z+10) < 알림
// - 저장·삭제는 늘 "지금 그 자리에 있는 메모"일 때만 한다 (책 메모는 book_id, 외부 메모는 source 조건)
//   — 다른 기기에서 옮겼거나 되돌린 메모를 예전 화면에서 고치거나 지우지 않게
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { MoveToBookModal } from "@/components/notes/MoveToBookModal";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { NoteEditSheet } from "@/components/notes/NoteEditSheet";
import { NoteToast } from "@/components/notes/NoteToast";
import { offerUndo } from "@/components/notes/UndoDelete";
import type { NoteGraphState } from "@/components/notes/useNoteGraph";
import { Empty, Sheet } from "@/components/ui/kit";
import { usualUnit, type MemoPosition } from "@/lib/memo-position";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, ReadingNote } from "@/types/database";

const UNDO_MOVE_MS = 8000; // 책으로 옮긴 뒤 "되돌리기"를 보여 주는 시간
const GONE = "다른 곳에서 이미 옮겼거나 지운 메모예요";

interface Options {
  userId: string;
  books: Book[];
  graph: NoteGraphState;
  z?: number; // 부르는 화면의 창 높이
  initialNoteId?: string; // 처음부터 이 메모의 상세를 연 채로 시작한다
  onDetailClosed?: () => void;
  onMemoChange?: () => void; // 책 메모가 바뀌었을 때 (서재 카드의 메모 수·메모 퀘스트 갱신)
  onOpenBook?: (bookId: string) => void;
  onTagClick?: (tag: string) => void;
  onBookTagClick?: (bookId: string) => void;
  onOpenDay?: (date: string) => void; // 일기 상세에서 그날의 기록으로
}

export function useNoteWindows({
  userId,
  books,
  graph,
  z = 50,
  initialNoteId,
  onDetailClosed,
  onMemoChange,
  onOpenBook,
  onTagClick,
  onBookTagClick,
  onOpenDay,
}: Options) {
  const { notes, linkMap, noteById, refIndex, tagIndex, taggingIds, loading, reload, toggleLink } = graph;
  const bookTitleById = useMemo(() => new Map(books.map((b) => [b.id, b.title])), [books]);

  const [detailId, setDetailId] = useState<string | null>(initialNoteId ?? null);
  const [pickerId, setPickerId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReadingNote | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null); // 책으로 옮길 외부 메모
  const [moved, setMoved] = useState<{ noteId: string; book: Book; isPublic: boolean } | null>(null); // 방금 옮긴 메모 (되돌리기용. isPublic = 옮기기 전 공개 여부)
  const [deleting, setDeleting] = useState<ReadingNote | null>(null);
  const [closeAfterDelete, setCloseAfterDelete] = useState(false); // 지우면 상세에 돌아갈 메모가 없다
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다 (state는 그때까지 옛 값이라 막지 못한다)
  const [toast, setToast] = useState("");

  const pickerNote = pickerId ? noteById.get(pickerId) : undefined;
  const movingNote = movingId ? noteById.get(movingId) : undefined;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => setMoved(null), UNDO_MOVE_MS);
    return () => clearTimeout(t);
  }, [moved]);

  function closeDetail() {
    setDetailId(null);
    onDetailClosed?.();
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerId) return;
    const message = await toggleLink(pickerId, targetId, currentlyLinked);
    if (message) setToast(message);
  }

  async function handleDelete() {
    if (!deleting || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await deleteNote(deleting);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function deleteNote(note: ReadingNote) {
    // 연결(note_links)은 DB에서 ON DELETE CASCADE로 함께 삭제됨
    const query = getSupabaseBrowserClient().from("reading_notes").delete().eq("id", note.id);
    const { data, error } = await (
      note.source === "book" ? query.eq("book_id", note.book_id!) : query.eq("source", "external")
    ).select("id");
    setDeleting(null);
    if (error) {
      setToast("삭제하지 못했어요");
      return;
    }
    if (!data?.length) setToast(GONE);
    else if (note.rev !== undefined) offerUndo(note.id, "메모"); // 휴지통이 있는 DB
    else setToast("메모를 지웠어요");
    if (moved?.noteId === note.id) setMoved(null); // 지운 메모는 되돌릴 수 없다
    // 이어진 메모를 따라왔으면 상세가 그 앞 메모로 돌아간다. 돌아갈 메모가 없으면 닫는다
    if (closeAfterDelete) closeDetail();
    await reload();
    if (note.source === "book") onMemoChange?.();
  }

  async function handlePin(note: ReadingNote, on: boolean) {
    const ok = await graph.setPinned(note, on);
    setToast(!ok ? "바꾸지 못했어요. 잠시 뒤 다시 눌러 주세요" : on ? "맨 위에 고정했어요" : "고정을 풀었어요");
    if (ok && note.source === "book") onMemoChange?.();
  }

  // 체크를 바꾸면 뒤에 있는 책 상세·오늘 화면의 메모도 맞춘다
  const handleCheck: NoteGraphState["toggleCheck"] = async (noteId, ...item) => {
    const message = await graph.toggleCheck(noteId, ...item);
    if (!message && noteById.get(noteId)?.source === "book") onMemoChange?.();
    return message;
  };

  // 외부 메모 → 책 메모. 외부 메모일 때만 바뀌므로 다른 기기에서 이미 옮겼거나 지웠으면 0줄이 된다
  async function handleMove(noteId: string, book: Book, position: MemoPosition): Promise<string | null> {
    const { data, error } = await getSupabaseBrowserClient()
      .from("reading_notes")
      .update({
        source: "book",
        book_id: book.id,
        page: position.page,
        ...(position.percent !== null ? { percent: position.percent } : {}),
      })
      .eq("id", noteId)
      .eq("user_id", userId)
      .eq("source", "external")
      .select("id");
    if (error) return "옮기지 못했어요. 잠시 뒤 다시 눌러 주세요";
    await reload(); // 새 위치가 보인 다음에 창을 닫는다 — 바로 수정을 누르면 옮기기 전 값으로 열려 위치가 지워진다
    setMovingId(null);
    if (data?.length) setMoved({ noteId, book, isPublic: noteById.get(noteId)?.is_public ?? false });
    else setToast(GONE);
    onMemoChange?.();
    return null;
  }

  // 방금 옮긴 메모를 다시 외부 메모로 (그사이 다른 책으로 바뀌었거나 지워졌으면 건드리지 않는다)
  async function handleUndoMove() {
    if (!moved || busyRef.current) return;
    busyRef.current = true;
    try {
      await undoMove(moved);
    } finally {
      busyRef.current = false;
    }
  }

  async function undoMove({ noteId, book, isPublic }: { noteId: string; book: Book; isPublic: boolean }) {
    setMoved(null);
    const { data, error } = await getSupabaseBrowserClient()
      .from("reading_notes")
      .update({
        source: "external",
        book_id: null,
        page: null,
        is_public: isPublic, // 외부 메모 화면에는 공개 버튼이 없어서, 그사이 공개로 바꿨어도 옮기기 전으로 돌린다
        ...(noteById.get(noteId)?.percent !== undefined ? { percent: null } : {}),
      })
      .eq("id", noteId)
      .eq("user_id", userId)
      .eq("source", "book")
      .eq("book_id", book.id)
      .select("id");
    setToast(!error && data?.length ? "책으로 옮기기 전으로 되돌렸어요" : "되돌리지 못했어요");
    await reload();
    onMemoChange?.();
  }

  // 다른 화면으로 넘어가는 동작은 상세 창을 먼저 닫는다
  function leaveDetail<T>(run: ((value: T) => void) | undefined) {
    if (!run) return undefined;
    return (value: T) => {
      setDetailId(null);
      run(value);
    };
  }

  const windows = (
    <>
      {detailId && loading && (
        <Sheet title="메모" variant="full" z={z + 5} onClose={closeDetail}>
          <p className="py-[38px] text-center text-muted">불러오는 중…</p>
        </Sheet>
      )}
      {detailId && graph.failed && (
        <Sheet title="메모" variant="full" z={z + 5} onClose={closeDetail}>
          <Empty action="다시 불러오기" onAction={() => void reload()}>
            메모를 불러오지 못했어요
          </Empty>
        </Sheet>
      )}
      {detailId && graph.loaded && (
        <NoteDetailModal
          key={`detail-${detailId}`} // 고치기 창과 같은 메모일 때 key가 겹치면 React가 옛 창을 남긴다 → 앞말을 붙인다
          noteId={detailId}
          notes={notes}
          linkMap={linkMap}
          noteById={noteById}
          refIndex={refIndex}
          bookTitleById={bookTitleById}
          tagIndex={tagIndex}
          taggingIds={taggingIds}
          onLink={setPickerId}
          onEdit={setEditing}
          onDelete={(note, last) => {
            setCloseAfterDelete(last);
            setDeleting(note);
          }}
          onMove={(note) => setMovingId(note.id)}
          onOpenBook={leaveDetail(onOpenBook)}
          onTagClick={leaveDetail(onTagClick)}
          onBookTagClick={leaveDetail(onBookTagClick)}
          onOpenDay={leaveDetail(onOpenDay)}
          onCheck={handleCheck}
          onPin={(note, on) => void handlePin(note, on)}
          onClose={closeDetail}
          z={z + 5}
        />
      )}

      {editing && (
        <NoteEditSheet
          key={`edit-${editing.id}`}
          note={noteById.get(editing.id) ?? editing}
          graph={graph}
          bookTitleById={bookTitleById}
          onSaved={editing.source === "book" ? onMemoChange : undefined}
          onClose={() => setEditing(null)}
          z={z + 10}
        />
      )}

      {pickerNote && (
        <LinkPickerModal
          sourceNote={pickerNote}
          notes={notes}
          bookTitleById={bookTitleById}
          linkedIds={linkMap.get(pickerNote.id) ?? new Set()}
          onToggle={handleToggleLink}
          onClose={() => setPickerId(null)}
          z={z + 10}
        />
      )}

      {movingNote && (
        <MoveToBookModal
          note={movingNote}
          books={books}
          unitForBook={(bookId) => usualUnit(notes.filter((n) => n.book_id === bookId))}
          onMove={(book, position) => handleMove(movingNote.id, book, position)}
          onClose={() => setMovingId(null)}
          z={z + 10}
        />
      )}

      {deleting && (
        <Sheet title="이 메모를 지울까요?" variant="confirm" z={z + 10} busy={busy} onClose={() => setDeleting(null)}>
          <p className="line-clamp-3 break-words border-l-2 border-line pl-3 leading-[1.75] text-muted">{plainNoteText(deleting.content)}</p>
          <p className="mt-3 text-[14px] text-muted">
            {deleting.rev !== undefined
              ? "휴지통에 30일 동안 남아 있어서 되돌릴 수 있어요."
              : "지운 메모는 되돌릴 수 없어요. 다른 메모와의 연결도 함께 사라져요."}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setDeleting(null)} disabled={busy} className="bq-outline">
              취소
            </button>
            <button type="button" onClick={handleDelete} disabled={busy} className="bq-btn-danger">
              {busy ? "지우는 중…" : "삭제"}
            </button>
          </div>
        </Sheet>
      )}

      {/* "되돌리기"가 떠 있으면 다른 알림은 같은 상자에 함께 보여 준다 (서로 가리지 않게) */}
      {moved ? (
        <NoteToast>
          <span className="min-w-0">
            {toast && <span className="block">{toast}</span>}
            <span className="line-clamp-2 break-words">「{moved.book.title}」 메모로 옮겼어요</span>
          </span>
          <button type="button" onClick={handleUndoMove} className="-my-2 min-h-11 flex-none px-1 font-semibold underline underline-offset-4">
            되돌리기
          </button>
        </NoteToast>
      ) : (
        toast && <NoteToast>{toast}</NoteToast>
      )}
    </>
  );

  return { windows, bookTitleById, openDetail: setDetailId, closeDetail, openPicker: setPickerId, notify: setToast };
}
