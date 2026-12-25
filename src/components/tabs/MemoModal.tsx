// 이 파일이 하는 일: 책 한 권의 메모 창 — 새 메모 쓰기 + 그 책의 메모 목록. editId를 주면 그 메모 고치기만 연다
// 입력창에서 [[ 를 치면(또는 "[[링크]]" 버튼) 다른 메모를 [[링크]]로 넣고, 저장할 때 연결도 만든다
// 저장하면 AI가 태그를 자동으로 붙인다(useNoteGraph.autoTag)
// "사진에서 가져오기"로 책 사진을 고르면 PhotoTextModal에서 고른 부분의 글자를 읽어 입력창에 넣는다 (저장은 평소처럼 직접 누른다)
// 쓰던 메모는 계정·책별로 이 기기에 임시 저장돼 창을 닫거나 앱을 다시 열어도 이어 쓴다 (src/components/notes/memo-draft.ts)
// 목록의 메모를 누르면 메모 상세 — 수정·공유·연결·삭제는 거기서 한다 (useNoteWindows)
"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { MEMO_TEXTAREA, NoteEditSheet } from "@/components/notes/NoteEditSheet";
import { NoteRow } from "@/components/notes/NoteRow";
import { PhotoTextModal } from "@/components/notes/PhotoTextModal";
import { PositionInput } from "@/components/notes/PositionInput";
import { VisibilityButton } from "@/components/notes/VisibilityButton";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import { useMemoDraft } from "@/components/notes/memo-draft";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { useNoteWindows } from "@/components/notes/useNoteWindows";
import { Icon } from "@/components/ui/Icon";
import { Empty, SectionHead, Sheet } from "@/components/ui/kit";
import { parsePosition, usualUnit, type MemoPosition } from "@/lib/memo-position";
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
    () => (graph.loaded ? graph.notes.filter((n) => n.source === "book" && n.book_id === book.id) : early),
    [graph.loaded, graph.notes, early, book.id]
  );
  const [limit, setLimit] = useState(PAGE);

  // 입력 상태 (임시 저장됨)
  const { draft, update, clearSent, status } = useMemoDraft(userId, book.id);
  const bookUnit = useMemo(() => usualUnit(memos ?? []), [memos]);
  const unit = draft.unit ?? bookUnit;
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다 (state는 그때까지 옛 값이라 막지 못한다)

  // 사진에서 글 가져오기 — 고른 사진은 이 창이 열려 있는 동안 기억해서, 같은 사진에서 여러 군데를 차례로 가져올 수 있다
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoUrlRef = useRef<string | null>(null); // 지울 때 쓰는 최신 object URL
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoText, setPhotoText] = useState(""); // 사진에서 읽어 두고 아직 메모에 넣지 않은 글 ("다른 사진"을 골라도 남는다)
  const [photoTruncated, setPhotoTruncated] = useState(false); // 그 글의 끝이 잘렸을 수 있는지 (글과 함께 남는다)
  useEffect(
    () => () => {
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    },
    []
  );

  function handlePhotoButton() {
    if (saving) return; // 저장이 끝나면 입력창을 비우므로, 그사이 사진 글이 들어가지 않게
    if (photoUrl) setPhotoOpen(true);
    else fileInputRef.current?.click();
  }

  function handlePhotoChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 같은 사진을 다시 골라도 change가 나게
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify("사진 파일을 골라 주세요");
      return;
    }
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const url = URL.createObjectURL(file);
    photoUrlRef.current = url;
    setPhotoUrl(url);
    setPhotoOpen(true);
  }

  function handlePhotoInsert(text: string) {
    // 쓰던 글이 있으면 지우지 않고 다음 줄에 이어 붙인다
    update((now) => ({ content: appendPhotoText(now.content, text) }));
    handlePhotoClose();
  }

  // 닫으면 읽어 둔 글은 버린다 (메모에 넣지 않은 글이 있으면 PhotoTextModal이 먼저 물어본다)
  function handlePhotoClose() {
    setPhotoText("");
    setPhotoTruncated(false);
    setPhotoOpen(false);
  }

  async function handleAdd() {
    const text = draft.content.trim();
    if (!text || savingRef.current) return;
    const position = parsePosition(unit, draft.position);
    if ("error" in position) {
      notify(position.error);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await saveMemo(text, position);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function saveMemo(text: string, position: MemoPosition) {
    const sent = draft; // 저장을 시작할 때 입력창에 있던 것
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase
      .from("reading_notes")
      .insert({
        user_id: userId,
        book_id: book.id,
        content: text,
        page: position.page,
        ...(position.percent !== null ? { percent: position.percent } : {}),
        is_public: sent.isPublic,
      })
      .select("id")
      .single();
    if (error || !data) {
      notify("메모를 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요");
      return;
    }
    clearSent(sent);
    const failed = await graph.linkRefs(data.id, text);
    if (!(await graph.reload())) setSaved((v) => v + 1);
    notify(failed ? "저장했어요. [[링크]] 일부는 잇지 못했어요" : "메모를 남겼어요");
    onMemoCountChange?.();
    void graph.autoTag([data.id]); // 태그는 뒤에서 (몇 초) — 끝나면 목록에 나타난다
  }

  return (
    <Sheet title={book.title} variant="full" busy={saving} closeOnOutside={false} onClose={onClose}>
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
        toolbar={{
          start: (
            <button type="button" onClick={handlePhotoButton} disabled={saving} className="bq-link">
              <Icon name="camera" size={19} />
              사진에서 가져오기
            </button>
          ),
        }}
      />
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handlePhotoChosen} className="hidden" />

      <div className="flex min-h-[68px] flex-wrap items-center justify-between gap-x-3 border-t border-hair py-2.5">
        <PositionInput
          unit={unit}
          text={draft.position}
          onUnitChange={(next) => update({ unit: next })}
          onTextChange={(position) => update((now) => ({ position, unit: now.unit ?? unit }))} // 보이던 단위도 함께 남긴다 (이어 쓸 때 37%가 37쪽이 되지 않게)
        />
        <VisibilityButton isPublic={draft.isPublic} onChange={(isPublic) => update({ isPublic })} />
      </div>
      <button type="button" onClick={handleAdd} disabled={!draft.content.trim() || saving} className="bq-btn w-full">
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

      {/* 사진이 바뀌면 key로 새로 그린다 — 고른 네모는 초기화, 읽어 둔 글은 photoText로 이어받는다 */}
      {photoOpen && photoUrl && (
        <PhotoTextModal
          key={photoUrl}
          src={photoUrl}
          initialText={photoText}
          onTextChange={setPhotoText}
          truncated={photoTruncated}
          onTruncatedChange={setPhotoTruncated}
          onInsert={handlePhotoInsert}
          onPickAnother={() => fileInputRef.current?.click()}
          onClose={handlePhotoClose}
        />
      )}

      {windows}
    </Sheet>
  );
}
