// 이 파일이 하는 일: 노트 탭 — 책 메모 / 외부 메모를 나눠 보여주고, 메모끼리 연결(링크)한다
// - 책 메모: 서재의 📝 메모(MemoModal)에서 작성. 여기서는 보기 + 연결만
// - 외부 메모: 책과 무관한 메모. 여기서 직접 추가/수정/삭제하거나, Claude 커넥터(/api/mcp)로 들어온다
// - 연결 지도: 책·메모·연결을 그래프로 (NoteGraphView)
// - 메모 본문을 누르면 메모 상세(NoteDetailModal: 연결된 메모·주변 지도), 입력창에서 [[ 로 다른 메모 링크
// 외부 메모는 퀘스트·EXP에 반영하지 않는다 (AppShell.refreshNotes가 책 메모만 집계)
"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatNoteDate, linkWikiTargets, noteOriginLabel } from "@/lib/notes";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { LinkedNotes } from "@/components/notes/LinkedNotes";
import { ClaudeConnectModal } from "@/components/notes/ClaudeConnectModal";
import { NoteGraphView } from "@/components/notes/NoteGraphView";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { NoteText } from "@/components/notes/NoteText";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import type { Book, NoteSource } from "@/types/database";

interface Props {
  userId: string;
  books: Book[];
}

