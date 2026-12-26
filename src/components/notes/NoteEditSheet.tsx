// 이 파일이 하는 일: 이미 있는 메모(책 메모·외부 메모) 고치기 — 본문([[링크]]), 위치, 공개 여부, 태그
// - 책 메모는 위치·공개 여부까지, 외부 메모는 본문과 태그만 고친다. 일기는 기록 탭에서 고친다
// - 태그 칸을 건드리지 않으면 태그를 보내지 않는다 (아직 없으면 AI가 채우도록)
// - 고친 뒤 저장하지 않고 닫으려 하면 한 번 물어본다
// - 고치기 시작했을 때의 글(base)을 적어 두고, 그사이 다른 기기에서 먼저 고쳤으면 덮어쓰지 않고 두 글을 보여 준다 (ConflictSheet)
"use client";

import { useRef, useState } from "react";
import { ConflictSheet } from "@/components/notes/ConflictSheet";
import { PositionInput } from "@/components/notes/PositionInput";
import { VisibilityButton } from "@/components/notes/VisibilityButton";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import type { NoteGraphState } from "@/components/notes/useNoteGraph";
import { useWritingTools } from "@/components/notes/useWritingTools";
import { Sheet } from "@/components/ui/kit";
import { parsePosition, positionInputOf, usualUnit, type MemoPosition, type PositionUnit } from "@/lib/memo-position";
import { PHOTO_ONLY_TEXT, bodyOf } from "@/lib/rich-text";
import { baseOf, mergePhotos, mergeTexts, samePhotos, updateNote, type NoteBase } from "@/lib/note-save";
import { appendPhotoText } from "@/lib/photo-text";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cleanTags } from "@/lib/tags";
import type { ReadingNote } from "@/types/database";

interface Props {
  note: ReadingNote;
  graph: NoteGraphState;
  bookTitleById: Map<string, string>;
  onSaved?: () => void; // 저장한 뒤 (서재 카드의 최근 메모 갱신)
  onClose: () => void;
  z?: number;
}

