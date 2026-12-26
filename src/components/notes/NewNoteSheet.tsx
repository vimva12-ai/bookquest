// 이 파일이 하는 일: 노트 탭·오늘 화면의 "메모 쓰기" — 어느 책에 쓸지 고르는 창(WriteWhereSheet)과 책 없이 쓰는 메모 창(LooseNoteSheet)
// - 책 메모는 고른 책의 MemoModal에서 쓴다. 읽는 중인 책을 먼저 보여 주고, 다른 책은 펼쳐서 고른다
// - 책 없이 쓴 메모는 외부 메모(source='external', source_app='manual')로 저장한다. 퀘스트·EXP에는 반영하지 않는다
// - 쓰던 글은 이 기기에 임시 저장돼 창을 닫아도 이어 쓴다 (memo-draft.ts)
"use client";

import { useRef, useState } from "react";
import { MEMO_TEXTAREA } from "@/components/notes/NoteEditSheet";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import { NO_BOOK_SLOT, SHARED_SLOT, SPLIT_NOTICE, useMemoDraft } from "@/components/notes/memo-draft";
import type { NoteGraphState } from "@/components/notes/useNoteGraph";
import { useWritingTools } from "@/components/notes/useWritingTools";
import { Icon } from "@/components/ui/Icon";
import { Cover, RowButton, Sheet } from "@/components/ui/kit";
import { useMemoTools } from "@/lib/memo-tools";
import { PHOTO_ONLY_TEXT } from "@/lib/rich-text";
import { appendPhotoText } from "@/lib/photo-text";
import type { Book } from "@/types/database";

function BookRow({ book, onPick }: { book: Book; onPick: (book: Book) => void }) {
  return (
    <button type="button" onClick={() => onPick(book)} className="bq-item">
      <Cover url={book.cover_url} width={34} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words font-semibold">{book.title}</span>
        {book.author && <span className="block truncate text-[13px] text-muted">{book.author}</span>}
      </span>
      <Icon name="right" size={16} />
    </button>
  );
}

export function WriteWhereSheet({
  books,
  onPickBook,
  onPickNone,
  onClose,
}: {
  books: Book[];
  onPickBook: (book: Book) => void;
  onPickNone: () => void;
  onClose: () => void;
}) {
  const [showOthers, setShowOthers] = useState(false);
  const reading = books.filter((b) => b.status === "reading");
  const others = books.filter((b) => b.status !== "reading");
  return (
    <Sheet title="어디에 쓸까요?" onClose={onClose}>
      {reading.map((b) => (
        <BookRow key={b.id} book={b} onPick={onPickBook} />
      ))}
      <RowButton icon="notes" title="책 없이 쓰기" sub="책과 상관없는 생각이나 문장" onClick={onPickNone} />
      {others.length > 0 && !showOthers && (
        <RowButton icon="library" title="다른 책 고르기" end={<Icon name="down" size={16} />} onClick={() => setShowOthers(true)} />
      )}
      {showOthers && others.map((b) => <BookRow key={b.id} book={b} onPick={onPickBook} />)}
    </Sheet>
  );
}

export function LooseNoteSheet({
  userId,
  graph,
  bookTitleById,
  slot = NO_BOOK_SLOT,
  onNotice,
  onClose,
}: {
  userId: string;
  graph: NoteGraphState;
  bookTitleById: Map<string, string>;
  slot?: string; // 임시 저장 칸. SHARED_SLOT이면 다른 앱에서 공유로 받은 글이다
  onNotice: (message: string) => void;
  onClose: () => void;
}) {
  const { draft, update, addPhoto, send, status } = useMemoDraft(userId, slot);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다 (state는 그때까지 옛 값이라 막지 못한다)

  const canAttach = useMemoTools() === true;
  const writing = useWritingTools({
    userId,
    photos: draft.photos,
    canAttach,
    onAddPhoto: addPhoto,
    onRemovePhoto: (path) => update((now) => ({ photos: now.photos.filter((x) => x !== path) })),
    onReadText: (text) => update((now) => ({ content: appendPhotoText(now.content, text) })),
    onNotice,
    busy: saving,
  });
  const canSave = (draft.content.trim() !== "" || draft.photos.length > 0) && !writing.uploading && !saving;

  async function handleSave() {
    if (!canSave || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await saveNote(draft.content.trim() || PHOTO_ONLY_TEXT);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function saveNote(text: string) {
    const { result, split } = await send((sent) => ({
      user_id: userId,
      book_id: null,
      content: text,
      page: null,
      is_public: false,
      source: "external",
      source_app: "manual",
      ...(sent.photos.length > 0 ? { photos: sent.photos } : {}),
    }));
    if (result.state !== "saved") {
      onNotice("메모를 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요");
      return;
    }
    const failed = await graph.linkRefs(result.note.id, text);
    onNotice(split ? SPLIT_NOTICE : failed ? "저장했어요. [[링크]] 일부는 잇지 못했어요" : "메모를 남겼어요");
    await graph.reload();
    void graph.autoTag([result.note.id]);
    onClose();
  }

  return (
    <Sheet title={slot === SHARED_SLOT ? "공유받은 글" : "책 없이 쓰기"} variant="full" busy={saving} closeOnOutside={false} onClose={() => writing.close(onClose)}>
      <WikiTextarea
        value={draft.content}
        onChange={(content) => update({ content })}
        notes={graph.notes}
        bookTitleById={bookTitleById}
        autoFocus
        label="새 메모"
        placeholder="책과 상관없는 생각을 적어 보세요"
        rows={7}
        className={MEMO_TEXTAREA}
        tools={writing.tools}
      />
      {writing.photoRow}
      <button type="button" onClick={handleSave} disabled={!canSave} className="bq-btn mt-4 w-full">
        {saving ? "저장하는 중…" : "메모 저장하기"}
      </button>
      <p className="mt-2 text-[13px] text-muted">{slot === SHARED_SLOT && status ? "내용을 확인하고 저장해 주세요. 저장하기 전에는 이 기기에만 있어요" : status ?? "저장하면 태그가 자동으로 붙어요. 나중에 책으로 옮길 수도 있어요"}</p>
      {writing.windows}
    </Sheet>
  );
}
