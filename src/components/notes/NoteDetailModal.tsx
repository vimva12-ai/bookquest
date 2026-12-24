// 이 파일이 하는 일: 메모 상세 — 본문([[링크]] 누르면 그 메모로 이동) + 연결된 메모(백링크) + 주변 지도
// - 연결된 메모 = note_links로 연결된 메모 ∪ 본문에서 이 메모를 [[ ]]로 가리키는 메모
//   각 항목에 "↗ 이 메모가 언급" / "↩ 이 메모를 언급" 표시
// - 같은 태그 메모 = 태그가 겹치는 메모 (위 연결과 겹치면 뺀다)
// - "공유"는 지금 보는 메모 하나를 공유한다 (ShareNoteButton. 일기에는 없다)
// - 화면 안에서 이동한 기록을 쌓아 "← 뒤로"로 돌아간다
// - MemoModal(z-50) 위, LinkPickerModal(z-60) 아래 → z-[55]
"use client";

import { useEffect, useMemo, useState } from "react";
import { NoteText } from "@/components/notes/NoteText";
import { ShareNoteButton } from "@/components/notes/ShareNoteButton";
import { TagChips } from "@/components/notes/TagChips";
import { friendlyNoteDate, noteOriginLabel, notesMentioning } from "@/lib/notes";
import { bookTitleTag, noteTags, tagRelated } from "@/lib/tags";
import { noteRef, plainNoteText, wikiRefs } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";
import { noteIcon } from "@/lib/journal";

interface Props {
  noteId: string;
  notes: ReadingNote[];
  linkMap: Map<string, Set<string>>;
  noteById: Map<string, ReadingNote>;
  refIndex: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  tagIndex?: Map<string, string[]>; // 같은 태그 메모 찾기 (useNoteGraph.tagIndex)
  onLink: (noteId: string) => void; // 🔗 연결 화면 열기
  onClose: () => void;
}

interface Related {
  note: ReadingNote;
  linked: boolean; // note_links에 있음
  mentionsIt: boolean; // 상대 본문이 이 메모를 [[ ]]로 가리킴
  mentionedHere: boolean; // 이 메모 본문이 상대를 [[ ]]로 가리킴
}