export function NoteEditSheet({ note, graph, bookTitleById, onSaved, onClose, z = 60 }: Props) {
  const isBook = note.source === "book";
  // 처음 값 — 고쳤는지 비교하고, 수정 중에 AI 태그가 도착해도 지우지 않게 "수정 시작 때 태그"와 비교한다
  const [start, setStart] = useState(() => {
    const position = positionInputOf(note);
    const unit: PositionUnit = position.unit ?? usualUnit(graph.notes.filter((n) => n.book_id === note.book_id));
    return { content: bodyOf(note), photos: note.photos ?? [], position: position.text, unit, isPublic: note.is_public, tags: (note.tags ?? []).join(" ") };
  });
  const [base, setBase] = useState<NoteBase>(() => baseOf(note)); // 화면의 note는 고치는 사이에도 새 값으로 바뀐다
  const [conflict, setConflict] = useState<ReadingNote | null>(null); // 다른 기기에서 먼저 저장한 글
  const [content, setContent] = useState(start.content);
  const [photos, setPhotos] = useState(start.photos);
  const [positionText, setPositionText] = useState(start.position);
  const [unit, setUnit] = useState<PositionUnit>(start.unit);
  const [isPublic, setIsPublic] = useState(start.isPublic);
  const [tags, setTags] = useState(start.tags);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // 화면이 다시 그려지기 전에 연달아 눌러도 한 번만 보낸다 (state는 그때까지 옛 값이라 막지 못한다)
  const [message, setMessage] = useState("");
  const [askDiscard, setAskDiscard] = useState(false);

  const writing = useWritingTools({
    userId: note.user_id,
    photos,
    canAttach: note.photos !== undefined,
    onAddPhoto: (path) => setPhotos((now) => [...now, path]),
    onRemovePhoto: (path) => setPhotos((now) => now.filter((x) => x !== path)),
    onReadText: (text) => setContent((now) => appendPhotoText(now, text)),
    onNotice: setMessage,
    busy: saving,
    z: z + 5,
  });
  const canSave = (content.trim() !== "" || photos.length > 0) && !writing.uploading && !saving;

  const dirty =
    content !== start.content ||
    !samePhotos(photos, start.photos) ||
    writing.uploading ||
    positionText !== start.position ||
    (unit !== start.unit && positionText.trim() !== "") ||
    isPublic !== start.isPublic ||
    tags !== start.tags;

  // 휴대폰 뒤로·Esc·✕ 모두 여기로 온다. 물어보는 창이 떠 있을 때 다시 오면 그 창만 닫는다
  function requestClose() {
    if (!askDiscard && !dirty) return onClose();
    setAskDiscard(!askDiscard);
    return false; // 이 창은 그대로 있다
  }

  // over: 내 글로 덮어쓰기로 했을 때 그 위에 저장할, 다른 기기의 글
  async function handleSave(over?: ReadingNote) {
    if (!canSave || savingRef.current) return;
    const position = isBook ? parsePosition(unit, positionText) : { page: null, percent: null };
    if ("error" in position) {
      setMessage(position.error);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setMessage("");
    try {
      await saveEdit(position, over);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function saveEdit(position: MemoPosition, over?: ReadingNote) {
    const supabase = getSupabaseBrowserClient();
    const text = content.trim() || PHOTO_ONLY_TEXT;
    // 바꾼 칸만 보낸다 — 수정하는 사이 다른 기기에서 비공개로 돌렸거나 위치를 고친 것을 옛 값으로 되돌리지 않게
    const positionChanged = positionText !== start.position || (unit !== start.unit && positionText.trim() !== "");
    // 태그 칸 마이그레이션 전이면(undefined) 보내지 않고, 태그 입력을 건드리지 않았으면 그대로 둔다 (NULL이면 AI가 채움)
    const tagsChanged = note.tags !== undefined && tags.trim().replace(/\s+/g, " ") !== start.tags;
    // 나만 → 공개로 바꾸는데 태그를 직접 정하지 않았으면, 비공개 메모의 태그를 후보로 만든 AI 태그가
    // 함께 공개되지 않게 비우고 공개 후보로 다시 만든다 (공개 메모 행은 누구나 읽을 수 있음)
    const retagForPublic = isBook && note.tags !== undefined && !tagsChanged && isPublic && !start.isPublic;
    const newTags = tagsChanged ? { tags: cleanTags(tags.split(/[\s,#]+/)) } : retagForPublic ? { tags: null } : {};
    const values: Partial<ReadingNote> = {
      // 덮어쓰기면 비교 창에서 고른 글과 사진을 모두 보낸다 (두 기기의 것이 섞이거나, 못 본 글이 공개되지 않게)
      ...(over || content !== start.content ? { content: text } : {}),
      ...((over ? over.photos !== undefined : !samePhotos(photos, start.photos)) ? { photos } : {}),
      ...(isBook && positionChanged ? { page: position.page } : {}),
      // percent 칸이 아직 없는 DB(undefined)에서는 퍼센트를 적었을 때만 보낸다
      ...(isBook && positionChanged && (note.percent !== undefined || position.percent !== null) ? { percent: position.percent } : {}),
      // "나만 보기"로 보이면 늘 그렇게 저장한다 — 그사이 다른 기기에서 공개로 바꿨어도 이 글이 공개되지 않게
      ...(isBook && (!isPublic || !start.isPublic) ? { is_public: isPublic } : {}),
      ...newTags,
    };
    let saved = { content, photos };
    if (dirty && Object.keys(values).length > 0) {
      const result = await updateNote(supabase, over ? baseOf(over) : base, values);
      if (result.state === "conflict") {
        setConflict(result.theirs);
        return;
      }
      if (result.state !== "saved") {
        // 고친 글을 잃지 않게 창은 닫지 않는다
        setConflict(null);
        setMessage(
          result.state === "gone" ? "다른 곳에서 이미 옮겼거나 지운 메모예요. 필요한 글은 복사해 두세요" : "수정하지 못했어요. 잠시 뒤 다시 눌러 주세요"
        );
        return;
      }
      setConflict(null);
      setBase(baseOf(result.note));
      saved = { content: bodyOf(result.note), photos: result.note.photos ?? [] }; // 다른 기기에서 고친 칸과 합쳐 저장됐을 수 있다
    }
    const failed = await graph.linkRefs(note.id, text);
    await graph.reload();
    onSaved?.();
    if (retagForPublic) void graph.autoTag([note.id], true);
    if (!failed) {
      onClose();
      return;
    }
    // 글은 저장됐지만 잇지 못한 [[링크]]가 있다 → 창을 남겨 알려 준다 (다시 저장하면 다시 잇는다)
    setContent(saved.content);
    setPhotos(saved.photos);
    setStart({ ...saved, position: positionText, unit, isPublic, tags });
    setMessage("저장했어요. [[링크]] 일부는 잇지 못했어요");
  }

  // 두 글을 이어서 쓰는 칸에 넣는다. 이제부터는 다른 기기의 글을 고치는 것으로 본다 (저장은 직접 누른다)
  function mergeWith(theirs: ReadingNote) {
    setContent(mergeTexts(bodyOf(theirs), content));
    setPhotos(samePhotos(photos, start.photos) ? (theirs.photos ?? []) : mergePhotos(theirs.photos, photos));
    setStart({ ...start, content: bodyOf(theirs), photos: theirs.photos ?? [] });
    setBase(baseOf(theirs));
    setConflict(null);
    setMessage("두 글을 이어 붙였어요. 확인하고 저장해 주세요");
  }

  return (
    <Sheet title="메모 수정" variant="full" z={z} busy={saving} closeOnOutside={false} onClose={requestClose}>
      {/* 저장하는 동안에는 잠근다 — 그사이 더 고친 글은 저장되지 않고 창과 함께 사라지므로 */}
      <fieldset disabled={saving} className="min-w-0">
      <WikiTextarea
        value={content}
        onChange={setContent}
        notes={graph.notes}
        bookTitleById={bookTitleById}
        excludeId={note.id}
        autoFocus
        label="메모"
        placeholder="남겨 두고 싶은 문장이나 생각을 적어 보세요"
        rows={7}
        className={MEMO_TEXTAREA}
        tools={writing.tools}
      />
      {writing.photoRow}
      {isBook && (
        <div className="flex min-h-[68px] flex-wrap items-center justify-between gap-x-3 border-t border-hair py-2.5">
          <PositionInput unit={unit} text={positionText} onUnitChange={setUnit} onTextChange={setPositionText} />
          <VisibilityButton isPublic={isPublic} onChange={setIsPublic} />
        </div>
      )}
      {note.tags !== undefined && (
        <label className="block border-t border-hair pt-3">
          <span className="text-[14px] font-semibold">태그</span>
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="띄어쓰기로 구분 (예: 성장 자아)"
            className="bq-input mt-1.5"
          />
        </label>
      )}
      </fieldset>
      {message && (
        <p role="alert" className="mt-4 text-[14px] text-muted">
          {message}
        </p>
      )}
      <button type="button" onClick={() => handleSave()} disabled={!canSave} className="bq-btn mt-5 w-full">
        {saving ? "저장하는 중…" : "메모 저장하기"}
      </button>

      {writing.windows}
      {conflict && (
        <ConflictSheet
          key={`${conflict.id}-${conflict.rev}`} // 비교하는 사이 또 바뀌었으면 덮어쓸지 처음부터 다시 묻는다
          mine={{ content, photos }}
          theirs={conflict}
          busy={saving}
          onMerge={() => mergeWith(conflict)}
          onOverwrite={() => handleSave(conflict)}
          onClose={() => setConflict(null)}
          z={z + 5}
        />
      )}
      {askDiscard && (
        <Sheet title="고친 내용을 버릴까요?" variant="confirm" z={z + 5} onClose={() => setAskDiscard(false)}>
          <p className="text-muted">저장하지 않은 내용은 사라져요. 원래 메모는 그대로 남아요.</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setAskDiscard(false)} className="bq-outline">
              계속 쓰기
            </button>
            <button type="button" onClick={onClose} className="bq-btn-danger">
              버리고 닫기
            </button>
          </div>
        </Sheet>
      )}
    </Sheet>
  );
}

/** 메모를 쓰는 큰 글 칸의 모양 (새로 쓰기·고치기 공용). 글이 길어지면 칸도 같이 길어진다 */
export const MEMO_TEXTAREA =
  "w-full resize-none field-sizing-content min-h-[168px] max-h-[50svh] border-b border-line bg-transparent py-2 text-[16px] leading-[1.75] outline-none focus:border-accent";
