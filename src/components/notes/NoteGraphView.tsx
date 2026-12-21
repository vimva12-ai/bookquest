// 이 파일이 하는 일: 노트 탭 "🕸️ 연결 지도" — 메모와 연결을 그래프로 보여준다
// - 책(회색 큰 점) 주위에 그 책의 메모(초록)가 점선으로 모이고, 외부 메모는 주황
// - 직접 연결(note_links)은 진한 실선, 같은 태그로 이어진 메모는 금색 점선
// - 한 손가락 끌기 = 이동, 두 손가락 = 확대/축소, 마우스 휠 = 확대/축소, 점 탭 = 선택
// 배치 계산은 src/lib/note-graph-layout.ts (정적 배치 — 매 프레임 시뮬레이션하지 않음)
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { buildNoteGraphLayout, nodeRadius, type GraphLayout, type GraphNode } from "@/lib/note-graph-layout";
import { formatNoteDate, noteOriginLabel } from "@/lib/notes";
import { plainNoteText } from "@/lib/wikilinks";
import { tagEdges } from "@/lib/tags";
import { NoteText } from "@/components/notes/NoteText";
import type { NoteLink, ReadingNote } from "@/types/database";

interface Props {
  notes: ReadingNote[];
  links: NoteLink[];
  linkMap: Map<string, Set<string>>;
  noteById: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  refIndex: Map<string, ReadingNote>;
  onLink: (noteId: string) => void;
  onOpen: (noteId: string) => void; // 메모 상세 열기
}

interface View {
  x: number;
  y: number;
  k: number;
}

const IDENTITY: View = { x: 0, y: 0, k: 1 };
const MIN_K = 0.5;
const MAX_K = 6;
const TAP_SLOP_PX = 6;
const LABEL_PX_PER_UNIT = 2.2; // 화면 1px당 배치 단위가 이만큼 커지면(충분히 확대하면) 메모 점 옆에 내용 앞부분을 보여준다
const BOOK_LABEL_PX = 10; // 글자는 확대/화면 크기와 상관없이 항상 이 크기(px)로 보이게 한다
const NOTE_LABEL_PX = 9;
const BOOK_LABEL_CHARS = 10; // 책 이름은 이 글자 수까지 + "…"

function clampK(k: number) {
  return Math.min(MAX_K, Math.max(MIN_K, k));
}