export function NoteDetailModal({ noteId, notes, linkMap, noteById, refIndex, bookTitleById, tagIndex, onLink, onClose }: Props) {
  const [history, setHistory] = useState<string[]>([noteId]);
  const currentId = history[history.length - 1];
  const note = noteById.get(currentId);
  const [shareNotice, setShareNotice] = useState<{ noteId: string; message: string } | null>(null); // 복사했어요 등 (그 메모를 보는 동안만, 잠깐)
  useEffect(() => {
    if (!shareNotice) return;
    const t = setTimeout(() => setShareNotice(null), 2500);
    return () => clearTimeout(t);
  }, [shareNotice]);

  function go(id: string) {
    if (id !== currentId) setHistory((h) => [...h, id]);
  }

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

  return (
    <div
      className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-md max-h-[90dvh] bg-white dark:bg-[#242B24] rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2 min-w-0">
            {history.length > 1 && (
              <button
                onClick={() => setHistory((h) => h.slice(0, -1))}
                className="flex-shrink-0 text-xs px-2 py-1 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                ← 뒤로
              </button>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
              {note ? `${noteIcon(note)} ${noteOriginLabel(note, bookTitleById)}` : "메모"}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-lg flex-shrink-0"
          >
            ✕
          </button>
        </div>

        {!note ? (
          <p className="text-xs text-gray-400 text-center py-10">지워진 메모예요</p>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 py-3 scrollbar-hide flex flex-col gap-4">
            {/* 본문 */}
            <section>
              <p className="text-[15px] leading-7 text-gray-800 dark:text-gray-100 whitespace-pre-wrap break-words">
                <NoteText content={note.content} refIndex={refIndex} onOpen={go} />
              </p>
              <TagChips
                bookTag={note.source === "book" && note.book_id ? bookTitleTag(bookTitleById.get(note.book_id)) : undefined}
                tags={noteTags(note)}
                className="mt-2"
              />
              <div className="flex items-center justify-between mt-2">
                <span className="text-xs text-gray-500 dark:text-gray-400">{friendlyNoteDate(note.created_at)}</span>
                <div className="flex items-center gap-0.5 -mr-2.5">
                  <ShareNoteButton
                    key={note.id} // 다른 메모로 이동하면 두 번 누르기 막기를 새로 센다
                    note={note}
                    bookTitleById={bookTitleById}
                    onNotice={(message) => setShareNotice({ noteId: note.id, message })}
                  />
                  <button
                    onClick={() => onLink(note.id)}
                    className="min-h-9 text-[13px] font-medium px-2.5 rounded-lg text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10 transition-colors"
                  >
                    🔗 연결 추가·해제
                  </button>
                </div>
              </div>
            </section>

            {/* 주변 지도 */}
            {related.length > 0 && (
              <LocalGraph center={note} linkMap={linkMap} noteById={noteById} related={related} onOpen={go} />
            )}

            {/* 연결된 메모 (백링크) */}
            <section>
              <p className="text-[11px] font-medium text-[#3D5A3E] dark:text-[#6BA368] mb-1.5">
                🔗 연결된 메모 {related.length}
              </p>
              {related.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 leading-relaxed">
                  아직 없어요. 메모를 쓸 때 <b>[[</b> 를 치거나 위의 🔗 버튼으로 다른 메모와 이어 보세요.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {related.map(({ note: n, linked, mentionsIt, mentionedHere }) => (
                    <button
                      key={n.id}
                      onClick={() => go(n.id)}
                      className="text-left rounded-xl px-3 py-2 bg-gray-50 dark:bg-[#1A1F1A] hover:bg-[#5B8C5A]/10 transition-colors"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
                          {noteIcon(n)} {noteOriginLabel(n, bookTitleById)}
                        </span>
                        <span className="flex-shrink-0 text-[10px] text-[#3D5A3E] dark:text-[#6BA368]">
                          {mentionedHere && "↗ 언급함 "}
                          {mentionsIt && "↩ 언급됨 "}
                          {!linked && "· 연결 전"}
                        </span>
                      </span>
                      <span className="text-xs text-gray-700 dark:text-gray-300 mt-0.5 line-clamp-2 break-words">
                        {plainNoteText(n.content)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* 같은 태그 메모 (자동 연결) */}
            {sameTag.length > 0 && (
              <section>
                <p className="text-xs font-semibold text-[#8A6420] dark:text-[#E0B868] mb-1.5">🏷 같은 태그 메모 {sameTag.length}</p>
                <div className="flex flex-col gap-1.5">
                  {sameTag.map(({ note: n, shared }) => (
                    <button
                      key={n.id}
                      onClick={() => go(n.id)}
                      className="text-left rounded-xl px-3 py-2 bg-[#C4933F]/[0.07] dark:bg-[#C4933F]/10 hover:bg-[#C4933F]/15 transition-colors"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-xs text-gray-500 dark:text-gray-400 truncate">
                          {noteIcon(n)} {noteOriginLabel(n, bookTitleById)}
                        </span>
                        <span className="flex-shrink-0 text-[11px] text-[#8A6420] dark:text-[#E0B868]">
                          {shared.map((t) => `#${t}`).join(" ")}
                        </span>
                      </span>
                      <span className="text-[13px] leading-5 text-gray-700 dark:text-gray-300 mt-0.5 line-clamp-2 break-words">
                        {plainNoteText(n.content)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* 공유 안내 — 긴 메모를 스크롤한 상태에서도 보이게 창 아래에 띄운다 */}
        {note && shareNotice?.noteId === note.id && (
          <div
            role="status"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 w-max max-w-[90%] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-4 py-2 rounded-full shadow-lg"
          >
            {shareNotice.message}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 주변 지도: 가운데 = 이 메모, 안쪽 원 = 연결된 메모, 바깥 원 = 그 메모들과 연결된 메모 ───

const R1 = 62;
const R2 = 100;
const MAX_HOP2 = 24;

function nodeFill(n: ReadingNote) {
  if (n.source === "journal") return "fill-[#7C8FD0] dark:fill-[#A9B8F0]";
  return n.source === "external" ? "fill-[#D4823A]" : "fill-[#5B8C5A] dark:fill-[#6BA368]";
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
    <section className="rounded-xl bg-gray-50 dark:bg-[#1A1F1A]">
      <svg viewBox="-120 -112 240 224" className="block w-full h-[190px]" role="img" aria-label="이 메모 주변의 연결 지도">
        {edges.map((e, i) => (
          <line
            key={i}
            x1={e.a.x}
            y1={e.a.y}
            x2={e.b.x}
            y2={e.b.y}
            strokeWidth={e.outer ? 0.8 : 1.4}
            className={e.outer ? "stroke-gray-300 dark:stroke-gray-600" : "stroke-[#3D5A3E] dark:stroke-[#6BA368]"}
          />
        ))}
        {hop2.map((n) => (
          <g key={n.note.id} onClick={() => onOpen(n.note.id)} className="cursor-pointer" opacity={0.55}>
            <circle cx={n.x} cy={n.y} r={12} fill="transparent" />
            <circle cx={n.x} cy={n.y} r={4} className={nodeFill(n.note)} />
          </g>
        ))}
        {hop1.map((n) => (
          <g key={n.note.id} onClick={() => onOpen(n.note.id)} className="cursor-pointer">
            <circle cx={n.x} cy={n.y} r={14} fill="transparent" />
            <circle cx={n.x} cy={n.y} r={7} className={`${nodeFill(n.note)} stroke-white dark:stroke-[#1A1F1A]`} strokeWidth={1.5} />
          </g>
        ))}
        <circle cx={0} cy={0} r={11} className={`${nodeFill(center)} stroke-[#C4933F]`} strokeWidth={2.5} />
      </svg>
      <p className="text-[10px] text-gray-400 dark:text-gray-500 text-center pb-1.5">
        가운데가 이 메모 · 점을 누르면 그 메모로 이동
      </p>
    </section>
  );
}
