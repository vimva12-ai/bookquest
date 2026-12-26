// 이 파일이 하는 일: 메모 상세 — 본문([[링크]] 누르면 그 메모로 이동) + 수정·공유 + 연결된 생각(백링크) + 같은 태그 메모 + 주변 지도
// - 연결된 생각 = note_links로 연결된 메모 ∪ 본문에서 이 메모를 [[ ]]로 가리키는 메모
//   각 항목에 "이 메모가 언급"(언급함) / "이 메모를 언급"(언급됨) / 아직 note_links에 없으면 "연결 전" 표시
// - 같은 태그 메모 = 태그가 겹치는 메모 (위 연결과 겹치면 뺀다)
// - "공유"는 지금 보는 메모 하나를 공유한다 (ShareNoteButton. 일기에는 없다)
// - 체크 칸은 여기서 바로 켜고 끈다. 사진은 본문 아래에 모두 보이고, 누르면 크게 본다
// - 수정·삭제·고정·책으로 옮기기는 넘겨받은 것만 보인다 (useNoteWindows가 넘긴다. 기록 탭은 보기·연결만). 일기는 기록 탭에서 고친다
// - 화면 안에서 이동한 기록을 쌓아 "이전 메모"나 휴대폰 뒤로로 돌아간다
// - 책 메모 창(z 50) 위, 메모 연결 창(z 60) 아래 → 기본 z 55
"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PhotoGallery } from "@/components/notes/NotePhotos";
import { NoteRow } from "@/components/notes/NoteRow";
import { NoteText } from "@/components/notes/NoteText";
import { NoteToast } from "@/components/notes/NoteToast";
import { ShareNoteButton } from "@/components/notes/ShareNoteButton";
import { TagChips } from "@/components/notes/TagChips";
import { noteBookTag, noteTitle } from "@/components/notes/note-title";
import { Icon } from "@/components/ui/Icon";
import { MoreLink, RowButton, SectionHead, Sheet } from "@/components/ui/kit";
import { useBackEntries } from "@/lib/back-stack";
import { noteKind } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";
import { bodyOf } from "@/lib/rich-text";
import { friendlyNoteDate, notesMentioning } from "@/lib/notes";
import { noteTags, tagRelated } from "@/lib/tags";
import { noteRef, wikiRefs } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

interface Props {
  noteId: string;
  notes: ReadingNote[];
  linkMap: Map<string, Set<string>>;
  noteById: Map<string, ReadingNote>;
  refIndex: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  tagIndex?: Map<string, string[]>; // 같은 태그 메모 찾기 (useNoteGraph.tagIndex)
  taggingIds?: Set<string>; // 자동 태그를 만드는 중인 메모
  onLink: (noteId: string) => void; // 연결 관리 화면 열기
  onClose: () => void;
  onEdit?: (note: ReadingNote) => void;
  onDelete?: (note: ReadingNote, last: boolean) => void; // last: 지우면 돌아갈 앞 메모가 없다
  onMove?: (note: ReadingNote) => void; // 외부 메모를 책으로 옮기기
  onOpenBook?: (bookId: string) => void; // 책 상세 열기
  onTagClick?: (tag: string) => void; // 그 태그 메모 찾기
  onBookTagClick?: (bookId: string) => void; // 그 책 메모만 보기
  onCheck?: (noteId: string, line: number, text: string, done: boolean) => Promise<string | null>; // 체크 칸 켜고 끄기 (실패하면 보여 줄 말)
  onPin?: (note: ReadingNote, on: boolean) => void; // 맨 위에 고정·풀기
  onOpenDay?: (date: string) => void; // 일기: 그날의 기록 열기
  z?: number;
}

interface Related {
  note: ReadingNote;
  linked: boolean; // note_links에 있음
  mentionsIt: boolean; // 상대 본문이 이 메모를 [[ ]]로 가리킴
  mentionedHere: boolean; // 이 메모 본문이 상대를 [[ ]]로 가리킴
}

function relationLabel(r: Related): string {
  return [r.mentionedHere && "언급함", r.mentionsIt && "언급됨", r.linked ? "연결됨" : "연결 전"].filter(Boolean).join(" · ");
}

