// 이 파일이 하는 일: 노트 화면 — 책 메모와 외부 메모를 한 목록에서 최신순으로 보고(list), 메모끼리의 연결을 별자리로 본다(map)
// - "+": 어디에 쓸지 고른다 → 책이면 그 책의 메모 창(MemoModal), 책 없이 쓰면 외부 메모 (NewNoteSheet)
// - 메모를 누르면 메모 상세 — 수정·공유·연결·책으로 옮기기(8초 되돌리기)·삭제는 거기서 한다 (useNoteWindows)
// - 외부 메모 = 책과 상관없는 메모. 여기서 직접 쓰거나 Claude 커넥터(/api/mcp, 설정에서 연결)로 들어온다. 퀘스트·EXP에는 반영하지 않는다
// - 검색(본문·책 제목·태그)은 메모와 일기를 함께 찾는다. #태그로 찾으면 출처를 가리지 않고 그 태그 글을 모아 보여 준다
// - 출처·책·태그 필터 + 누가 쓴 글인지(전체·내 글·Claude·기타). 고정한 메모는 찾는 중이 아닐 때 맨 위에 온다
// - "연결해서 읽기": 태그를 여러 개 골라 메모를 시간순으로 한 줄로 이어 읽기 (TagThreadModal). 연결 지도에서 같은 태그 묶음을 두 번 눌러도 열린다 (책 별이면 그 책 메모)
// - "그때의 내 생각": 14일 넘은 메모 하나를 날짜 시드로 골라 목록 끝에 보여 준다 (같은 날엔 같은 메모)
// - 태그는 저장 후 AI가 자동으로 붙인다 (useNoteGraph.autoTag)
// 목록과 지도는 view로 바뀔 뿐 이 컴포넌트는 계속 떠 있어서, 지도에 다녀와도 검색어·필터가 남는다
"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LooseNoteSheet, WriteWhereSheet } from "@/components/notes/NewNoteSheet";
import { NoteGraphView } from "@/components/notes/NoteGraphView";
import { NoteRow } from "@/components/notes/NoteRow";
import { TagThreadModal } from "@/components/notes/TagThreadModal";
import { noteBookTag } from "@/components/notes/note-title";
import { TrashSheet } from "@/components/notes/TrashSheet";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { useNoteWindows } from "@/components/notes/useNoteWindows";
import { MemoModal } from "@/components/tabs/MemoModal";
import { Icon } from "@/components/ui/Icon";
import { Empty, RowButton, ScreenHeader, Sheet, Tabs, type Option } from "@/components/ui/kit";
import { toLocalDateStr } from "@/lib/date";
import { useMemoTools } from "@/lib/memo-tools";
import { noteOriginLabel, noteWriter, pinnedFirst, type NoteWriter } from "@/lib/notes";
import { matchesTagQuery, noteTags, topTags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, ReadingNote } from "@/types/database";

const LOOKBACK_MIN_DAYS = 14;
const PAGE = 30; // 메모가 많아도 느려지지 않게 나눠 보여 준다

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
  onMemoChange?: () => void; // 책 메모가 바뀌었을 때 (서재 카드의 메모 수·메모 퀘스트 갱신)
  view: "list" | "map";
  onOpenMap: () => void;
  onBack: () => void;
  onOpenBook: (bookId: string) => void;
  onOpenDay: (date: string) => void; // 일기 상세에서 그날의 기록으로
}

// 누가 쓴 글을 볼지 (계정별로 이 기기에 기억한다)
type Writer = "all" | NoteWriter;
const WRITERS: readonly Option<Writer>[] = [
  { id: "all", label: "전체" },
  { id: "me", label: "내 글" },
  { id: "claude", label: "Claude" },
  { id: "other", label: "기타" },
];
const writerKey = (userId: string) => `bq-note-writer:${userId}`;
function savedWriter(userId: string): Writer {
  try {
    const saved = window.localStorage.getItem(writerKey(userId));
    return saved === "me" || saved === "claude" || saved === "other" ? saved : "all";
  } catch {
    return "all";
  }
}