function truncate(s: string, n: number) {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n)}…` : one;
}

// 화면 좌표(clientX/Y) → SVG viewBox 좌표. preserveAspectRatio="xMidYMid meet" 기준
function toViewBox(svg: SVGSVGElement, clientX: number, clientY: number, b: GraphLayout["bounds"]) {
  const rect = svg.getBoundingClientRect();
  const s = Math.max(b.w / rect.width, b.h / rect.height);
  const offX = (rect.width - b.w / s) / 2;
  const offY = (rect.height - b.h / s) / 2;
  return { x: b.x + (clientX - rect.left - offX) * s, y: b.y + (clientY - rect.top - offY) * s, s };
}

// viewBox 점 p를 고정한 채 f배 확대
function zoomAround(v: View, px: number, py: number, f: number): View {
  const k = clampK(v.k * f);
  const real = k / v.k;
  return { k, x: px - (px - v.x) * real, y: py - (py - v.y) * real };
}

export function NoteGraphView({ notes, links, linkMap, noteById, bookTitleById, refIndex, onLink, onOpen }: Props) {
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [view, setView] = useState<View>(IDENTITY);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // 같은 태그로 이어진 메모 쌍 (직접 연결과 겹치는 쌍은 빼서 실선만 보이게)
  const tagPairs = useMemo(
    () => tagEdges(notes, (a, b) => linkMap.get(a)?.has(b) ?? false),
    [notes, linkMap]
  );
  const layout = useMemo(
    () =>
      buildNoteGraphLayout(
        notes,
        links,
        onlyLinked,
        (bookId) => Math.min((bookTitleById.get(bookId) ?? "책").length, BOOK_LABEL_CHARS + 1),
        tagPairs
      ),
    [notes, links, onlyLinked, bookTitleById, tagPairs]
  );
  const nodeById = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const selected = selectedId ? nodeById.get(selectedId) : undefined;

  // 선택한 점과 바로 이어진 점들 (나머지는 흐리게)
  const neighborIds = useMemo(() => {
    if (!selected) return null;
    const ids = new Set<string>([selected.id]);
    for (const e of layout.edges) {
      if (e.a.id === selected.id) ids.add(e.b.id);
      if (e.b.id === selected.id) ids.add(e.a.id);
    }
    return ids;
  }, [selected, layout]);

  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startX: number; startY: number; moved: boolean; nodeId: string | null; pinchDist?: number }>(
    { startX: 0, startY: 0, moved: false, nodeId: null }
  );
  const hasNodes = layout.nodes.length > 0;
  const boundsRef = useRef(layout.bounds);
  useEffect(() => {
    boundsRef.current = layout.bounds;
  }, [layout.bounds]);

  // viewBox 1단위가 화면에서 몇 px인지 (글자 크기를 화면 px로 고정하는 데 사용)
  const [unitsPerPx, setUnitsPerPx] = useState(1);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const b = layout.bounds;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setUnitsPerPx(Math.max(b.w / rect.width, b.h / rect.height));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    return () => ro.disconnect();
  }, [hasNodes, layout.bounds]);

  // 휠 확대/축소 — React onWheel은 passive라 preventDefault가 안 되므로 직접 등록
  // 빈 상태(점 0개)에서는 svg가 없으므로, svg가 다시 생길 때 재등록되도록 hasNodes에 의존
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const p = toViewBox(svg!, e.clientX, e.clientY, boundsRef.current);
      const f = Math.exp(-e.deltaY * 0.0015);
      setView((v) => zoomAround(v, p.x, p.y, f));
    }
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [hasNodes]);

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      const hit = (e.target as Element).closest("[data-node-id]");
      gesture.current = {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        nodeId: hit?.getAttribute("data-node-id") ?? null,
      };
    } else {
      // 두 번째 손가락 → 탭이 아니라 핀치
      gesture.current.moved = true;
      gesture.current.pinchDist = undefined;
    }
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const svg = e.currentTarget;
    const b = boundsRef.current;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 1) {
      const g = gesture.current;
      if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > TAP_SLOP_PX) g.moved = true;
      if (!g.moved) return;
      const { s } = toViewBox(svg, e.clientX, e.clientY, b);
      const dx = (e.clientX - prev.x) * s;
      const dy = (e.clientY - prev.y) * s;
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      return;
    }

    if (pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()];
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      const mid = toViewBox(svg, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2, b);
      const last = gesture.current.pinchDist;
      gesture.current.pinchDist = dist;
      if (last && dist > 0) setView((v) => zoomAround(v, mid.x, mid.y, dist / last));
    }
  }

  function handlePointerUp(e: React.PointerEvent<SVGSVGElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(e.pointerId);
    if (wasSingle && !gesture.current.moved) {
      const id = gesture.current.nodeId;
      setSelectedId((cur) => (id && cur !== id ? id : null));
    }
    // 핀치 후 한 손가락이 남으면 그 위치부터 이동을 이어간다
    const rest = [...pointers.current.values()][0];
    if (rest) gesture.current = { startX: rest.x, startY: rest.y, moved: true, nodeId: null };
  }

  function zoomBy(f: number) {
    const b = layout.bounds;
    setView((v) => zoomAround(v, b.x + b.w / 2, b.y + b.h / 2, f));
  }

  function toggleOnlyLinked() {
    setOnlyLinked((x) => !x);
    setView(IDENTITY);
    setSelectedId(null);
  }

  const linkCount = links.length + tagPairs.length;
  // 선택한 메모와 금색 점선(같은 태그)으로 이어진 메모 수
  const selectedTagCount = selected
    ? tagPairs.filter((p) => p.a === selected.id || p.b === selected.id).length
    : 0;
  const selectedNote = selected?.noteId ? noteById.get(selected.noteId) : undefined;
  const b = layout.bounds;

  return (
    <div className="flex flex-col gap-3">
      {/* 필터 + 범례 */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          onClick={toggleOnlyLinked}
          className={`text-[11px] px-3 py-1 rounded-full transition-colors ${
            onlyLinked
              ? "bg-[#3D5A3E] text-white"
              : "bg-white dark:bg-[#242B24] text-gray-500 dark:text-gray-400 shadow-sm"
          }`}
        >
          {onlyLinked ? "✓ " : ""}연결된 메모만 ({linkCount})
        </button>
        <div className="flex items-center gap-2.5 text-[10px] text-gray-400 dark:text-gray-500">
          <span className="flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-gray-400 dark:bg-gray-500" />책
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-full bg-[#5B8C5A]" />책 메모
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-full bg-[#D4823A]" />외부
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-3 h-0.5 bg-[#3D5A3E] dark:bg-[#6BA368]" />연결
          </span>
          {tagPairs.length > 0 && (
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 border-t-2 border-dotted border-[#C4933F]" />태그
            </span>
          )}
        </div>
      </div>

      {/* 그래프 */}
      <div className="relative bg-white dark:bg-[#242B24] rounded-2xl shadow-sm overflow-hidden">
        {!hasNodes ? (
          <p className="text-xs text-gray-400 text-center py-16 px-6 leading-relaxed whitespace-pre-line">
            {onlyLinked
              ? "아직 연결된 메모가 없어요.\n목록에서 메모의 🔗 연결 버튼으로 이어 보세요."
              : "아직 메모가 없어요."}
          </p>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`}
            preserveAspectRatio="xMidYMid meet"
            className="block w-full h-[420px] touch-none select-none cursor-grab active:cursor-grabbing"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            role="img"
            aria-label={`메모 ${notes.length}개와 연결 ${linkCount}개를 보여주는 연결 지도`}
          >
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {/* 같은 책 묶음 (점선) */}
              {layout.edges
                .filter((e) => e.kind === "member")
                .map((e) => (
                  <line
                    key={`m-${e.a.id}`}
                    x1={e.a.x}
                    y1={e.a.y}
                    x2={e.b.x}
                    y2={e.b.y}
                    strokeWidth={0.8}
                    strokeDasharray="2 2"
                    className="stroke-gray-300 dark:stroke-gray-600"
                    opacity={neighborIds && !(neighborIds.has(e.a.id) && neighborIds.has(e.b.id)) ? 0.25 : 1}
                  />
                ))}
              {/* 같은 태그 (금색 점선) */}
              {layout.edges
                .filter((e) => e.kind === "tag")
                .map((e) => (
                  <line
                    key={`t-${e.a.id}-${e.b.id}`}
                    x1={e.a.x}
                    y1={e.a.y}
                    x2={e.b.x}
                    y2={e.b.y}
                    strokeWidth={1.1}
                    strokeDasharray="1.5 2.5"
                    strokeLinecap="round"
                    className="stroke-[#C4933F]"
                    opacity={neighborIds && !(neighborIds.has(e.a.id) && neighborIds.has(e.b.id)) ? 0.15 : 0.85}
                  />
                ))}
              {/* 직접 연결 (실선) */}
              {layout.edges
                .filter((e) => e.kind === "link")
                .map((e) => (
                  <line
                    key={`l-${e.a.id}-${e.b.id}`}
                    x1={e.a.x}
                    y1={e.a.y}
                    x2={e.b.x}
                    y2={e.b.y}
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    className="stroke-[#3D5A3E] dark:stroke-[#6BA368]"
                    opacity={neighborIds && !(neighborIds.has(e.a.id) && neighborIds.has(e.b.id)) ? 0.2 : 1}
                  />
                ))}
              {/* 점 */}
              {layout.nodes.map((n) => (
                <GraphDot
                  key={n.id}
                  node={n}
                  selected={n.id === selectedId}
                  dimmed={!!neighborIds && !neighborIds.has(n.id)}
                  label={dotLabel(n, view.k / unitsPerPx, noteById, bookTitleById)}
                  unit={unitsPerPx / view.k}
                />
              ))}
            </g>
          </svg>
        )}

        {hasNodes && (
          <div className="absolute top-2 right-2 flex flex-col gap-1">
            {[
              { label: "＋", title: "확대", run: () => zoomBy(1.4) },
              { label: "－", title: "축소", run: () => zoomBy(1 / 1.4) },
              { label: "⤢", title: "전체 보기", run: () => setView(IDENTITY) },
            ].map((btn) => (
              <button
                key={btn.title}
                onClick={btn.run}
                aria-label={btn.title}
                title={btn.title}
                className="w-7 h-7 rounded-lg bg-white/90 dark:bg-[#1A1F1A]/90 text-gray-500 dark:text-gray-400 text-sm shadow-sm hover:text-[#3D5A3E] dark:hover:text-[#6BA368]"
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 선택한 점 정보 */}
      {selected ? (
        <div className="bg-white dark:bg-[#242B24] rounded-2xl px-3 py-2.5 shadow-sm">
          {selectedNote ? (
            <>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 truncate mb-1">
                {selectedNote.source === "external" ? "📥" : "📖"} {noteOriginLabel(selectedNote, bookTitleById)}
              </p>
              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words line-clamp-5">
                <NoteText content={selectedNote.content} refIndex={refIndex} onOpen={onOpen} />
              </p>
              <div className="flex items-center justify-between mt-2">
                <span className="text-[10px] text-gray-400 dark:text-gray-500">
                  {formatNoteDate(selectedNote.created_at)} · 연결 {linkMap.get(selectedNote.id)?.size ?? 0}개
                  {selectedTagCount > 0 && ` · 같은 태그 ${selectedTagCount}개`}
                </span>
                <div className="flex gap-1">
                  <button
                    onClick={() => onLink(selectedNote.id)}
                    className="text-[10px] px-2 py-0.5 rounded-lg text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10 transition-colors"
                  >
                    🔗 연결
                  </button>
                  <button
                    onClick={() => onOpen(selectedNote.id)}
                    className="text-[10px] px-2 py-0.5 rounded-lg bg-[#3D5A3E] text-white dark:bg-[#6BA368] dark:text-[#1A1F1A]"
                  >
                    열기
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
                📚 {(selected.bookId && bookTitleById.get(selected.bookId)) || "책"}
              </p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
                메모 {selected.noteCount}개 · 초록 점을 누르면 메모 내용이 보여요
              </p>
            </>
          )}
        </div>
      ) : (
        hasNodes && <p className="text-[10px] text-gray-400 dark:text-gray-500 text-center">
          점을 누르면 메모가 보여요 · 끌어서 이동 · 두 손가락으로 확대
        </p>
      )}
    </div>
  );
}

function dotLabel(
  n: GraphNode,
  pxPerUnit: number,
  noteById: Map<string, ReadingNote>,
  bookTitleById: Map<string, string>
): string | null {
  if (n.kind === "book") return truncate((n.bookId && bookTitleById.get(n.bookId)) || "책", BOOK_LABEL_CHARS);
  if (pxPerUnit < LABEL_PX_PER_UNIT || !n.noteId) return null;
  const note = noteById.get(n.noteId);
  return note ? truncate(plainNoteText(note.content), 14) : null;
}

function GraphDot({
  node,
  selected,
  dimmed,
  label,
  unit,
}: {
  node: GraphNode;
  selected: boolean;
  dimmed: boolean;
  label: string | null;
  unit: number; // 현재 확대 상태에서 화면 1px = 배치 단위 unit
}) {
  const r = nodeRadius(node);
  const fill =
    node.kind === "book"
      ? "fill-gray-400 dark:fill-gray-500"
      : node.kind === "externalNote"
        ? "fill-[#D4823A]"
        : "fill-[#5B8C5A] dark:fill-[#6BA368]";
  return (
    <g data-node-id={node.id} opacity={dimmed ? 0.25 : 1} className="cursor-pointer">
      {/* 손가락으로 누르기 쉽게 보이지 않는 넓은 판정 영역 */}
      <circle cx={node.x} cy={node.y} r={r + 6} fill="transparent" />
      <circle
        cx={node.x}
        cy={node.y}
        r={selected ? r + 2 : r}
        className={`${fill} ${selected ? "stroke-[#C4933F]" : "stroke-white dark:stroke-[#242B24]"}`}
        strokeWidth={selected ? 2 : 1}
      />
      {/* 글자는 배경색 테두리(paint-order: stroke)를 둘러 점·선 위에서도 읽히게 한다 */}
      {label &&
        (node.kind === "book" ? (
          <text
            x={node.x}
            y={node.y + r + BOOK_LABEL_PX * unit}
            textAnchor="middle"
            fontSize={BOOK_LABEL_PX * unit}
            strokeWidth={3 * unit}
            paintOrder="stroke"
            strokeLinejoin="round"
            className="fill-gray-600 dark:fill-gray-300 stroke-white dark:stroke-[#242B24] pointer-events-none"
          >
            {label}
          </text>
        ) : (
          <text
            x={node.x + r + 2 * unit}
            y={node.y}
            dominantBaseline="central"
            fontSize={NOTE_LABEL_PX * unit}
            strokeWidth={3 * unit}
            paintOrder="stroke"
            strokeLinejoin="round"
            className="fill-gray-600 dark:fill-gray-300 stroke-white dark:stroke-[#242B24] pointer-events-none"
          >
            {label}
          </text>
        ))}
    </g>
  );
}