export function NoteDetailModal({
  noteId,
  notes,
  linkMap,
  noteById,
  refIndex,
  bookTitleById,
  tagIndex,
  taggingIds,
  onLink,
  onClose,
  onEdit,
  onDelete,
  onMove,
  onOpenBook,
  onTagClick,
  onBookTagClick,
  onCheck,
  onPin,
  onOpenDay,
  z = 55,
}: Props) {
  const [visited, setVisited] = useState<string[]>([noteId]);
  // 보는 중에 지운 메모는 건너뛰고 그 앞에 보던 메모로 돌아간다
  const trail = visited.filter((id) => noteById.has(id));
  // 지운 메모는 지나온 길에서도 뺀다 — 되돌렸을 때 보던 화면이 갑자기 그 메모로 바뀌지 않게
  if (trail.length > 0 && trail.length < visited.length) setVisited(trail);
  const note = trail.length > 0 ? noteById.get(trail[trail.length - 1]) : undefined;
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState<{ noteId: string; message: string } | null>(null); // 복사했어요 등 (그 메모를 보는 동안만, 잠깐)
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  function go(id: string) {
    if (id !== note?.id) setVisited([...trail, id]);
  }
  function goBack() {
    setVisited(trail.slice(0, -1));
  }
  // 휴대폰 뒤로: 이어진 메모를 따라왔으면 먼저 앞 메모로, 처음 메모에서는 창을 닫는다(Sheet)
  useBackEntries(Math.max(0, trail.length - 1), goBack);

  const related = useMemo<Related[]>(() => {
    if (!note) return [];
    const linkedIds = linkMap.get(note.id) ?? new Set<string>();
    const myRefs = wikiRefs(note.content);
    const mentioning = new Set(notesMentioning(note.id, notes).map((n) => n.id));
    const ids = new Set<string>([...linkedIds, ...mentioning]);
    for (const ref of myRefs) {
      const t = refIndex.get(ref);
      if (t && t.id !== note.id) ids.add(t.id);
    }
    return [...ids]
      .map((id) => noteById.get(id))
      .filter((n): n is ReadingNote => Boolean(n))
      .map((n) => ({
        note: n,
        linked: linkedIds.has(n.id),
        mentionsIt: mentioning.has(n.id),
        mentionedHere: myRefs.has(noteRef(n.id)),
      }));
  }, [note, notes, linkMap, noteById, refIndex]);

  const sameTag = useMemo(() => {
    if (!note || !tagIndex) return [];
    const exclude = new Set(related.map((r) => r.note.id));
    return tagRelated(note, tagIndex, noteById, exclude, 8)
      .map((r) => ({ note: noteById.get(r.noteId), shared: r.shared }))
      .filter((r): r is { note: ReadingNote; shared: string[] } => Boolean(r.note));
  }, [note, tagIndex, noteById, related]);

  if (!note) {
    return (
      <Sheet title="메모" variant="full" z={z} onClose={onClose}>
        <div className="py-[38px] text-center">
          <p className="text-muted">메모를 찾을 수 없어요</p>
          <button type="button" onClick={onClose} className="bq-outline mt-5 min-w-28">
            닫기
          </button>
        </div>
      </Sheet>
    );
  }

  const kind = noteKind(note);
  const bookId = kind === "book" ? note.book_id : null;
  const position = positionLabel(note);
  const canEdit = Boolean(onEdit) && kind !== "journal";
  const canMove = Boolean(onMove) && kind === "external";
  const canDelete = Boolean(onDelete) && kind !== "journal";
  const canOpenBook = Boolean(onOpenBook) && Boolean(bookId) && bookTitleById.has(bookId!);
  // 고정·체크 저장은 supabase-migration-memo-tools.sql을 실행한 DB에서만 (그 전에는 칸이 없다)
  const canPin = Boolean(onPin) && kind !== "journal" && note.pinned_at !== undefined;
  const canCheck = Boolean(onCheck) && note.rev !== undefined;
  const hasMenu = canPin || canMove || canDelete || canOpenBook;
  const text = bodyOf(note);

  function pickMenu(run: () => void) {
    setMenuOpen(false);
    run();
  }

  return (
    <Sheet title={noteTitle(note, bookTitleById)} variant="full" z={z} onClose={onClose}>
      {/* 다른 메모로 옮겨 가면 key로 새로 그려 맨 위부터 읽게 한다 (공유 두 번 누르기 막기도 새로 센다) */}
      <DetailTop key={note.id}>
        {trail.length > 1 && (
          <button type="button" onClick={goBack} className="bq-link -mt-2">
            <Icon name="back" size={18} />
            이전 메모
          </button>
        )}
        <div className="flex min-h-11 items-center justify-between gap-2 text-[13px] text-muted">
          <span>
            {[friendlyNoteDate(note.created_at), position, note.pinned_at && "고정됨", kind === "book" && (note.is_public ? "공개" : "나만 보기")]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {hasMenu && (
            <button type="button" onClick={() => setMenuOpen(true)} aria-label="메모 관리" className="bq-icon -mr-2.5 text-ink">
              <Icon name="more" />
            </button>
          )}
        </div>

        {text.trim() !== "" && (
          <div className="mt-2 whitespace-pre-wrap break-words text-[17px] leading-[1.8]">
            <NoteText
              content={text}
              refIndex={refIndex}
              onOpen={go}
              lines
              onCheck={
                canCheck
                  ? async (line, item, done) => {
                      const message = await onCheck!(note.id, line, item, done);
                      if (message) setNotice({ noteId: note.id, message });
                    }
                  : undefined
              }
            />
          </div>
        )}
        <PhotoGallery photos={note.photos} className="mt-4" />
        <TagChips
          bookTag={noteBookTag(note, bookTitleById) || undefined}
          onBookTagClick={onBookTagClick && bookId ? () => onBookTagClick(bookId) : undefined}
          tags={noteTags(note)}
          onTagClick={onTagClick}
          pending={taggingIds?.has(note.id)}
          className="mt-4"
        />

        {kind === "journal" ? (
          onOpenDay && note.record_date ? (
            <button type="button" onClick={() => onOpenDay(note.record_date!)} className="bq-outline mt-6 w-full">
              <Icon name="record" size={18} />
              이날 기록 열기
            </button>
          ) : (
            <p className="mt-5 text-[13px] text-muted">일기는 나만 볼 수 있어요. 고치거나 지우려면 기록 화면에서 그날을 열어 주세요.</p>
          )
        ) : (
          <div className="mt-6 flex gap-2">
            {canEdit && (
              <button type="button" onClick={() => onEdit!(note)} className="bq-outline flex-1">
                <Icon name="record" size={18} />
                수정
              </button>
            )}
            <ShareNoteButton
              note={note}
              bookTitleById={bookTitleById}
              onNotice={(message) => setNotice({ noteId: note.id, message })}
              className="bq-outline flex-1"
            />
          </div>
        )}

        {/* 연결된 생각 (직접 연결 + 서로 언급) */}
        <section className="mt-7 border-t border-line">
          <SectionHead title="연결된 생각" count={related.length}>
            <MoreLink onClick={() => onLink(note.id)}>연결 관리</MoreLink>
          </SectionHead>
          {related.length === 0 ? (
            <p className="pb-5 leading-[1.75] text-muted">
              아직 없어요. 메모를 쓸 때 [[ 를 치거나 “연결 관리”에서 다른 메모와 이어 보세요.
            </p>
          ) : (
            related.map((r) => (
              <NoteRow key={r.note.id} note={r.note} bookTitleById={bookTitleById} refIndex={refIndex} onOpen={go} hint={relationLabel(r)} />
            ))
          )}
        </section>

        {/* 같은 태그 메모 (저장하지 않고 태그로 계산한다) */}
        {sameTag.length > 0 && (
          <section className="border-t border-line">
            <SectionHead title="같은 태그 메모" count={sameTag.length} />
            {sameTag.map((r) => (
              <NoteRow
                key={r.note.id}
                note={r.note}
                bookTitleById={bookTitleById}
                refIndex={refIndex}
                onOpen={go}
                hint={<span className="text-[14px] text-accent">{r.shared.map((t) => `#${t}`).join(" ")}</span>}
              />
            ))}
          </section>
        )}

        {related.length > 0 && (
          <section className="border-t border-line">
            <SectionHead title="주변 지도" />
            <LocalGraph center={note} linkMap={linkMap} noteById={noteById} related={related} onOpen={go} />
          </section>
        )}
      </DetailTop>

      {menuOpen && (
        <Sheet title="메모 관리" z={z + 5} onClose={() => setMenuOpen(false)}>
          {canPin && (
            <RowButton
              icon="pin"
              title={note.pinned_at ? "고정 풀기" : "맨 위에 고정"}
              sub={note.pinned_at ? undefined : "노트와 책 메모 목록에서 맨 위에 보여요"}
              onClick={() => pickMenu(() => onPin!(note, !note.pinned_at))}
            />
          )}
          {canMove && (
            <RowButton
              icon="move"
              title="책으로 옮기기"
              sub="쓴 날짜·태그·연결은 그대로 남아요"
              onClick={() => pickMenu(() => onMove!(note))}
            />
          )}
          {canOpenBook && <RowButton icon="book" title="이 책 보기" onClick={() => pickMenu(() => onOpenBook!(bookId!))} />}
          {canDelete && (
            <RowButton
              icon="trash"
              title={<span className="text-danger">메모 삭제</span>}
              onClick={() => pickMenu(() => onDelete!(note, trail.every((id) => id === note.id)))}
            />
          )}
        </Sheet>
      )}

      {notice?.noteId === note.id && <NoteToast>{notice.message}</NoteToast>}
    </Sheet>
  );
}

/** 새로 그려질 때 창을 맨 위로 올린다 */
function DetailTop({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.closest('[role="dialog"]')?.scrollTo({ top: 0 });
  }, []);
  return <div ref={ref}>{children}</div>;
}

// ─── 주변 지도: 가운데 = 이 메모, 안쪽 원 = 연결된 메모, 바깥 원 = 그 메모들과 연결된 메모 ───

const R1 = 62;
const R2 = 100;
const MAX_HOP2 = 24;

// 책 메모 = 검은 점, 외부 메모 = 금색 점, 일기 = 회색 점
function nodeFill(n: ReadingNote) {
  if (n.source === "journal") return "fill-bar";
  return n.source === "external" ? "fill-gold" : "fill-ink";
}

function LocalGraph({
  center,
  linkMap,
  noteById,
  related,
  onOpen,
}: {
  center: ReadingNote;
  linkMap: Map<string, Set<string>>;
  noteById: Map<string, ReadingNote>;
  related: Related[];
  onOpen: (id: string) => void;
}) {
  const { hop1, hop2, edges } = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    pos.set(center.id, { x: 0, y: 0 });
    const hop1 = related.map((r, i) => {
      const a = (i / related.length) * Math.PI * 2 - Math.PI / 2;
      const p = { x: Math.cos(a) * R1, y: Math.sin(a) * R1 };
      pos.set(r.note.id, p);
      return { note: r.note, ...p, angle: a };
    });

    // 2단계: 안쪽 메모마다 그 메모와 연결된(아직 안 그린) 메모를 바깥 원, 부모 쪽 각도에 모아 놓는다
    const hop2: { note: ReadingNote; x: number; y: number }[] = [];
    const edges: { a: { x: number; y: number }; b: { x: number; y: number }; outer: boolean }[] = [];
    for (const h of hop1) edges.push({ a: { x: 0, y: 0 }, b: h, outer: false });
    const spread = (Math.PI * 2) / Math.max(hop1.length, 1);
    for (const h of hop1) {
      const kids = [...(linkMap.get(h.note.id) ?? [])].filter((id) => !pos.has(id) && noteById.has(id));
      kids.forEach((id, j) => {
        if (hop2.length >= MAX_HOP2) return;
        const a = h.angle + ((j + 1) / (kids.length + 1) - 0.5) * spread * 0.8;
        const p = { x: Math.cos(a) * R2, y: Math.sin(a) * R2 };
        pos.set(id, p);
        hop2.push({ note: noteById.get(id)!, ...p });
        edges.push({ a: h, b: p, outer: true });
      });
      // 안쪽 메모끼리 서로 연결돼 있으면 그 선도
      for (const other of hop1) {
        if (other.note.id > h.note.id && linkMap.get(h.note.id)?.has(other.note.id)) {
          edges.push({ a: h, b: other, outer: false });
        }
      }
    }
    return { hop1, hop2, edges };
  }, [center.id, related, linkMap, noteById]);

  return (
    <div className="pb-2">
      <svg viewBox="-120 -112 240 224" className="block h-[260px] w-full" role="img" aria-label="이 메모 주변의 연결 지도">
        {edges.map((e, i) => (
          <line
            key={i}
            x1={e.a.x}
            y1={e.a.y}
            x2={e.b.x}
            y2={e.b.y}
            strokeWidth={e.outer ? 0.8 : 1.2}
            className={e.outer ? "stroke-line" : "stroke-muted"}
          />
        ))}
        {hop2.map((n) => (
          <g key={n.note.id} onClick={() => onOpen(n.note.id)} className="cursor-pointer" opacity={0.55}>
            <circle cx={n.x} cy={n.y} r={14} fill="transparent" />
            <circle cx={n.x} cy={n.y} r={4} className={nodeFill(n.note)} />
          </g>
        ))}
        {hop1.map((n) => (
          <g key={n.note.id} onClick={() => onOpen(n.note.id)} className="cursor-pointer">
            <circle cx={n.x} cy={n.y} r={19} fill="transparent" />
            <circle cx={n.x} cy={n.y} r={7} className={`${nodeFill(n.note)} stroke-paper`} strokeWidth={1.5} />
          </g>
        ))}
        <circle cx={0} cy={0} r={11} className={`${nodeFill(center)} stroke-accent`} strokeWidth={3} />
      </svg>
      <p className="text-center text-[13px] text-muted">가운데가 이 메모예요. 점을 누르면 그 메모로 가요.</p>
    </div>
  );
}
