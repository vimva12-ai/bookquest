// 이 파일이 하는 일: 책 한 권의 메모 창 — 새 메모 쓰기 + 그 책의 메모 목록. editId를 주면 그 메모 고치기만 연다
// 입력창에서 [[ 를 치면(또는 "[[링크]]" 버튼) 다른 메모를 [[링크]]로 넣고, 저장할 때 연결도 만든다
// 저장하면 AI가 태그를 자동으로 붙인다(useNoteGraph.autoTag)
// 입력창 도구 줄: 사진 붙이기 · 글자 읽기(책 사진에서 고른 부분을 글로) · 체크 · [[링크]] (useWritingTools, WikiTextarea). 저장은 평소처럼 직접 누른다
// 쓰던 메모는 계정·책별로 이 기기에 임시 저장돼 창을 닫거나 앱을 다시 열어도 이어 쓴다 (src/components/notes/memo-draft.ts)
// 목록의 메모를 누르면 메모 상세 — 수정·공유·연결·삭제는 거기서 한다 (useNoteWindows)
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MEMO_TEXTAREA, NoteEditSheet } from "@/components/notes/NoteEditSheet";
import { NoteRow } from "@/components/notes/NoteRow";
import { PositionInput } from "@/components/notes/PositionInput";
import { VisibilityButton } from "@/components/notes/VisibilityButton";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import { SPLIT_NOTICE, useMemoDraft } from "@/components/notes/memo-draft";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { useNoteWindows } from "@/components/notes/useNoteWindows";
import { useWritingTools } from "@/components/notes/useWritingTools";
import { Empty, SectionHead, Sheet } from "@/components/ui/kit";
import { parsePosition, usualUnit, type MemoPosition } from "@/lib/memo-position";
import { useMemoTools } from "@/lib/memo-tools";
import { PHOTO_ONLY_TEXT } from "@/lib/rich-text";
import { pinnedFirst } from "@/lib/notes";
import { appendPhotoText } from "@/lib/photo-text";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Book, ReadingNote } from "@/types/database";

interface Props {
  book: Book;
  userId: string;
  books?: Book[];               // 연결된 메모의 책 제목 표시용
  onClose: () => void;
  onMemoCountChange?: () => void;
  startWriting?: boolean;       // 열리자마자 입력창에 커서를 둔다
  editId?: string;              // 이 메모를 고치는 창으로 연다
}

const PAGE = 30;

export function MemoModal(props: Props) {
  // 임시 저장 칸이 책마다 다르므로 책이 바뀌면 새로 그린다
  return props.editId ? <EditOne key={props.editId} {...props} editId={props.editId} /> : <BookMemos key={props.book.id} {...props} />;
}

/** editId로 열었을 때: 메모를 불러와 고치기 창만 보여 준다 */
function EditOne({ book, userId, books, onClose, onMemoCountChange, editId }: Props & { editId: string }) {
  const graph = useNoteGraph(userId);
  const bookTitleById = useMemo(() => titlesOf(books, book), [books, book]);
  // 다시 불러오는 사이 목록에서 빠져도 쓰던 글이 사라지지 않게 처음 찾은 메모를 기억한다
  const [first, setFirst] = useState<ReadingNote | null>(null);
  const live = graph.noteById.get(editId);
  if (live && !first) setFirst(live);
  const note = live ?? first;

  if (!note) {
    return (
      <Sheet title="메모 수정" variant="full" onClose={onClose}>
        <Empty action={graph.loading ? undefined : "닫기"} onAction={onClose}>
          {graph.loading ? "불러오는 중…" : "메모를 찾을 수 없어요"}
        </Empty>
      </Sheet>
    );
  }
  return (
    <NoteEditSheet
      note={note}
      graph={graph}
      bookTitleById={bookTitleById}
      onSaved={onMemoCountChange}
      onClose={onClose}
      z={50}
    />
  );
}

function titlesOf(books: Book[] | undefined, book: Book): Map<string, string> {
  return new Map([...(books ?? []), book].map((b) => [b.id, b.title]));
}