export function NotesTab({ userId, books }: Props) {
  const { notes, links, linkMap, noteById, refIndex, loading, reload, toggleLink } = useNoteGraph(userId);
  const bookTitleById = useMemo(() => new Map(books.map((b) => [b.id, b.title])), [books]);

  const [section, setSection] = useState<NoteSource | "graph">("book");
  const [pickerNoteId, setPickerNoteId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [showConnect, setShowConnect] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  // 외부 메모 입력/수정/삭제 상태
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const bookNotes = notes.filter((n) => n.source !== "external");
  const externalNotes = notes.filter((n) => n.source === "external");
  const visible = section === "external" ? externalNotes : bookNotes;
  const pickerNote = pickerNoteId ? noteById.get(pickerNoteId) : undefined;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  async function handleAdd() {
    if (!content.trim()) return;
    setSaving(true);
    const supabase = getSupabaseBrowserClient();
    const text = content.trim();
    const { data, error } = await supabase
      .from("reading_notes")
      .insert({
        user_id: userId,
        book_id: null,
        content: text,
        page: null,
        is_public: false,
        source: "external",
        source_app: "manual",
      })
      .select("id")
      .single();
    if (error || !data) {
      setSaving(false);
      setToast("메모를 저장하지 못했어요");
      return;
    }
    const failed = await linkWikiTargets(supabase, userId, data.id, text, refIndex, linkMap);
    setSaving(false);
    setContent("");
    if (failed) setToast("[[링크]] 일부를 연결하지 못했어요");
    await reload();
  }

  async function handleEditSave() {
    if (!editingId || !editContent.trim()) return;
    const supabase = getSupabaseBrowserClient();
    const text = editContent.trim();
    const { error } = await supabase.from("reading_notes").update({ content: text }).eq("id", editingId);
    if (error) {
      setToast("수정하지 못했어요");
      return;
    }
    const failed = await linkWikiTargets(supabase, userId, editingId, text, refIndex, linkMap);
    if (failed) setToast("[[링크]] 일부를 연결하지 못했어요");
    setEditingId(null);
    await reload();
  }

  async function handleDelete(id: string) {
    // 연결(note_links)은 DB에서 ON DELETE CASCADE로 함께 삭제됨
    const { error } = await getSupabaseBrowserClient().from("reading_notes").delete().eq("id", id);
    setDeleteConfirmId(null);
    if (error) {
      setToast("삭제하지 못했어요");
      return;
    }
    await reload();
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerNoteId) return;
    const message = await toggleLink(pickerNoteId, targetId, currentlyLinked);
    if (message) setToast(message);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 제목 + 섹션 전환 */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-gray-800 dark:text-gray-100">🗒️ 노트</h1>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
            메모끼리 연결해서 생각을 이어보세요
          </p>
        </div>
        <button
          onClick={() => setShowConnect(true)}
          className="flex-shrink-0 text-xs px-3 py-1.5 rounded-full bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] shadow-sm hover:shadow transition-shadow"
        >
          🤖 Claude 연결
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 bg-gray-100 dark:bg-[#1A1F1A] rounded-xl">
        {([
          { id: "book", label: "📖 책 메모", count: bookNotes.length },
          { id: "external", label: "📥 외부 메모", count: externalNotes.length },
          { id: "graph", label: "🕸️ 연결 지도", count: null },
        ] as const).map((s) => (
          <button
            key={s.id}
            onClick={() => setSection(s.id)}
            className={`py-2 rounded-lg text-xs font-medium transition-colors ${
              section === s.id
                ? "bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] shadow-sm"
                : "text-gray-400 dark:text-gray-500"
            }`}
          >
            {s.label} {s.count !== null && <span className="opacity-70">{s.count}</span>}
          </button>
        ))}
      </div>

      {/* 외부 메모 직접 입력 */}
      {section === "external" && (
        <div className="bg-white dark:bg-[#242B24] rounded-2xl p-3 shadow-sm">
          <WikiTextarea
            value={content}
            onChange={setContent}
            notes={notes}
            bookTitleById={bookTitleById}
            placeholder="책과 상관없는 메모를 적어보세요... ([[ 로 다른 메모 연결)"
            className="w-full text-sm bg-gray-50 dark:bg-[#1A1F1A] rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-200 placeholder:text-gray-300 dark:placeholder:text-gray-600"
            rows={3}
          />
          <div className="flex items-center justify-between mt-2">
            <span className="text-[10px] text-gray-300 dark:text-gray-600">{content.length}자</span>
            <button
              onClick={handleAdd}
              disabled={!content.trim() || saving}
              className="px-3 py-1.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white text-xs font-medium rounded-xl transition-colors"
            >
              {saving ? "저장 중..." : "저장"}
            </button>
          </div>
        </div>
      )}

      {/* 메모 목록 / 연결 지도 */}
      {loading ? (
        <p className="text-xs text-gray-400 text-center py-8">불러오는 중...</p>
      ) : section === "graph" ? (
        <NoteGraphView
          notes={notes}
          links={links}
          linkMap={linkMap}
          noteById={noteById}
          bookTitleById={bookTitleById}
          refIndex={refIndex}
          onLink={setPickerNoteId}
          onOpen={setDetailId}
        />
      ) : visible.length === 0 ? (
        <p className="text-xs text-gray-400 text-center py-8 leading-relaxed whitespace-pre-line">
          {section === "book"
            ? "아직 책 메모가 없어요.\n서재에서 책의 📝 메모 버튼으로 적어보세요."
            : "아직 외부 메모가 없어요.\n위에서 직접 적거나, 🤖 Claude 연결 후 Claude에게 메모를 부탁해 보세요."}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((note) => {
            const isExternal = note.source === "external";
            const linkedIds = linkMap.get(note.id);
            return (
              <div key={note.id} className="bg-white dark:bg-[#242B24] rounded-2xl px-3 py-2.5 shadow-sm">
                <p className="text-[10px] text-gray-400 dark:text-gray-500 truncate mb-1">
                  {isExternal ? "📥" : "📖"} {noteOriginLabel(note, bookTitleById)}
                </p>

                {editingId === note.id ? (
                  <div>
                    <WikiTextarea
                      value={editContent}
                      onChange={setEditContent}
                      notes={notes}
                      bookTitleById={bookTitleById}
                      excludeId={note.id}
                      className="w-full text-sm bg-gray-50 dark:bg-[#1A1F1A] rounded-lg px-2 py-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-200"
                      rows={3}
                    />
                    <div className="flex justify-end gap-1 mt-2">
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
                ) : (
                  <>
                    <p
                      onClick={() => setDetailId(note.id)}
                      className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words cursor-pointer"
                    >
                      <NoteText content={note.content} refIndex={refIndex} onOpen={setDetailId} />
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[10px] text-gray-400 dark:text-gray-500">
                        {formatNoteDate(note.created_at)}
                      </span>
                      <div className="flex gap-1 items-center">
                        {deleteConfirmId === note.id ? (
                          <>
                            <span className="text-[10px] text-gray-500 dark:text-gray-400 mr-1">삭제할까요?</span>
                            <button
                              onClick={() => handleDelete(note.id)}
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
                              onClick={() => setPickerNoteId(note.id)}
                              className="text-[10px] px-2 py-0.5 rounded-lg text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10 transition-colors"
                            >
                              🔗 연결
                            </button>
                            {isExternal && (
                              <>
                                <button
                                  onClick={() => {
                                    setEditingId(note.id);
                                    setEditContent(note.content);
                                  }}
                                  className="text-[10px] px-2 py-0.5 rounded-lg text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                                >
                                  수정
                                </button>
                                <button
                                  onClick={() => setDeleteConfirmId(note.id)}
                                  className="text-[10px] px-2 py-0.5 rounded-lg text-[#B85C4A] hover:bg-[#B85C4A]/10 transition-colors"
                                >
                                  삭제
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    <LinkedNotes
                      linkedIds={linkedIds}
                      noteById={noteById}
                      bookTitleById={bookTitleById}
                      onOpen={setDetailId}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {detailId && (
        <NoteDetailModal
          key={detailId}
          noteId={detailId}
          notes={notes}
          linkMap={linkMap}
          noteById={noteById}
          refIndex={refIndex}
          bookTitleById={bookTitleById}
          onLink={setPickerNoteId}
          onClose={() => setDetailId(null)}
        />
      )}

      {pickerNote && (
        <LinkPickerModal
          sourceNote={pickerNote}
          notes={notes}
          bookTitleById={bookTitleById}
          linkedIds={linkMap.get(pickerNote.id) ?? new Set()}
          onToggle={handleToggleLink}
          onClose={() => setPickerNoteId(null)}
        />
      )}

      {showConnect && <ClaudeConnectModal userId={userId} onClose={() => setShowConnect(false)} />}

      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-4 py-2 rounded-full shadow-lg whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