// 어떤 메모를 볼지: 모두 / 책 메모 / 외부 메모 / 책 한 권
type Source = { kind: "all" | "book" | "external" } | { kind: "one"; bookId: string };
const ALL: Source = { kind: "all" };

type Writing = { where: "ask" | "loose" } | { where: "book"; bookId: string };

export function NotesTab({ userId, books, onMemoChange, view, onOpenMap, onBack, onOpenBook, onOpenDay }: Props) {
  const graph = useNoteGraph(userId);
  const { notes, links, linkMap, noteById, refIndex, tagIndex, taggingIds, loading, failed, reload } = graph;

  const [thread, setThread] = useState<{ tags: string[]; bookId?: string } | null>(null); // 연결해서 읽기: 처음 고를 태그 또는 책 (null이면 닫힘)
  const [writing, setWriting] = useState<Writing | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const hasTrash = useMemoTools() === true;

  // 검색·필터
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<Source>(ALL);
  const q = query.trim();
  const tagQuery = q.startsWith("#") ? q.slice(1).trim() : "";
  const textQuery = tagQuery ? "" : q.toLowerCase();

  // 쓴 사람: Claude나 다른 앱에서 온 글이 있을 때만 고르는 줄이 나온다
  const [writerPick, setWriterPick] = useState<Writer>(() => savedWriter(userId));
  const writers = useMemo(() => {
    const found = new Set(notes.filter((n) => n.source !== "journal").map(noteWriter));
    return WRITERS.filter((w) => w.id === "all" || w.id === "me" || found.has(w.id));
  }, [notes]);
  const writer = writers.length > 2 && writers.some((w) => w.id === writerPick) ? writerPick : "all";

  const { windows, bookTitleById, openDetail, openPicker, notify } = useNoteWindows({
    userId,
    books,
    graph,
    onMemoChange,
    onOpenBook: (bookId) => {
      setThread(null); // 창은 화면 위에 따로 떠 있으므로, 책 상세로 가기 전에 닫지 않으면 그 위에 남는다
      onOpenBook(bookId);
    },
    onTagClick: searchTag,
    onBookTagClick: showBook,
    onOpenDay: (date) => {
      setThread(null);
      onOpenDay(date);
    },
  });

  // 책을 지우면 그 책의 메모도 함께 지워진다 → 이 화면은 뒤에 떠 있을 수 있으므로 책이 늘거나 줄면 다시 불러온다
  const bookIds = useMemo(() => books.map((b) => b.id).sort().join(","), [books]);
  const loadedFor = useRef(bookIds);
  useEffect(() => {
    if (loadedFor.current === bookIds) return;
    loadedFor.current = bookIds;
    void reload();
  }, [bookIds, reload]);

  // "쓴 사람"으로 거른 글. 골라 보기의 숫자도 이것으로 센다 (숫자와 결과 수가 같게)
  const pool = useMemo(() => (writer === "all" ? notes : notes.filter((n) => noteWriter(n) === writer)), [notes, writer]);
  // 일기(source='journal')는 기록 탭에서 다룬다. 여기서는 검색·같은 태그 메모·연결 지도에만 섞여 나온다
  const bookCount = pool.filter((n) => n.source === "book").length;
  const externalCount = pool.filter((n) => n.source === "external").length;

  // 메모가 있는 책 (최근 메모 순) — 책별 필터
  const booksWithNotes = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of pool) if (n.source === "book" && n.book_id) m.set(n.book_id, (m.get(n.book_id) ?? 0) + 1);
    return [...m.entries()].map(([id, count]) => ({ id, count, title: bookTitleById.get(id) ?? "삭제된 책" }));
  }, [pool, bookTitleById]);

  // 두 개 이상 메모를 잇는 태그만 (실제로 연결이 생기는 태그)
  const connectingTags = useMemo(() => topTags(pool, 30).filter((t) => t.count >= 2), [pool]);

  function matchesText(n: ReadingNote): boolean {
    if (!textQuery) return true;
    const hay = `${plainNoteText(n.content)} ${noteOriginLabel(n, bookTitleById)} ${noteTags(n).join(" ")}`.toLowerCase();
    return hay.includes(textQuery);
  }

  function matchesSource(n: ReadingNote): boolean {
    // 찾는 중이면 일기까지 함께 찾는다 (출처를 고르지 않았을 때)
    if (n.source === "journal") return Boolean(textQuery) && source.kind === "all";
    if (source.kind === "all") return true;
    if (source.kind === "one") return n.source === "book" && n.book_id === source.bookId;
    return n.source === source.kind;
  }

  // 태그로 찾을 때는 책 메모·외부 메모를 가리지 않고 모은다.
  // 있는 태그와 똑같으면 정확히 그 태그만(칩 숫자와 맞게), 아니면 앞부분 입력 중이므로 포함 검색
  const exactTag = Boolean(tagQuery) && tagIndex.has(tagQuery.toLowerCase());
  // "#책제목"으로 쳐도 그 책 메모가 나온다. 일반 태그 찾기(matchesTagQuery)는 예전 그대로 두고 결과에 더하기만 한다.
  // - 똑같은 일반 태그가 있으면 책 제목으로는 더하지 않는다 (칩 숫자와 결과 수가 같게)
  // - 메모가 있는 책의 제목 태그와 똑같으면 그 책만, 아니면 입력 중이므로 포함 검색
  const tagQueryKey = tagQuery.toLowerCase();
  const exactBookTag =
    Boolean(tagQuery) && !exactTag && notes.some((n) => noteBookTag(n, bookTitleById).toLowerCase() === tagQueryKey);
  const matchesBookTag = (n: ReadingNote): boolean => {
    if (exactTag) return false;
    const tag = noteBookTag(n, bookTitleById).toLowerCase();
    return Boolean(tag) && (exactBookTag ? tag === tagQueryKey : tag.includes(tagQueryKey));
  };
  const matches = (n: ReadingNote) => (tagQuery ? matchesTagQuery(n, tagQuery, exactTag) || matchesBookTag(n) : matchesSource(n) && matchesText(n));
  const found = pool.filter(matches);
  const narrowed = Boolean(q) || source.kind !== "all";
  const allFound = narrowed && writer !== "all" ? notes.filter(matches).length : found.length; // 쓴 사람을 가리지 않으면 몇 개인지
  const visible = q ? found : pinnedFirst(found); // 찾을 때는 고정과 상관없이 최근 글부터
  const journalsFound = q ? visible.filter((n) => n.source === "journal").length : 0;
  const filtering = narrowed || writer !== "all";
  const sourceLabel =
    source.kind === "one"
      ? (bookTitleById.get(source.bookId) ?? "삭제된 책")
      : source.kind === "book"
        ? "책 메모"
        : source.kind === "external"
          ? "책 없는 메모"
          : "모든 출처";

  // 찾는 것이 바뀌면 다시 처음 30개부터
  const listKey = `${q}|${writer}|${source.kind}|${source.kind === "one" ? source.bookId : ""}`;
  const [more, setMore] = useState({ key: listKey, limit: PAGE });
  const limit = more.key === listKey ? more.limit : PAGE;

  // 그때의 내 생각
  const today = toLocalDateStr();
  const throwback = useMemo(() => {
    const old = notes.filter(
      (n) => n.source !== "journal" && daysSince(n.created_at, today) >= LOOKBACK_MIN_DAYS && plainNoteText(n.content).trim()
    );
    if (old.length === 0) return null;
    const pick = [...old].sort((a, b) => a.id.localeCompare(b.id))[dateSeed(today) % old.length];
    return { note: pick, days: daysSince(pick.created_at, today) };
  }, [notes, today]);

  function chooseWriter(next: Writer) {
    setWriterPick(next);
    try {
      window.localStorage.setItem(writerKey(userId), next);
    } catch {
      // 기억하지 못해도 고르기는 된다
    }
  }

  // 태그나 책을 눌러 모아 봐도 고른 "쓴 사람"은 그대로다 (다른 사람의 글까지 보려면 결과 위의 "전체에서 보기")
  function searchTag(tag: string) {
    setQuery(`#${tag}`);
    setThread(null);
    if (view === "map") onBack(); // 결과는 목록에 나온다
  }

  // 책 제목 태그를 누르면 태그 검색이 아니라 "그 책 메모만 보기"(책 필터)로 간다 — 제목이 같은 책끼리 섞이지 않게
  function showBook(bookId: string) {
    setQuery("");
    setThread(null);
    setSource({ kind: "one", bookId });
    if (view === "map") onBack();
  }

  // 목록에서 책 제목 태그를 한 번 더 누르면 풀린다
  const onlyBookId = source.kind === "one" && !q ? source.bookId : null;
  const toggleBook = (bookId: string) => (onlyBookId === bookId ? setSource(ALL) : showBook(bookId));

  function chooseSource(next: Source) {
    setSource(next);
    if (tagQuery) setQuery(""); // 태그로 찾는 중에는 출처를 가리지 않으므로, 출처를 고르면 태그 찾기를 푼다
    setFilterOpen(false);
  }

  function chooseTag(tag: string) {
    if (tagQueryKey === tag.toLowerCase()) setQuery("");
    else searchTag(tag);
    setFilterOpen(false);
  }

  // 지금 보고 있는 태그나 책이 있으면 그것부터, 아니면 태그 고르기부터
  function openThread() {
    if (exactTag) setThread({ tags: [tagQuery] });
    else if (source.kind === "one" && !tagQuery) setThread({ tags: [], bookId: source.bookId });
    else setThread({ tags: [] });
  }

  const writingBook = writing?.where === "book" ? books.find((b) => b.id === writing.bookId) : undefined;

  const loadError = (
    <Empty action="다시 불러오기" onAction={() => void reload()}>
      메모를 불러오지 못했어요
    </Empty>
  );
  const list = loading ? (
    <p className="py-[38px] text-center text-muted">불러오는 중…</p>
  ) : failed ? (
    loadError
  ) : visible.length === 0 ? (
    filtering ? (
      <Empty
        action="검색 조건 지우기"
        onAction={() => {
          setQuery("");
          setSource(ALL);
          chooseWriter("all");
        }}
      >
        찾는 메모가 없어요
      </Empty>
    ) : (
      <Empty action="첫 메모 쓰기" onAction={() => setWriting({ where: "ask" })}>
        아직 메모가 없어요.
        <br />
        읽다가 멈춘 문장부터 남겨 보세요. 설정에서 Claude를 연결하면 Claude에게 메모를 부탁할 수도 있어요.
      </Empty>
    )
  ) : (
    <>
      {visible.slice(0, limit).map((note) => (
        <NoteRow
          key={note.id}
          note={note}
          bookTitleById={bookTitleById}
          refIndex={refIndex}
          onOpen={openDetail}
          linkCount={linkMap.get(note.id)?.size}
          onTagClick={searchTag}
          activeTag={tagQuery}
          onBookTagClick={note.source === "book" && note.book_id ? () => toggleBook(note.book_id!) : undefined}
          bookTagActive={onlyBookId !== null && onlyBookId === note.book_id}
          pending={taggingIds.has(note.id)}
        />
      ))}
      {visible.length > limit && (
        <button type="button" onClick={() => setMore({ key: listKey, limit: limit + PAGE })} className="bq-outline mt-4 w-full">
          더 보기 ({visible.length - limit}개 남음)
        </button>
      )}
    </>
  );

  return (
    <>
      {view === "map" ? (
        <>
          <ScreenHeader title="연결 지도" onBack={onBack} />
          {loading ? (
            <p className="py-[38px] text-center text-muted">불러오는 중…</p>
          ) : failed ? (
            loadError
          ) : (
            <NoteGraphView
              notes={notes}
              links={links}
              linkMap={linkMap}
              noteById={noteById}
              bookTitleById={bookTitleById}
              refIndex={refIndex}
              onLink={openPicker}
              onOpen={openDetail}
              onReadTag={(tag) => setThread({ tags: [tag] })}
              onReadBook={(bookId) => setThread({ tags: [], bookId })}
              onReadPick={() => setThread({ tags: [] })}
            />
          )}
        </>
      ) : (
        <>
          <ScreenHeader title="노트">
            <button type="button" onClick={onOpenMap} className="bq-link px-1.5 text-accent">
              <Icon name="map" size={19} />
              연결 지도
            </button>
            <button type="button" onClick={() => setWriting({ where: "ask" })} aria-label="메모 쓰기" className="bq-icon -mr-2.5">
              <Icon name="plus" />
            </button>
          </ScreenHeader>

          <div className="bq-search">
            <Icon name="search" size={19} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="메모와 일기, 책 제목, #태그 검색"
              aria-label="메모와 일기 검색"
              className="[&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="검색어 지우기" className="bq-icon -mr-2.5">
                <Icon name="close" size={17} />
              </button>
            )}
          </div>

          <div className={`flex items-center justify-between gap-3 ${writers.length > 2 ? "min-h-12" : "min-h-[60px]"}`}>
            <button type="button" onClick={() => setFilterOpen(true)} aria-haspopup="dialog" className="bq-link min-w-0">
              <Icon name="filter" size={17} />
              {/* 태그로 찾을 때는 출처를 가리지 않는다 */}
              <span className="min-w-0 truncate">{tagQuery ? "모든 출처" : sourceLabel}</span>
              <Icon name="down" size={14} />
            </button>
            {tagIndex.size > 0 || onlyBookId ? (
              <button type="button" onClick={openThread} className="bq-link flex-none">
                <Icon name="link" size={17} />
                연결해서 읽기
              </button>
            ) : null}
          </div>

          {writers.length > 2 && (
            <Tabs options={writers} value={writer} onChange={chooseWriter} label="누가 쓴 글" className="!border-b-0 [&>button]:!min-h-11" />
          )}

          {(q || allFound > found.length) && !loading && !failed && (
            <div className={`flex items-center justify-between gap-3 text-[13px] text-muted ${allFound > found.length ? "min-h-11" : `pb-3 ${writers.length > 2 ? "pt-3" : ""}`}`}>
              <p className="min-w-0" aria-live="polite">
                {tagQuery && <b className="text-accent">#{tagQuery} </b>}
                메모 {visible.length - journalsFound}개{journalsFound > 0 && ` · 일기 ${journalsFound}개`}
              </p>
              {allFound > found.length && (
                <button type="button" onClick={() => chooseWriter("all")} className="bq-link flex-none">
                  전체에서 보기 ({allFound}개)
                </button>
              )}
            </div>
          )}

          <div className="border-t-2 border-ink">{list}</div>

          {!loading && !filtering && throwback && (
            <button
              type="button"
              onClick={() => openDetail(throwback.note.id)}
              className="mt-4 flex min-h-[72px] w-full items-center gap-3 border-t border-line py-3 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">그때의 내 생각</span>
                  <span className="flex-none text-[13px] text-muted">{throwback.days}일 전</span>
                </span>
                <span className="mt-0.5 block truncate text-[14px] text-muted">{plainNoteText(throwback.note.content)}</span>
              </span>
              <Icon name="right" size={16} />
            </button>
          )}
        </>
      )}

      {filterOpen && (
        <Sheet title="메모 골라 보기" onClose={() => setFilterOpen(false)}>
          <div>
            <FilterRow on={!tagQuery && source.kind === "all"} count={bookCount + externalCount} onClick={() => chooseSource(ALL)}>
              모든 출처
            </FilterRow>
            <FilterRow on={!tagQuery && source.kind === "book"} count={bookCount} onClick={() => chooseSource({ kind: "book" })}>
              책 메모
            </FilterRow>
            <FilterRow on={!tagQuery && source.kind === "external"} count={externalCount} onClick={() => chooseSource({ kind: "external" })}>
              책 없는 메모
            </FilterRow>
          </div>

          {booksWithNotes.length > 0 && (
            <section className="mt-4 border-t border-line pt-4">
              <h3 className="text-[17px]">책</h3>
              {booksWithNotes.map((b) => (
                <FilterRow
                  key={b.id}
                  on={!tagQuery && source.kind === "one" && source.bookId === b.id}
                  count={b.count}
                  onClick={() => chooseSource({ kind: "one", bookId: b.id })}
                >
                  {b.title}
                </FilterRow>
              ))}
            </section>
          )}

          {/* 연결을 만드는 태그 (두 메모 이상). 한 번 더 누르면 풀린다 */}
          {connectingTags.length > 0 && (
            <section className="mt-4 border-t border-line pt-4">
              <h3 className="text-[17px]">태그</h3>
              <div className="mt-1 flex flex-wrap gap-x-4">
                {connectingTags.map(({ tag, count }) => {
                  const on = tagQueryKey === tag.toLowerCase();
                  return (
                    <button
                      key={tag.toLowerCase()}
                      type="button"
                      aria-pressed={on}
                      onClick={() => chooseTag(tag)}
                      className={`inline-flex min-h-11 min-w-11 items-center gap-1 text-[15px] ${on ? "font-semibold text-accent" : ""}`}
                    >
                      #{tag} <span className="text-[13px] font-normal text-muted">{count}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {hasTrash && (
            <div className="mt-4 border-t border-line">
              <RowButton
                icon="trash"
                title="휴지통"
                sub="삭제한 기록은 30일 동안 복원할 수 있어요"
                onClick={() => {
                  setFilterOpen(false);
                  setTrashOpen(true);
                }}
              />
            </div>
          )}
        </Sheet>
      )}
      {trashOpen && <TrashSheet userId={userId} books={books} onRestored={onMemoChange} onClose={() => setTrashOpen(false)} />}

      {writing?.where === "ask" && (
        <WriteWhereSheet
          books={books}
          onPickBook={(book) => setWriting({ where: "book", bookId: book.id })}
          onPickNone={() => setWriting({ where: "loose" })}
          onClose={() => setWriting(null)}
        />
      )}
      {writing?.where === "loose" && (
        <LooseNoteSheet
          userId={userId}
          graph={graph}
          bookTitleById={bookTitleById}
          onNotice={notify}
          onClose={() => setWriting(null)}
        />
      )}
      {writingBook && (
        <MemoModal
          book={writingBook}
          userId={userId}
          books={books}
          startWriting
          onClose={() => setWriting(null)}
          onMemoCountChange={onMemoChange}
        />
      )}

      {thread && (
        <TagThreadModal
          notes={notes}
          refIndex={refIndex}
          bookTitleById={bookTitleById}
          initialTags={thread.tags}
          bookId={thread.bookId}
          bookPages={books.find((b) => b.id === thread.bookId)?.total_pages}
          onOpen={openDetail}
          onClose={() => setThread(null)}
        />
      )}

      {windows}
    </>
  );
}

/** 골라 보기 창의 한 줄 */
function FilterRow({ on, count, onClick, children }: { on: boolean; count: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="flex min-h-[52px] w-full items-center gap-3 border-b border-hair py-2 text-left last:border-b-0">
      <span className={`min-w-0 flex-1 break-words ${on ? "font-semibold text-accent" : ""}`}>{children}</span>
      <span className="flex-none text-[13px] text-muted">{count}</span>
      <span className="w-5 flex-none">{on && <Icon name="check" size={18} className="text-accent" />}</span>
    </button>
  );
}
