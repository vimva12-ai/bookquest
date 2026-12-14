// 이 파일이 하는 일: 책별 메모 목록 모달 — 메모 추가/수정/삭제/공유 + 다른 메모와 연결(링크)
// 입력창에서 [[ 를 치면 다른 메모를 [[링크]]로 넣고, 저장할 때 연결도 만든다. 본문을 누르면 메모 상세
"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { LinkedNotes } from "@/components/notes/LinkedNotes";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { NoteText } from "@/components/notes/NoteText";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import { linkWikiTargets } from "@/lib/notes";
import { plainNoteText } from "@/lib/wikilinks";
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

  // 입력 상태
  const [content, setContent] = useState("");
  const [page, setPage] = useState<string>("");
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);

  // 수정 상태
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editPage, setEditPage] = useState<string>("");
  const [editIsPublic, setEditIsPublic] = useState(false);

  // 삭제 확인
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // 공유 피드백
  const [shareToast, setShareToast] = useState("");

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
    setSaving(true);

    const text = content.trim();
    const { data } = await supabase
      .from("reading_notes")
      .insert({
        user_id: userId,
        book_id: book.id,
        content: text,
        page: page ? parseInt(page) : null,
        is_public: isPublic,
      })
      .select("id")
      .single();
    if (data) {
      const failed = await linkWikiTargets(supabase, userId, data.id, text, graph.refIndex, graph.linkMap);
      if (failed) setShareToast("[[링크]] 일부를 연결하지 못했어요");
    }

    setContent("");
    setPage("");
    setIsPublic(false);
    setSaving(false);
    await fetchMemos();
    await graph.reload();
    onMemoCountChange?.();
  }

  async function handleDelete(id: string) {
    await supabase.from("reading_notes").delete().eq("id", id);
    setDeleteConfirmId(null);
    await fetchMemos();
    await graph.reload();
    onMemoCountChange?.();
  }

  function startEdit(memo: ReadingNote) {
    setEditingId(memo.id);
    setEditContent(memo.content);
    setEditPage(memo.page?.toString() || "");
    setEditIsPublic(memo.is_public);
  }

  async function handleEditSave() {
    if (!editingId || !editContent.trim()) return;
    const text = editContent.trim();
    const { error } = await supabase.from("reading_notes").update({
      content: text,
      page: editPage ? parseInt(editPage) : null,
      is_public: editIsPublic,
    }).eq("id", editingId);
    if (!error) {
      const failed = await linkWikiTargets(supabase, userId, editingId, text, graph.refIndex, graph.linkMap);
      if (failed) setShareToast("[[링크]] 일부를 연결하지 못했어요");
    }
    setEditingId(null);
    await fetchMemos();
    await graph.reload();
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerMemoId) return;
    const message = await graph.toggleLink(pickerMemoId, targetId, currentlyLinked);
    if (message) setShareToast(message);
  }

  function buildShareText(memo: ReadingNote): string {
    const pageStr = memo.page ? ` p.${memo.page}` : "";
    return `📖 「${book.title}」${pageStr}\n\n"${plainNoteText(memo.content)}"\n\n— Book Quest에서 기록 중 📚`;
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

  function formatDate(isoStr: string) {
    const d = new Date(isoStr);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[85vh] bg-white dark:bg-[#242B24] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between px-4 pt-4 pb-2 border-b border-gray-100 dark:border-gray-800">
          <div className="min-w-0">
            <h2 className="font-bold text-gray-800 dark:text-gray-100 text-sm">📝 독서 메모</h2>
            <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{book.title}</p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-lg flex-shrink-0 ml-2"
          >
            ✕
          </button>
        </div>

        {/* 메모 입력 */}
        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
          <WikiTextarea
            value={content}
            onChange={setContent}
            notes={graph.notes}
            bookTitleById={bookTitleById}
            placeholder="이 책에 대한 생각을 적어보세요... ([[ 로 다른 메모 연결)"
            className="w-full text-sm bg-gray-50 dark:bg-[#1A1F1A] rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-200 placeholder:text-gray-300 dark:placeholder:text-gray-600"
            rows={3}
          />
          <div className="flex items-center justify-between mt-2">
            <div className="flex items-center gap-2">
              {/* 페이지 번호 (선택) */}
              <input
                type="number"
                value={page}
                onChange={(e) => setPage(e.target.value)}
                placeholder="p."
                min={1}
                max={book.total_pages}
                className="w-16 text-xs bg-gray-50 dark:bg-[#1A1F1A] rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-600 dark:text-gray-400 placeholder:text-gray-300 dark:placeholder:text-gray-600"
              />
              {/* 공개 여부 */}
              <button
                type="button"
                onClick={() => setIsPublic(!isPublic)}
                className={`flex items-center gap-1 text-[10px] px-2 py-1 rounded-full transition-colors ${
                  isPublic
                    ? "bg-[#5B8C5A]/15 text-[#3D5A3E] dark:bg-[#5B8C5A]/20 dark:text-[#6BA368]"
                    : "bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500"
                }`}
              >
                {isPublic ? "🌍 공개" : "🔒 나만"}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-gray-300 dark:text-gray-600">
                {content.length}자
              </span>
              <button
                onClick={handleAdd}
                disabled={!content.trim() || saving}
                className="px-3 py-1.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white text-xs font-medium rounded-xl transition-colors"
              >
                {saving ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        </div>

        {/* 메모 목록 */}
        <div className="flex-1 overflow-y-auto px-4 py-3 scrollbar-hide">
          {loading ? (
            <p className="text-xs text-gray-400 text-center py-6">불러오는 중...</p>
          ) : memos.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-6">아직 메모가 없습니다</p>
          ) : (
            <div className="flex flex-col gap-3">
              {memos.map((memo) => (
                <div
                  key={memo.id}
                  className="bg-gray-50 dark:bg-[#1A1F1A] rounded-xl px-3 py-2.5"
                >
                  {editingId === memo.id ? (
                    /* 수정 모드 */
                    <div>
                      <WikiTextarea
                        value={editContent}
                        onChange={setEditContent}
                        notes={graph.notes}
                        bookTitleById={bookTitleById}
                        excludeId={memo.id}
                        className="w-full text-sm bg-white dark:bg-[#242B24] rounded-lg px-2 py-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-200"
                        rows={3}
                      />
                      <div className="flex items-center justify-between mt-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={editPage}
                            onChange={(e) => setEditPage(e.target.value)}
                            placeholder="p."
                            min={1}
                            max={book.total_pages}
                            className="w-16 text-xs bg-white dark:bg-[#242B24] rounded-lg px-2 py-1 focus:outline-none text-gray-600 dark:text-gray-400"
                          />
                          <button
                            type="button"
                            onClick={() => setEditIsPublic(!editIsPublic)}
                            className={`text-[10px] px-2 py-1 rounded-full ${
                              editIsPublic
                                ? "bg-[#5B8C5A]/15 text-[#3D5A3E] dark:text-[#6BA368]"
                                : "bg-gray-200 dark:bg-gray-700 text-gray-400"
                            }`}
                          >
                            {editIsPublic ? "🌍 공개" : "🔒 나만"}
                          </button>
                          <span className="text-[10px] text-gray-300 dark:text-gray-600">
                            {editContent.length}자
                          </span>
                        </div>
                        <div className="flex gap-1">
                          <button
                            onClick={() => setEditingId(null)}
                            className="text-[10px] px-2 py-1 text-gray-400 hover:text-gray-600"
                          >
                            취소
                          </button>
                          <button
                            onClick={handleEditSave}
                            className="text-[10px] px-2 py-1 bg-[#3D5A3E] text-white rounded-lg"
                          >
                            저장
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* 읽기 모드 */
                    <div>
                      <p
                        onClick={() => setDetailId(memo.id)}
                        className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words cursor-pointer"
                      >
                        <NoteText content={memo.content} refIndex={graph.refIndex} onOpen={setDetailId} />
                      </p>
                      <div className="flex items-center justify-between mt-2">
                        <div className="flex items-center gap-2 text-[10px] text-gray-400 dark:text-gray-500">
                          {memo.page && <span>p.{memo.page}</span>}
                          <span>{formatDate(memo.created_at)}</span>
                          <span>{memo.is_public ? "🌍" : "🔒"}</span>
                        </div>
                        <div className="flex gap-1 items-center">
                          {deleteConfirmId === memo.id ? (
                            <>
                              <span className="text-[10px] text-gray-500 dark:text-gray-400 mr-1">삭제할까요?</span>
                              <button
                                onClick={() => handleDelete(memo.id)}
                                className="text-[10px] px-2 py-0.5 rounded-lg bg-[#B85C4A] text-white hover:bg-[#A04A38] transition-colors"
                              >
                                삭제
                              </button>
                              <button
                                onClick={() => setDeleteConfirmId(null)}
                                className="text-[10px] px-2 py-0.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                              >
                                취소
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => setPickerMemoId(memo.id)}
                                className="text-[10px] px-2 py-0.5 rounded-lg text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10 transition-colors"
                              >
                                🔗 연결
                              </button>
                              <button
                                onClick={() => handleShare(memo)}
                                className="text-[10px] px-2 py-0.5 rounded-lg text-[#4A7A8A] hover:bg-[#4A7A8A]/10 transition-colors"
                              >
                                공유
                              </button>
                              <button
                                onClick={() => startEdit(memo)}
                                className="text-[10px] px-2 py-0.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                              >
                                수정
                              </button>
                              <button
                                onClick={() => setDeleteConfirmId(memo.id)}
                                className="text-[10px] px-2 py-0.5 rounded-lg text-[#B85C4A] hover:bg-[#B85C4A]/10 transition-colors"
                              >
                                삭제
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <LinkedNotes
                        linkedIds={graph.linkMap.get(memo.id)}
                        noteById={graph.noteById}
                        bookTitleById={bookTitleById}
                        onOpen={setDetailId}
                      />
                    </div>
                  )}
                </div>
              ))}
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
            onLink={setPickerMemoId}
            onClose={() => setDetailId(null)}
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
