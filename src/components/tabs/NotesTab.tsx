// 이 파일이 하는 일: 노트 탭 — 책 메모 / 외부 메모를 나눠 보여주고, 메모끼리 연결(링크)한다
// - 책 메모: 서재의 📝 메모(MemoModal)에서 작성. 여기서는 보기 + 연결만
// - 외부 메모: 책과 무관한 메모. 여기서 직접 추가/수정/삭제하거나, Claude 커넥터(/api/mcp)로 들어온다
//   "📖 책으로"를 누르면 내 책의 메모로 옮긴다 (같은 행의 소속만 바꾸므로 쓴 시각·태그·연결은 그대로 — MoveToBookModal)
// - 연결 지도: 책·메모·연결을 그래프로 (NoteGraphView)
// - 메모 본문을 누르면 메모 상세(NoteDetailModal: 연결된 메모·주변 지도), 입력창에서 [[ 로 다른 메모 링크
// - 메모마다 "공유" (ShareNoteButton). 일기에는 없다
// - 검색(본문·책 제목·태그) + 책별 필터 + 태그 칩(누르면 그 태그 메모를 책·외부 구분 없이 모아 보기)
// - "🧵 연결해서 읽기": 태그를 여러 개 골라 메모를 시간순으로 한 줄로 이어 읽기 (TagThreadModal). 연결 지도에서 같은 태그 묶음을 두 번 눌러도 열린다 (책 별이면 그 책 메모)
// - "🌱 그때의 내 생각": 14일 넘은 메모 하나를 날짜 시드로 골라 위에 보여 준다 (같은 날엔 같은 메모)
// - 태그는 저장 후 AI가 자동으로 붙인다(useNoteGraph.autoTag). 같은 태그 메모는 카드 아래 "🏷 같은 태그 메모"로 이어진다
// 외부 메모는 퀘스트·EXP에 반영하지 않는다 (AppShell.refreshNotes가 책 메모만 집계)
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { friendlyNoteDate, linkWikiTargets, noteOriginLabel, sourceAppLabel } from "@/lib/notes";
import { positionLabel, usualUnit, type MemoPosition } from "@/lib/memo-position";
import { bookTitleTag, cleanTags, matchesTagQuery, noteTags, tagRelated, topTags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import { toLocalDateStr } from "@/lib/date";
import { TagChips } from "@/components/notes/TagChips";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { LinkedNotes } from "@/components/notes/LinkedNotes";
import { ClaudeConnectModal } from "@/components/notes/ClaudeConnectModal";
import { NoteGraphView } from "@/components/notes/NoteGraphView";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { MoveToBookModal } from "@/components/notes/MoveToBookModal";
import { NoteText } from "@/components/notes/NoteText";
import { ShareNoteButton } from "@/components/notes/ShareNoteButton";
import { TagThreadModal } from "@/components/notes/TagThreadModal";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import type { Book, NoteSource, ReadingNote } from "@/types/database";

const LOOKBACK_MIN_DAYS = 14;
const UNDO_MOVE_MS = 8000; // 책으로 옮긴 뒤 "되돌리기"를 보여 주는 시간

// 같은 날짜면 같은 값 (그때의 내 생각 고르기)
function dateSeed(dateStr: string): number {
  let h = 0;
  for (const ch of dateStr) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function daysSince(iso: string, today: string): number {
  const from = new Date(`${toLocalDateStr(new Date(iso))}T00:00:00`).getTime();
  const to = new Date(`${today}T00:00:00`).getTime();
  return Math.round((to - from) / 86_400_000);
}

interface Props {
  userId: string;
  books: Book[];
  onMemoChange?: () => void; // 책 메모가 늘었을 때 (서재 카드의 메모 수·메모 퀘스트 갱신)
}

export function NotesTab({ userId, books, onMemoChange }: Props) {
  const { notes, links, linkMap, noteById, refIndex, tagIndex, taggingIds, autoTag, loading, reload, toggleLink } =
    useNoteGraph(userId);
  const bookTitleById = useMemo(() => new Map(books.map((b) => [b.id, b.title])), [books]);

  const [section, setSection] = useState<NoteSource | "graph">("book");
  const [pickerNoteId, setPickerNoteId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [showConnect, setShowConnect] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [thread, setThread] = useState<{ tags: string[]; bookId?: string } | null>(null); // 🧵 연결해서 읽기: 처음 고를 태그 또는 책 (null이면 닫힘)

  // 외부 메모 입력/수정/삭제 상태
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editTagsStart, setEditTagsStart] = useState(""); // 수정 시작 때의 태그 (건드렸는지 비교용)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null); // 📖 책으로 옮길 외부 메모
  const [moved, setMoved] = useState<{ noteId: string; book: Book } | null>(null); // 방금 옮긴 메모 (되돌리기용)

  // 검색·필터
  const [query, setQuery] = useState("");
  const [bookFilter, setBookFilter] = useState<string | null>(null);
  const q = query.trim();
  const tagQuery = q.startsWith("#") ? q.slice(1).trim() : "";
  const textQuery = tagQuery ? "" : q.toLowerCase();

  // 일기(source='journal')는 기록 탭에서 다룬다. 여기서는 태그 검색·같은 태그 메모·연결 지도에만 섞여 나온다
  const bookNotes = notes.filter((n) => n.source === "book");
  const externalNotes = notes.filter((n) => n.source === "external");
  const pickerNote = pickerNoteId ? noteById.get(pickerNoteId) : undefined;
  const movingNote = movingId ? noteById.get(movingId) : undefined;

  // 메모가 있는 책 (최근 메모 순) — 책별 필터 칩
  const booksWithNotes = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of notes) if (n.source === "book" && n.book_id) m.set(n.book_id, (m.get(n.book_id) ?? 0) + 1);
    return [...m.entries()].map(([id, count]) => ({ id, count, title: bookTitleById.get(id) ?? "삭제된 책" }));
  }, [notes, bookTitleById]);

  // 메모별 "같은 태그 메모" — 메모·연결이 바뀔 때만 계산 (입력·검색할 때마다 다시 하지 않게)
  const tagRelatedById = useMemo(() => {
    const m = new Map<string, ReturnType<typeof tagRelated>>();
    for (const n of notes) m.set(n.id, tagRelated(n, tagIndex, noteById, linkMap.get(n.id), 5));
    return m;
  }, [notes, tagIndex, noteById, linkMap]);

  // 두 개 이상 메모를 잇는 태그만 (실제로 연결이 생기는 태그)
  const connectingTags = useMemo(() => topTags(notes, 30).filter((t) => t.count >= 2), [notes]);

  function matchesText(n: ReadingNote): boolean {
    if (!textQuery) return true;
    const hay = `${plainNoteText(n.content)} ${noteOriginLabel(n, bookTitleById)} ${noteTags(n).join(" ")}`.toLowerCase();
    return hay.includes(textQuery);
  }

  // 책 메모의 "책 제목 태그" (DB에 없고 책 제목에서 만든다 — src/lib/tags.ts의 bookTitleTag). 책 메모가 아니면 ""
  const bookTagOf = (n: ReadingNote): string =>
    n.source === "book" && n.book_id ? bookTitleTag(bookTitleById.get(n.book_id)) : "";

  // 태그로 찾을 때는 책 메모·외부 메모를 가리지 않고 모은다.
  // 있는 태그와 똑같으면 정확히 그 태그만(칩 숫자와 맞게), 아니면 앞부분 입력 중이므로 포함 검색
  const exactTag = Boolean(tagQuery) && tagIndex.has(tagQuery.toLowerCase());
  // "#책제목"으로 쳐도 그 책 메모가 나온다. 일반 태그 찾기(matchesTagQuery)는 예전 그대로 두고 결과에 더하기만 한다.
  // - 똑같은 일반 태그가 있으면 책 제목으로는 더하지 않는다 (칩 숫자와 결과 수가 같게)
  // - 메모가 있는 책의 제목 태그와 똑같으면 그 책만, 아니면 입력 중이므로 포함 검색
  const tagQueryKey = tagQuery.toLowerCase();
  const exactBookTag =
    Boolean(tagQuery) && !exactTag && booksWithNotes.some((b) => bookTitleTag(b.title).toLowerCase() === tagQueryKey);
  const matchesBookTag = (n: ReadingNote): boolean => {
    if (exactTag) return false;
    const tag = bookTagOf(n).toLowerCase();
    return Boolean(tag) && (exactBookTag ? tag === tagQueryKey : tag.includes(tagQueryKey));
  };
  const visible = tagQuery
    ? notes.filter((n) => matchesTagQuery(n, tagQuery, exactTag) || matchesBookTag(n))
    : (section === "external" ? externalNotes : bookNotes).filter(
        (n) => (section !== "book" || !bookFilter || n.book_id === bookFilter) && matchesText(n)
      );
  const filtering = Boolean(q) || Boolean(bookFilter && section === "book");

  // 🌱 그때의 내 생각
  const today = toLocalDateStr();
  const throwback = useMemo(() => {
    const old = notes.filter(
      (n) => n.source !== "journal" && daysSince(n.created_at, today) >= LOOKBACK_MIN_DAYS && plainNoteText(n.content).trim()
    );
    if (old.length === 0) return null;
    const pick = [...old].sort((a, b) => a.id.localeCompare(b.id))[dateSeed(today) % old.length];
    return { note: pick, days: daysSince(pick.created_at, today) };
  }, [notes, today]);

  const closeThread = useCallback(() => setThread(null), []);
  const closeMove = useCallback(() => setMovingId(null), []);

  function searchTag(tag: string) {
    setQuery(`#${tag}`);
    if (section === "graph") setSection("book");
  }

  // 책 제목 태그를 누르면 태그 검색이 아니라 "그 책 메모만 보기"(책 필터)로 간다 — 제목이 같은 책끼리 섞이지 않게
  function showBook(bookId: string) {
    setQuery("");
    setSection("book");
    setBookFilter(bookFilter === bookId && section === "book" && !q ? null : bookId);
  }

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
    void autoTag([data.id]);
  }

  async function handleEditSave() {
    if (!editingId || !editContent.trim()) return;
    const supabase = getSupabaseBrowserClient();
    const text = editContent.trim();
    const original = noteById.get(editingId);
    // 태그 칸 마이그레이션 전이면(undefined) 보내지 않고, 태그 입력을 건드리지 않았으면 그대로 둔다 (NULL이면 AI가 채움)
    // (수정 중에 AI 태그가 도착해도 지우지 않게 "수정 시작 때 값"과 비교)
    const tagsChanged = original?.tags !== undefined && editTags.trim().replace(/\s+/g, " ") !== editTagsStart;
    const { data, error } = await supabase
      .from("reading_notes")
      .update({ content: text, ...(tagsChanged ? { tags: cleanTags(editTags.split(/[\s,#]+/)) } : {}) })
      .eq("id", editingId)
      .eq("source", "external") // 다른 기기에서 책으로 옮긴 메모를 예전 화면에서 덮어쓰지 않게
      .select("id");
    if (error) {
      setToast("수정하지 못했어요");
      return;
    }
    if (!data?.length) {
      setToast("다른 곳에서 이미 옮겼거나 지운 메모예요"); // 고친 글을 잃지 않게 입력창은 닫지 않는다
      return;
    }
    const failed = await linkWikiTargets(supabase, userId, editingId, text, refIndex, linkMap);
    if (failed) setToast("[[링크]] 일부를 연결하지 못했어요");
    setEditingId(null);
    await reload();
  }

  async function handleDelete(id: string) {
    // 연결(note_links)은 DB에서 ON DELETE CASCADE로 함께 삭제됨
    // 외부 메모일 때만 지운다 — 다른 기기에서 이미 책으로 옮긴 메모를 예전 화면에서 지우지 않게
    const { data, error } = await getSupabaseBrowserClient()
      .from("reading_notes")
      .delete()
      .eq("id", id)
      .eq("source", "external")
      .select("id");
    setDeleteConfirmId(null);
    if (error) {
      setToast("삭제하지 못했어요");
      return;
    }
    if (!data?.length) setToast("다른 곳에서 이미 옮겼거나 지운 메모예요");
    await reload();
  }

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
    setMovingId(null);
    if (data?.length) setMoved({ noteId, book });
    else setToast("다른 곳에서 이미 옮겼거나 지운 메모예요");
    await reload();
    onMemoChange?.();
    return null;
  }

  // 방금 옮긴 메모를 다시 외부 메모로 (그사이 다른 책으로 바뀌었거나 지워졌으면 건드리지 않는다)
  async function handleUndoMove() {
    if (!moved) return;
    const { noteId, book } = moved;
    setMoved(null);
    const { data, error } = await getSupabaseBrowserClient()
      .from("reading_notes")
      .update({
        source: "external",
        book_id: null,
        page: null,
        ...(noteById.get(noteId)?.percent !== undefined ? { percent: null } : {}),
      })
      .eq("id", noteId)
      .eq("user_id", userId)
      .eq("source", "book")
      .eq("book_id", book.id)
      .select("id");
    setToast(!error && data?.length ? "외부 메모로 되돌렸어요" : "되돌리지 못했어요");
    await reload();
    onMemoChange?.();
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerNoteId) return;
    const message = await toggleLink(pickerNoteId, targetId, currentlyLinked);
    if (message) setToast(message);
  }

  const actionCls = "min-h-9 px-2.5 rounded-lg text-[13px] font-medium transition-colors";
  const inputCls =
    "w-full text-base leading-6 bg-gray-50 dark:bg-[#1A1F1A] border border-gray-200 dark:border-gray-700 rounded-xl p-3 resize-none focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-400";
  const chipCls = (on: boolean) =>
    `shrink-0 min-h-9 px-3 rounded-full text-[13px] font-medium transition-colors ${
      on
        ? "bg-[#3D5A3E] text-white"
        : "bg-white dark:bg-[#242B24] text-gray-600 dark:text-gray-300 border border-[#E3DED5] dark:border-[#333D33]"
    }`;

  function renderCard(note: ReadingNote) {
    const isExternal = note.source === "external";
    const isJournalNote = note.source === "journal"; // 태그 검색에서만 보인다. 수정은 기록 탭에서
    const linkedIds = linkMap.get(note.id);
    const title = isJournalNote
      ? `📔 ${noteOriginLabel(note, bookTitleById)}`
      : isExternal
      ? `📥 ${sourceAppLabel(note.source_app)}`
      : `📖 ${(note.book_id && bookTitleById.get(note.book_id)) || "삭제된 책"}`;
    return (
      <article key={note.id} className="bg-white dark:bg-[#242B24] rounded-2xl p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-sm font-semibold truncate ${
              isJournalNote
                ? "text-[#5566A8] dark:text-[#A9B8F0]"
                : isExternal
                ? "text-[#B0652A] dark:text-[#E0A060]"
                : "text-[#3D5A3E] dark:text-[#6BA368]"
            }`}
          >
            {title}
          </span>
          {positionLabel(note) && (
            <span className="flex-shrink-0 text-xs font-medium text-gray-500 dark:text-gray-400">{positionLabel(note)}</span>
          )}
        </div>

        {editingId === note.id ? (
          <div className="mt-2">
            <WikiTextarea
              value={editContent}
              onChange={setEditContent}
              notes={notes}
              bookTitleById={bookTitleById}
              excludeId={note.id}
              className={inputCls}
              rows={4}
              toolbar={{}}
            />
            {note.tags !== undefined && (
              <label className="mt-2 flex items-center gap-2">
                <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">🏷 태그</span>
                <input
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  placeholder="띄어쓰기로 구분 (예: 습관 루틴)"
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
              <button onClick={handleEditSave} className={`${actionCls} px-4 bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white`}>
                저장
              </button>
            </div>
          </div>
        ) : (
          <>
            <p
              onClick={() => setDetailId(note.id)}
              className="mt-1.5 text-[15px] leading-7 text-gray-800 dark:text-gray-100 whitespace-pre-wrap break-words cursor-pointer"
            >
              <NoteText content={note.content} refIndex={refIndex} onOpen={setDetailId} />
            </p>
            <TagChips
              bookTag={bookTagOf(note) || undefined}
              onBookTagClick={note.book_id ? () => showBook(note.book_id!) : undefined}
              bookTagActive={section === "book" && !q && Boolean(bookFilter) && bookFilter === note.book_id}
              tags={noteTags(note)}
              onTagClick={searchTag}
              activeTag={tagQuery}
              pending={taggingIds.has(note.id)}
              className="mt-2"
            />
            {/* 외부 메모는 버튼이 5개라 좁은 화면에서는 날짜 아래 줄로 내려간다 */}
            <div className="flex flex-wrap items-center gap-x-2 mt-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">{friendlyNoteDate(note.created_at)}</span>
              <div className="flex flex-wrap justify-end gap-0.5 items-center ml-auto -mr-2.5">
                {deleteConfirmId === note.id ? (
                  <>
                    <span className="text-[13px] text-gray-600 dark:text-gray-300 mr-1">삭제할까요?</span>
                    <button
                      onClick={() => handleDelete(note.id)}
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
                      onClick={() => setPickerNoteId(note.id)}
                      className={`${actionCls} text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10`}
                    >
                      🔗 연결
                    </button>
                    <ShareNoteButton note={note} bookTitleById={bookTitleById} onNotice={setToast} />
                    {isExternal && (
                      <>
                        <button
                          onClick={() => setMovingId(note.id)}
                          className={`${actionCls} text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10`}
                        >
                          📖 책으로
                        </button>
                        <button
                          onClick={() => {
                            setEditingId(note.id);
                            setEditContent(note.content);
                            setEditTags((note.tags ?? []).join(" "));
                            setEditTagsStart((note.tags ?? []).join(" "));
                          }}
                          className={`${actionCls} text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10`}
                        >
                          수정
                        </button>
                        <button
                          onClick={() => setDeleteConfirmId(note.id)}
                          className={`${actionCls} text-[#B85C4A]/80 dark:text-[#C97060]/80 hover:bg-[#B85C4A]/10`}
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
              tagRelated={tagRelatedById.get(note.id)}
            />
          </>
        )}
      </article>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 제목 + Claude 연결 */}
      <div className="flex items-start justify-between gap-2 pt-1">
        <div>
          <h1 className="text-lg font-bold text-gray-800 dark:text-gray-100">🗒️ 노트</h1>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">태그와 연결로 생각을 이어 보세요</p>
        </div>
        <button
          onClick={() => setShowConnect(true)}
          className="flex-shrink-0 text-xs font-medium px-3 py-2 rounded-xl bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] border border-[#E3DED5] dark:border-[#333D33] hover:border-[#5B8C5A]/50 transition-colors"
        >
          🤖 Claude 연결
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 bg-[#E9E5DD] dark:bg-[#1A1F1A] rounded-xl">
        {([
          { id: "book", label: "📖 책 메모", count: bookNotes.length },
          { id: "external", label: "📥 외부 메모", count: externalNotes.length },
          { id: "graph", label: "🕸️ 연결 지도", count: null },
        ] as const).map((sec) => (
          <button
            key={sec.id}
            onClick={() => {
              setSection(sec.id);
              if (tagQuery) setQuery("");
            }}
            className={`py-2 rounded-lg text-xs font-medium transition-colors ${
              section === sec.id && !tagQuery
                ? "bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] shadow-sm"
                : "text-gray-600 dark:text-gray-400"
            }`}
          >
            {sec.label} {sec.count !== null && <span className="opacity-70">{sec.count}</span>}
          </button>
        ))}
      </div>

      {/* 검색 + 필터 (연결 지도에서는 숨김) */}
      {section !== "graph" && (
        <div className="flex flex-col gap-2.5">
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">🔍</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={section === "book" ? "책 제목·메모·#태그 검색" : "메모·#태그 검색"}
              aria-label="메모 검색"
              className="w-full h-11 rounded-xl pl-10 pr-10 text-base bg-white dark:bg-[#242B24] border border-[#E3DED5] dark:border-[#333D33] focus:outline-none focus:ring-1 focus:ring-[#5B8C5A] text-gray-800 dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-400"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                aria-label="검색어 지우기"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"
              >
                ✕
              </button>
            )}
          </div>

          {/* 책별 필터 */}
          {section === "book" && !tagQuery && booksWithNotes.length > 1 && (
            <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4">
              <button onClick={() => setBookFilter(null)} className={chipCls(!bookFilter)}>
                전체 {bookNotes.length}
              </button>
              {booksWithNotes.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setBookFilter(bookFilter === b.id ? null : b.id)}
                  className={chipCls(bookFilter === b.id)}
                >
                  {b.title.length > 10 ? `${b.title.slice(0, 10)}…` : b.title} {b.count}
                </button>
              ))}
            </div>
          )}

          {/* 연결을 만드는 태그 (두 메모 이상). 겹치는 태그가 없어도 여러 태그를 골라 연결해서 읽을 수 있다 */}
          {(connectingTags.length > 0 || tagIndex.size > 1) && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide -mx-4 px-4">
              <button
                onClick={() => setThread({ tags: exactTag ? [tagQuery] : [] })}
                className="shrink-0 min-h-8 px-2.5 rounded-full text-[13px] font-medium border border-[#C4933F]/50 text-[#8A6420] dark:text-[#E0B868] hover:bg-[#C4933F]/10 transition-colors"
              >
                🧵 연결해서 읽기
              </button>
              {connectingTags.map(({ tag, count }) => {
                const on = tagQuery.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    onClick={() => (on ? setQuery("") : searchTag(tag))}
                    className={`shrink-0 min-h-8 px-2.5 rounded-full text-[13px] transition-colors ${
                      on
                        ? "bg-[#8A6420] text-white"
                        : "bg-[#C4933F]/12 text-[#8A6420] dark:bg-[#C4933F]/20 dark:text-[#E0B868] hover:bg-[#C4933F]/25"
                    }`}
                  >
                    #{tag} <span className="opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {tagQuery && (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] text-gray-600 dark:text-gray-300">
                <b className="text-[#8A6420] dark:text-[#E0B868]">#{tagQuery}</b> 태그 메모 {visible.length}개 · 책 메모·외부 메모·일기를 함께 보여 줘요
              </p>
              {exactTag && (
                <button
                  onClick={() => setThread({ tags: [tagQuery] })}
                  className="flex-shrink-0 min-h-9 px-3 rounded-lg text-[13px] font-medium bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white transition-colors"
                >
                  🧵 연결해서 읽기
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 외부 메모 직접 입력 */}
      {section === "external" && !tagQuery && (
        <div className="bg-white dark:bg-[#242B24] rounded-2xl p-4 shadow-sm">
          <WikiTextarea
            value={content}
            onChange={setContent}
            notes={notes}
            bookTitleById={bookTitleById}
            placeholder="책과 상관없는 생각을 적어 보세요"
            className={inputCls}
            rows={3}
            toolbar={{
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
        </div>
      )}

      {/* 🌱 그때의 내 생각 */}
      {section !== "graph" && !filtering && throwback && (
        <button
          onClick={() => setDetailId(throwback.note.id)}
          className="text-left rounded-2xl p-4 bg-gradient-to-br from-[#F3EBDD] to-[#EEF3EE] dark:from-[#2A2A1F] dark:to-[#1F2A1F] border border-[#E6D9C0] dark:border-[#3D4A30]"
        >
          <span className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#8A6420] dark:text-[#E0B868]">🌱 그때의 내 생각</span>
            <span className="text-xs text-gray-500 dark:text-gray-400">{throwback.days}일 전</span>
          </span>
          <span className="block mt-2 text-[15px] leading-7 text-gray-800 dark:text-gray-100 line-clamp-3 break-words">
            “{plainNoteText(throwback.note.content)}”
          </span>
          <span className="flex items-center justify-between mt-2 text-xs">
            <span className="text-gray-500 dark:text-gray-400 truncate">{noteOriginLabel(throwback.note, bookTitleById)}</span>
            <span className="flex-shrink-0 font-medium text-[#3D5A3E] dark:text-[#6BA368]">다시 읽기 ›</span>
          </span>
        </button>
      )}

      {/* 메모 목록 / 연결 지도 */}
      {loading ? (
        <p className="text-sm text-gray-500 text-center py-8">불러오는 중…</p>
      ) : section === "graph" && !tagQuery ? (
        <NoteGraphView
          notes={notes}
          links={links}
          linkMap={linkMap}
          noteById={noteById}
          bookTitleById={bookTitleById}
          refIndex={refIndex}
          onLink={setPickerNoteId}
          onOpen={setDetailId}
          onReadTag={(tag) => setThread({ tags: [tag] })}
          onReadBook={(bookId) => setThread({ tags: [], bookId })}
        />
      ) : visible.length === 0 ? (
        filtering ? (
          <div className="text-center py-8">
            <p className="text-sm text-gray-500 dark:text-gray-400">일치하는 메모가 없어요</p>
            <button
              onClick={() => {
                setQuery("");
                setBookFilter(null);
              }}
              className="mt-2 min-h-9 px-3 rounded-lg text-[13px] font-medium text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10"
            >
              검색 초기화
            </button>
          </div>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8 leading-relaxed whitespace-pre-line">
            {section === "book"
              ? "아직 책 메모가 없어요.\n서재의 책 카드에서 📝 메모를 남겨 보세요."
              : "아직 외부 메모가 없어요.\n위에서 직접 적거나, 🤖 Claude 연결 후 Claude에게 메모를 부탁해 보세요."}
          </p>
        )
      ) : (
        <div className="flex flex-col gap-3">{visible.map((note) => renderCard(note))}</div>
      )}

      {thread && (
        <TagThreadModal
          notes={notes}
          refIndex={refIndex}
          bookTitleById={bookTitleById}
          initialTags={thread.tags}
          bookId={thread.bookId}
          bookPages={books.find((b) => b.id === thread.bookId)?.total_pages}
          onOpen={setDetailId}
          covered={Boolean(detailId || pickerNote)}
          onClose={closeThread}
        />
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
          tagIndex={tagIndex}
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

      {movingNote && (
        <MoveToBookModal
          note={movingNote}
          books={books}
          unitForBook={(bookId) => usualUnit(notes.filter((n) => n.book_id === bookId))}
          onMove={(book, position) => handleMove(movingNote.id, book, position)}
          onClose={closeMove}
        />
      )}

      {showConnect && <ClaudeConnectModal userId={userId} onClose={() => setShowConnect(false)} />}

      {moved && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-1 w-max max-w-[calc(100vw-2rem)] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-[13px] pl-4 pr-1.5 py-1 rounded-full shadow-lg"
        >
          <span className="truncate">「{moved.book.title}」 메모로 옮겼어요</span>
          <button
            onClick={handleUndoMove}
            className="flex-shrink-0 min-h-9 px-3 rounded-full font-semibold text-[#A9D8A6] dark:text-[#3D5A3E] hover:bg-white/10 dark:hover:bg-black/10"
          >
            되돌리기
          </button>
        </div>
      )}

      {toast && (
        // "되돌리기"가 떠 있으면 가리지 않게 그 위에 띄운다
        <div
          className={`fixed ${moved ? "bottom-36" : "bottom-20"} left-1/2 -translate-x-1/2 z-[70] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-4 py-2 rounded-full shadow-lg whitespace-nowrap`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