function BookMemos({ book, userId, books, onClose, onMemoCountChange, startWriting }: Props) {
  // 다른 책 메모·외부 메모까지 포함한 전체 메모 (연결·[[링크]]·태그에 쓴다)
  const graph = useNoteGraph(userId);
  const allBooks = useMemo(() => (books?.some((b) => b.id === book.id) ? books : [...(books ?? []), book]), [books, book]);
  const { windows, bookTitleById, openDetail, notify } = useNoteWindows({
    userId,
    books: allBooks,
    graph,
    onMemoChange: onMemoCountChange,
  });

  // 이 책의 메모만 먼저 빠르게 받아 보여 주고, 전체 메모가 도착하면 그쪽을 쓴다 (태그·수정이 바로 반영된다)
  const [early, setEarly] = useState<ReadingNote[] | null>(null);
  const [saved, setSaved] = useState(0); // 전체 목록을 못 받는 동안 저장하면 이 책 메모만 다시 받는다
  useEffect(() => {
    let cancelled = false;
    async function fetchMemos() {
      const { data } = await getSupabaseBrowserClient()
        .from("reading_notes")
        .select("*")
        .eq("user_id", userId)
        .eq("book_id", book.id)
        .order("created_at", { ascending: false });
      if (!cancelled && data) setEarly(data as ReadingNote[]);
    }
    void fetchMemos();
    return () => {
      cancelled = true;
    };
  }, [userId, book.id, saved]);
  const memos = useMemo(
    () => {
      const list = graph.loaded ? graph.notes.filter((n) => n.source === "book" && n.book_id === book.id) : early;
      return list && pinnedFirst(list);
    },
    [graph.loaded, graph.notes, early, book.id]
  );
  const [limit, setLimit] = useState(PAGE);

  // 입력 상태 (임시 저장됨)
  const { draft, update, addPhoto, send, status } = useMemoDraft(userId, book.id);
  const bookUnit = useMemo(() => usualUnit(memos ?? []), [memos]);
  const unit = draft.unit ?? bookUnit;
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다 (state는 그때까지 옛 값이라 막지 못한다)

  const canAttach = useMemoTools() === true;
  const writing = useWritingTools({
    userId,
    photos: draft.photos,
    canAttach,
    onAddPhoto: addPhoto,
    onRemovePhoto: (path) => update((now) => ({ photos: now.photos.filter((x) => x !== path) })),
    onReadText: (text) => update((now) => ({ content: appendPhotoText(now.content, text) })), // 쓰던 글은 지우지 않고 다음 줄에 이어 붙인다
    onNotice: notify,
    busy: saving,
  });
  const canSave = (draft.content.trim() !== "" || draft.photos.length > 0) && !writing.uploading && !saving;

  async function handleAdd() {
    if (!canSave || savingRef.current) return;
    const position = parsePosition(unit, draft.position);
    if ("error" in position) {
      notify(position.error);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await saveMemo(draft.content.trim() || PHOTO_ONLY_TEXT, position);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function saveMemo(text: string, position: MemoPosition) {
    const { result, split } = await send((sent) => ({
      user_id: userId,
      source: "book",
      book_id: book.id,
      content: text,
      page: position.page,
      ...(position.percent !== null ? { percent: position.percent } : {}),
      ...(sent.photos.length > 0 ? { photos: sent.photos } : {}),
      is_public: sent.isPublic,
    }));
    if (result.state !== "saved") {
      notify("메모를 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요");
      return;
    }
    const failed = await graph.linkRefs(result.note.id, text);
    if (!(await graph.reload())) setSaved((v) => v + 1);
    notify(split ? SPLIT_NOTICE : failed ? "저장했어요. [[링크]] 일부는 잇지 못했어요" : "메모를 남겼어요");
    onMemoCountChange?.();
    void graph.autoTag([result.note.id]); // 태그는 뒤에서 (몇 초) — 끝나면 목록에 나타난다
  }

  return (
    <Sheet title={book.title} variant="full" busy={saving} closeOnOutside={false} onClose={() => writing.close(onClose)}>
      <WikiTextarea
        value={draft.content}
        onChange={(content) => update({ content })}
        notes={graph.notes}
        bookTitleById={bookTitleById}
        autoFocus={startWriting}
        label="새 메모"
        placeholder="남겨 두고 싶은 문장이나 생각을 적어 보세요"
        rows={6}
        className={MEMO_TEXTAREA}
        tools={writing.tools}
      />
      {writing.photoRow}

      <div className="flex min-h-[68px] flex-wrap items-center justify-between gap-x-3 border-t border-hair py-2.5">
        <PositionInput
          unit={unit}
          text={draft.position}
          onUnitChange={(next) => update({ unit: next })}
          onTextChange={(position) => update((now) => ({ position, unit: now.unit ?? unit }))} // 보이던 단위도 함께 남긴다 (이어 쓸 때 37%가 37쪽이 되지 않게)
        />
        <VisibilityButton isPublic={draft.isPublic} onChange={(isPublic) => update({ isPublic })} />
      </div>
      <button type="button" onClick={handleAdd} disabled={!canSave} className="bq-btn w-full">
        {saving ? "저장하는 중…" : "메모 저장하기"}
      </button>
      <p className="mt-2 text-[13px] text-muted">{status ?? "저장하면 태그가 자동으로 붙고, 같은 태그의 메모와 이어져요"}</p>

      <section className="mt-6 border-t-2 border-ink">
        <SectionHead title="이 책의 메모" count={memos?.length} />
        {memos === null && graph.failed ? (
          <Empty action="다시 불러오기" onAction={() => void graph.reload()}>
            메모를 불러오지 못했어요
          </Empty>
        ) : memos === null ? (
          <p className="py-[38px] text-center text-muted">불러오는 중…</p>
        ) : memos.length === 0 ? (
          <Empty>
            아직 메모가 없어요.
            <br />
            밑줄 긋고 싶은 문장부터 적어 보세요.
          </Empty>
        ) : (
          <>
            {memos.slice(0, limit).map((memo) => (
              <NoteRow
                key={memo.id}
                note={memo}
                bookTitleById={bookTitleById}
                refIndex={graph.refIndex}
                onOpen={openDetail}
                inBook
                linkCount={graph.linkMap.get(memo.id)?.size}
                pending={graph.taggingIds.has(memo.id)}
              />
            ))}
            {memos.length > limit && (
              <button type="button" onClick={() => setLimit((v) => v + PAGE)} className="bq-outline mt-4 w-full">
                더 보기 ({memos.length - limit}개 남음)
              </button>
            )}
          </>
        )}
      </section>

      {writing.windows}
      {windows}
    </Sheet>
  );
}
