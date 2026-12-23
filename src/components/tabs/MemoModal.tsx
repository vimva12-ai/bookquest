// 이 파일이 하는 일: 책별 메모 목록 모달 — 메모 추가/수정/삭제/공유 + 다른 메모와 연결(링크) + 태그
// 입력창에서 [[ 를 치면(또는 "🔗 메모 잇기") 다른 메모를 [[링크]]로 넣고, 저장할 때 연결도 만든다. 본문을 누르면 메모 상세
// 저장하면 AI가 태그를 자동으로 붙이고(useNoteGraph.autoTag), 같은 태그를 가진 메모를 카드 아래에 이어 보여 준다
// "📷 사진"으로 책 사진을 고르면 PhotoTextModal에서 고른 부분의 글자를 읽어 입력창에 넣는다 (저장은 평소처럼 직접 누른다)
"use client";

import { useState, useEffect, useCallback, useMemo, useRef, type ChangeEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { LinkedNotes } from "@/components/notes/LinkedNotes";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { NoteText } from "@/components/notes/NoteText";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import { TagChips } from "@/components/notes/TagChips";
import { PositionInput } from "@/components/notes/PositionInput";
import { PhotoTextModal } from "@/components/notes/PhotoTextModal";
import { friendlyNoteDate, linkWikiTargets } from "@/lib/notes";
import { parsePosition, positionInputOf, positionLabel, usualUnit, type PositionUnit } from "@/lib/memo-position";
import { bookTitleTag, cleanTags, noteTags, tagRelated } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import { appendPhotoText } from "@/lib/photo-text";
import type { Book, ReadingNote } from "@/types/database";

interface Props {
  book: Book;
  userId: string;
  books?: Book[];               // 연결된 메모의 책 제목 표시용
  onClose: () => void;
  onMemoCountChange?: () => void;
}

export function MemoModal({ book, userId, books, onClose, onMemoCountChange }: Props) {
  const supabase = getSupabaseBrowserClient();
  const [memos, setMemos] = useState<ReadingNote[]>([]);
  const [loading, setLoading] = useState(true);

  // 메모 연결(링크) — 다른 책 메모·외부 메모까지 포함한 전체 메모 그래프
  const graph = useNoteGraph(userId);
  const [pickerMemoId, setPickerMemoId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const bookTitleById = useMemo(() => {
    const map = new Map((books ?? []).map((b) => [b.id, b.title]));
    map.set(book.id, book.title);
    return map;
  }, [books, book.id, book.title]);
  const pickerMemo = pickerMemoId ? graph.noteById.get(pickerMemoId) : undefined;
  // 메모별 "같은 태그 메모" — 그래프가 바뀔 때만 계산
  const tagRelatedById = useMemo(() => {
    const m = new Map<string, ReturnType<typeof tagRelated>>();
    for (const n of graph.notes) {
      if (n.book_id === book.id) m.set(n.id, tagRelated(n, graph.tagIndex, graph.noteById, graph.linkMap.get(n.id), 5));
    }
    return m;
  }, [graph.notes, graph.tagIndex, graph.noteById, graph.linkMap, book.id]);

  // 입력 상태
  const [content, setContent] = useState("");
  const [positionText, setPositionText] = useState("");
  const [pickedUnit, setPickedUnit] = useState<PositionUnit | null>(null); // 직접 고른 단위 (null이면 이 책에서 쓰던 단위)
  const bookUnit = useMemo(() => usualUnit(memos), [memos]);
  const positionUnit = pickedUnit ?? bookUnit;
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);

  // 수정 상태
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editPositionText, setEditPositionText] = useState("");
  const [editUnit, setEditUnit] = useState<PositionUnit>("page");
  const [editIsPublic, setEditIsPublic] = useState(false);
  const [editTags, setEditTags] = useState("");
  const [editTagsStart, setEditTagsStart] = useState(""); // 수정 시작 때의 태그 (건드렸는지 비교용)

  // 삭제 확인
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // 공유 피드백
  const [shareToast, setShareToast] = useState("");

  // 📷 사진에서 글 가져오기 — 고른 사진은 이 모달이 열려 있는 동안 기억해서, 같은 사진에서 여러 군데를 차례로 가져올 수 있다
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
      setShareToast("사진 파일을 골라 주세요");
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
    setContent((prev) => appendPhotoText(prev, text));
    setPhotoText("");
    setPhotoTruncated(false);
    setPhotoOpen(false);
  }

  // ✕로 닫으면 읽어 둔 글은 버린다 (읽어 둔 글이 있을 때는 바깥 누르기·Esc로 닫히지 않는다)
  function handlePhotoClose() {
    setPhotoText("");
    setPhotoTruncated(false);
    setPhotoOpen(false);
  }

  const fetchMemos = useCallback(async () => {
    const { data } = await supabase
      .from("reading_notes")
      .select("*")
      .eq("user_id", userId)
      .eq("book_id", book.id)
      .order("created_at", { ascending: false });
    setMemos((data as ReadingNote[]) || []);
    setLoading(false);
  }, [supabase, userId, book.id]);

  useEffect(() => {
    fetchMemos();
  }, [fetchMemos]);

  // 토스트 자동 제거
  useEffect(() => {
    if (!shareToast) return;
    const t = setTimeout(() => setShareToast(""), 2500);
    return () => clearTimeout(t);
  }, [shareToast]);

  async function handleAdd() {
    if (!content.trim()) return;
    const position = parsePosition(positionUnit, positionText);
    if ("error" in position) {
      setShareToast(position.error);
      return;
    }
    setSaving(true);

    const sent = content; // 저장을 시작할 때 입력창에 있던 글
    const sentPosition = positionText;
    const sentPublic = isPublic;
    const text = content.trim();
    const { data, error } = await supabase
      .from("reading_notes")
      .insert({
        user_id: userId,
        book_id: book.id,
        content: text,
        page: position.page,
        ...(position.percent !== null ? { percent: position.percent } : {}),
        is_public: isPublic,
      })
      .select("id")
      .single();
    if (error || !data) {
      setSaving(false);
      setShareToast("메모를 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요");
      return;
    }
    const failed = await linkWikiTargets(supabase, userId, data.id, text, graph.refIndex, graph.linkMap);
    if (failed) setShareToast("[[링크]] 일부를 연결하지 못했어요");

    // 저장한 글만 비운다 — 저장하는 사이 입력창에 더 들어온 글(사진에서 넣은 글 등)은 남긴다
    setContent((cur) => (cur === sent ? "" : cur.startsWith(sent) ? cur.slice(sent.length).replace(/^\s+/, "") : cur));
    // 위치·공개 설정도 저장하는 사이 바꿨으면(다음 메모 것) 그대로 둔다
    setPositionText((cur) => (cur === sentPosition ? "" : cur));
    setIsPublic((cur) => (cur === sentPublic ? false : cur));
    setSaving(false);
    await fetchMemos();
    await graph.reload();
    onMemoCountChange?.();
    void graph.autoTag([data.id]); // 태그는 뒤에서 (몇 초) — 끝나면 graph가 다시 불러와 화면에 나타난다
  }

  async function handleDelete(id: string) {
    // 이 책의 메모일 때만 지운다 — 다른 기기에서 "되돌리기"로 외부 메모가 된 것을 예전 화면에서 지우지 않게
    const { data, error } = await supabase.from("reading_notes").delete().eq("id", id).eq("book_id", book.id).select("id");
    setDeleteConfirmId(null);
    if (error) {
      setShareToast("삭제하지 못했어요");
      return;
    }
    if (!data?.length) setShareToast("다른 곳에서 이미 옮겼거나 지운 메모예요");
    await fetchMemos();
    await graph.reload();
    onMemoCountChange?.();
  }

  function startEdit(memo: ReadingNote) {
    setEditingId(memo.id);
    setEditContent(memo.content);
    const position = positionInputOf(memo);
    setEditPositionText(position.text);
    setEditUnit(position.unit ?? bookUnit);
    setEditIsPublic(memo.is_public);
    const startTags = (liveNote(memo).tags ?? []).join(" ");
    setEditTags(startTags);
    setEditTagsStart(startTags);
  }

  // 목록(memos)은 이 책 것만 따로 불러오므로, 태그처럼 나중에 바뀌는 값은 전체 그래프 쪽 최신값을 쓴다
  function liveNote(memo: ReadingNote): ReadingNote {
    return graph.noteById.get(memo.id) ?? memo;
  }

  async function handleEditSave() {
    if (!editingId || !editContent.trim()) return;
    const position = parsePosition(editUnit, editPositionText);
    if ("error" in position) {
      setShareToast(position.error);
      return;
    }
    const text = editContent.trim();
    const original = memos.find((m) => m.id === editingId);
    const liveTags = original ? liveNote(original).tags : undefined;
    // 태그 칸 마이그레이션 전이면(undefined) 보내지 않고, 태그 입력을 건드리지 않았으면 그대로 둔다
    // (수정 중에 AI 태그가 도착해도 지우지 않게 "수정 시작 때 값"과 비교. 아직 NULL이면 AI가 채우도록 NULL 유지)
    const tagsChanged = liveTags !== undefined && editTags.trim().replace(/\s+/g, " ") !== editTagsStart;
    // 나만 → 공개로 바꾸는데 태그를 직접 정하지 않았으면, 비공개 메모의 태그를 후보로 만든 AI 태그가
    // 함께 공개되지 않게 비우고 공개 후보로 다시 만든다 (공개 메모 행은 누구나 읽을 수 있음)
    const retagForPublic = liveTags !== undefined && !tagsChanged && editIsPublic && original?.is_public === false;
    const { data, error } = await supabase.from("reading_notes").update({
      content: text,
      page: position.page,
      // percent 칸이 아직 없는 DB(undefined)에서는 퍼센트를 적었을 때만 보낸다
      ...(original?.percent !== undefined || position.percent !== null ? { percent: position.percent } : {}),
      is_public: editIsPublic,
      ...(tagsChanged ? { tags: cleanTags(editTags.split(/[\s,#]+/)) } : retagForPublic ? { tags: null } : {}),
    }).eq("id", editingId).eq("book_id", book.id).select("id");
    if (error) {
      setShareToast("수정하지 못했어요");
      return;
    }
    if (!data?.length) {
      setShareToast("다른 곳에서 이미 옮겼거나 지운 메모예요"); // 고친 글을 잃지 않게 입력창은 닫지 않는다
      return;
    }
    const failed = await linkWikiTargets(supabase, userId, editingId, text, graph.refIndex, graph.linkMap);
    if (failed) setShareToast("[[링크]] 일부를 연결하지 못했어요");
    const savedId = editingId;
    setEditingId(null);
    await fetchMemos();
    await graph.reload();
    if (retagForPublic) void graph.autoTag([savedId], true);
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerMemoId) return;
    const message = await graph.toggleLink(pickerMemoId, targetId, currentlyLinked);
    if (message) setShareToast(message);
  }

  function buildShareText(memo: ReadingNote): string {
    const position = positionLabel(memo);
    return `📖 「${book.title}」${position ? ` ${position}` : ""}\n\n"${plainNoteText(memo.content)}"\n\n— Book Quest에서 기록 중 📚`;
  }

  async function handleShare(memo: ReadingNote) {
    const text = buildShareText(memo);

    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // 사용자가 취소하거나 지원 안 되면 클립보드 폴백
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setShareToast("📋 클립보드에 복사되었습니다!");
    } catch {
      setShareToast("공유 기능을 사용할 수 없습니다");
    }
  }

  const actionCls = "min-h-9 px-2.5 rounded-lg text-[13px] font-medium transition-colors";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] bg-white dark:bg-[#242B24] rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 — 책 제목이 주인공 */}
        <div className="flex items-start justify-between px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h2 className="font-bold text-gray-900 dark:text-gray-50 text-lg leading-snug truncate">{book.title}</h2>
            <p className="text-[13px] text-gray-500 dark:text-gray-400 mt-0.5">
              📝 독서 메모 {loading ? "" : `${memos.length}개`}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="w-9 h-9 -mr-2 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 dark:text-gray-400 text-lg flex-shrink-0 ml-2"
          >
            ✕
          </button>
        </div>

        {/* 메모 입력 */}
        <div className="px-5 pb-4 border-b border-gray-100 dark:border-gray-800">
          <WikiTextarea
            value={content}
            onChange={setContent}
            notes={graph.notes}
            bookTitleById={bookTitleById}
            placeholder="기억하고 싶은 문장이나 내 생각을 남겨 보세요"
            className="w-full text-base leading-6 bg-gray-50 dark:bg-[#1A1F1A] border border-gray-200 dark:border-gray-700 rounded-xl p-3 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-400"
            rows={3}
            toolbar={{
              start: (
                <>
                  {/* 위치: 쪽수 또는 % (선택) */}
                  <PositionInput
                    unit={positionUnit}
                    text={positionText}
                    onUnitChange={setPickedUnit}
                    onTextChange={setPositionText}
                  />
                  {/* 공개 여부 */}
                  <button
                    type="button"
                    onClick={() => setIsPublic(!isPublic)}
                    className={`min-h-9 px-2.5 rounded-lg text-xs font-medium transition-colors ${
                      isPublic
                        ? "bg-[#5B8C5A]/15 text-[#3D5A3E] dark:bg-[#5B8C5A]/20 dark:text-[#6BA368]"
                        : "bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300"
                    }`}
                  >
                    {isPublic ? "🌍 공개" : "🔒 나만"}
                  </button>
                  {/* 좁은 화면(휴대폰)에서는 버튼이 한 줄에 다 안 들어간다 → 여기서 줄을 바꿔 "📷 사진 · 🔗 메모 잇기"를 둘째 줄에 모은다 */}
                  <span aria-hidden className="basis-full h-0 sm:hidden" />
                  {/* 책 사진에서 글 가져오기 */}
                  <button
                    type="button"
                    onClick={handlePhotoButton}
                    disabled={saving}
                    title="책 사진에서 고른 부분의 글자를 읽어 입력창에 넣어요"
                    className="min-h-9 px-2.5 rounded-lg text-xs font-medium bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/15 transition-colors disabled:opacity-40"
                  >
                    📷 사진
                  </button>
                </>
              ),
              end: (
                <button
                  onClick={handleAdd}
                  disabled={!content.trim() || saving}
                  className="flex-shrink-0 min-h-9 px-4 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white text-sm font-semibold rounded-xl transition-colors"
                >
                  {saving ? "저장 중…" : "저장"}
                </button>
              ),
            }}
          />
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handlePhotoChosen} className="hidden" />
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            저장하면 🏷 태그가 자동으로 붙고, 같은 태그의 메모와 이어져요
          </p>
        </div>

        {/* 메모 목록 */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 scrollbar-hide">
          {loading ? (
            <p className="text-sm text-gray-500 text-center py-6">불러오는 중…</p>
          ) : memos.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-6 leading-relaxed">
              아직 메모가 없어요.
              <br />
              밑줄 긋고 싶은 문장부터 적어 보세요.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-gray-100 dark:divide-gray-800">
              {memos.map((memo) => {
                const live = liveNote(memo);
                const linkedIds = graph.linkMap.get(memo.id);
                return (
                <div key={memo.id} className="py-4 first:pt-0 last:pb-0">
                  {editingId === memo.id ? (
                    /* 수정 모드 */
                    <div>
                      <WikiTextarea
                        value={editContent}
                        onChange={setEditContent}
                        notes={graph.notes}
                        bookTitleById={bookTitleById}
                        excludeId={memo.id}
                        className="w-full text-base leading-6 bg-gray-50 dark:bg-[#1A1F1A] border border-gray-200 dark:border-gray-700 rounded-xl p-3 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-100"
                        rows={4}
                        toolbar={{
                          start: (
                            <>
                              <PositionInput
                                unit={editUnit}
                                text={editPositionText}
                                onUnitChange={setEditUnit}
                                onTextChange={setEditPositionText}
                              />
                              <button
                                type="button"
                                onClick={() => setEditIsPublic(!editIsPublic)}
                                className={`min-h-9 px-2.5 rounded-lg text-xs font-medium ${
                                  editIsPublic
                                    ? "bg-[#5B8C5A]/15 text-[#3D5A3E] dark:text-[#6BA368]"
                                    : "bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300"
                                }`}
                              >
                                {editIsPublic ? "🌍 공개" : "🔒 나만"}
                              </button>
                            </>
                          ),
                        }}
                      />
                      {live.tags !== undefined && (
                        <label className="mt-2 flex items-center gap-2">
                          <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">🏷 태그</span>
                          <input
                            value={editTags}
                            onChange={(e) => setEditTags(e.target.value)}
                            placeholder="띄어쓰기로 구분 (예: 성장 자아)"
                            className="flex-1 min-w-0 min-h-9 text-sm bg-gray-50 dark:bg-[#1A1F1A] border border-gray-200 dark:border-gray-700 rounded-lg px-2.5 focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-700 dark:text-gray-200 placeholder:text-gray-500 dark:placeholder:text-gray-400"
                          />
                        </label>
                      )}
                      <div className="flex justify-end gap-1.5 mt-2">
                        <button
                          onClick={() => setEditingId(null)}
                          className={`${actionCls} text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10`}
                        >
                          취소
                        </button>
                        <button
                          onClick={handleEditSave}
                          className={`${actionCls} px-4 bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white`}
                        >
                          저장
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* 읽기 모드 */
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                        <span>
                          {positionLabel(memo) ? (
                            <>
                              <b className="font-semibold text-[#3D5A3E] dark:text-[#6BA368]">{positionLabel(memo)}</b> ·{" "}
                            </>
                          ) : null}
                          {friendlyNoteDate(memo.created_at)}
                        </span>
                        <span>{memo.is_public ? "🌍 공개" : "🔒 나만"}</span>
                      </div>
                      <p
                        onClick={() => setDetailId(memo.id)}
                        className="mt-1.5 text-[15px] leading-7 text-gray-800 dark:text-gray-100 whitespace-pre-wrap break-words cursor-pointer"
                      >
                        <NoteText content={memo.content} refIndex={graph.refIndex} onOpen={setDetailId} />
                      </p>
                      <TagChips
                        bookTag={bookTitleTag(book.title)}
                        tags={noteTags(live)}
                        pending={graph.taggingIds.has(memo.id)}
                        className="mt-2"
                      />
                      <div className="flex items-center gap-1 mt-2 -ml-2.5">
                        {deleteConfirmId === memo.id ? (
                          <>
                            <span className="text-[13px] text-gray-600 dark:text-gray-300 ml-2.5 mr-1">이 메모를 삭제할까요?</span>
                            <button
                              onClick={() => handleDelete(memo.id)}
                              className={`${actionCls} bg-[#B85C4A] text-white hover:bg-[#A04A38]`}
                            >
                              삭제
                            </button>
                            <button
                              onClick={() => setDeleteConfirmId(null)}
                              className={`${actionCls} text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10`}
                            >
                              취소
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => setPickerMemoId(memo.id)}
                              className={`${actionCls} text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10`}
                            >
                              🔗 연결
                            </button>
                            <button
                              onClick={() => handleShare(memo)}
                              className={`${actionCls} text-[#4A7A8A] dark:text-[#7FB0BF] hover:bg-[#4A7A8A]/10`}
                            >
                              공유
                            </button>
                            <button
                              onClick={() => startEdit(memo)}
                              className={`${actionCls} text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10`}
                            >
                              수정
                            </button>
                            <button
                              onClick={() => setDeleteConfirmId(memo.id)}
                              className={`${actionCls} ml-auto text-[#B85C4A]/80 dark:text-[#C97060]/80 hover:bg-[#B85C4A]/10`}
                            >
                              삭제
                            </button>
                          </>
                        )}
                      </div>
                      <LinkedNotes
                        linkedIds={linkedIds}
                        noteById={graph.noteById}
                        bookTitleById={bookTitleById}
                        onOpen={setDetailId}
                        tagRelated={tagRelatedById.get(memo.id)}
                      />
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 메모 상세 (연결된 메모·주변 지도) */}
        {detailId && (
          <NoteDetailModal
            key={detailId}
            noteId={detailId}
            notes={graph.notes}
            linkMap={graph.linkMap}
            noteById={graph.noteById}
            refIndex={graph.refIndex}
            bookTitleById={bookTitleById}
            tagIndex={graph.tagIndex}
            onLink={setPickerMemoId}
            onClose={() => setDetailId(null)}
          />
        )}

        {/* 📷 사진에서 글 가져오기 (사진이 바뀌면 key로 새로 그린다 — 고른 네모는 초기화, 읽어 둔 글은 photoText로 이어받는다) */}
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

        {/* 메모 연결 선택 모달 */}
        {pickerMemo && (
          <LinkPickerModal
            sourceNote={pickerMemo}
            notes={graph.notes}
            bookTitleById={bookTitleById}
            linkedIds={graph.linkMap.get(pickerMemo.id) ?? new Set()}
            onToggle={handleToggleLink}
            onClose={() => setPickerMemoId(null)}
          />
        )}

        {/* 공유 토스트 */}
        {shareToast && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[70] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-4 py-2 rounded-full shadow-lg">
            {shareToast}
          </div>
        )}
      </div>
    </div>
  );
}
