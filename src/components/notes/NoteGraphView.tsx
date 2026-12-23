// 이 파일이 하는 일: 노트 탭 "🕸️ 연결 지도" — 메모와 연결을 숲속 밤하늘의 별자리처럼 보여준다
// - 책은 금백색 기준별, 책 메모는 민트 별, 외부 메모는 살구색 별. 연결이 많을수록 별이 크다
// - 직접 연결은 가느다란 빛의 실선, 같은 태그는 금빛 점선, 같은 책 묶음은 희미한 파선
// - 한 손가락 끌기 = 이동(별 위에서 끌면 별을 당김), 두 손가락 = 확대/축소, 휠 = 확대/축소, 별 탭 = 선택
// - 별이나 금빛 점선을 두 번 탭 = 같은 태그로 이어진 묶음을 "🧵 연결해서 읽기"로 연다 (태그가 여러 개면 지도 위에서 고른다). 책 별이면 그 책 메모
// - 선택한 메모 카드의 #태그를 누르면 그 태그의 별자리만 밝게 보인다 → 지도 아래 "🧵 연결해서 읽기"로 그 메모들을 한 줄로 읽는다
// 배치·물리는 src/lib/note-graph-layout.ts, 그리기·움직임은 src/lib/note-graph-scene.ts (Canvas 2D)
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildNoteGraph, linkedNoteIds, SETTLE_TICKS } from "@/lib/note-graph-layout";
import { ConstellationScene, STAR_COLORS } from "@/lib/note-graph-scene";
import { formatNoteDate, noteOriginLabel } from "@/lib/notes";
import { plainNoteText } from "@/lib/wikilinks";
import { buildTagIndex, noteTags, tagEdges } from "@/lib/tags";
import { NoteText } from "@/components/notes/NoteText";
import { TagChips } from "@/components/notes/TagChips";
import type { NoteLink, ReadingNote } from "@/types/database";
import { noteIcon } from "@/lib/journal";

interface Props {
  notes: ReadingNote[];
  links: NoteLink[];
  linkMap: Map<string, Set<string>>;
  noteById: Map<string, ReadingNote>;
  bookTitleById: Map<string, string>;
  refIndex: Map<string, ReadingNote>;
  onLink: (noteId: string) => void;
  onOpen: (noteId: string) => void; // 메모 상세 열기
  onReadTag: (tag: string) => void; // 이 태그 메모를 연결해서 읽기 (TagThreadModal)
  onReadBook: (bookId: string) => void; // 이 책 메모를 연결해서 읽기
}

const TAP_SLOP_PX = 6;
const TAP_RADIUS_PX = 22; // 이 안에서 가장 가까운 별을 고른다
const DRAG_RADIUS_PX = 12; // 이 안에서 끌기 시작하면 별을 당긴다 (밖이면 지도 이동)
const EDGE_TAP_PX = 14; // 두 번 탭으로 선을 고를 때 이 안의 가장 가까운 선
const DOUBLE_TAP_MS = 450; // 첫 탭에서 손을 뗀 뒤 이 안에 다시 눌렀다 떼면 두 번 탭 (길게 누른 것은 빠진다)
const DOUBLE_TAP_PX = 30;
const BOOK_LABEL_CHARS = 10;
const NOTE_LABEL_CHARS = 14;

// 일기 별 이름표: 본문 대신 날짜 ("12/22 일기")
function journalStarLabel(recordDate: string | null | undefined) {
  const [, m, d] = (recordDate ?? "").split("-").map(Number);
  return m && d ? `${m}/${d} 일기` : "일기";
}

function truncate(s: string, n: number) {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n)}…` : one;
}

// 한 번 탭한 기록 — 다음 탭이 두 번 탭인지 볼 때 쓴다. 첫 탭에 카메라가 움직이므로 "무엇을 눌렀는지"는 첫 탭 것을 쓴다
interface Tap {
  at: number;
  x: number;
  y: number;
  starId: string | null;
  pair: [string, string] | null; // 별이 아니라 선을 눌렀을 때 양쪽 메모
  selectedId: string | null; // 그때 골라져 있던 별
  tagFocus: string | null; // 그때 켜져 있던 태그 별자리
}

// 두 번 탭으로 창을 열면, 손을 뗄 때 뒤따라오는 click이 방금 뜬 창(바깥 = 닫기, 메모 = 상세 열기)을 누른다 → 그 한 번만 버린다
function swallowNextClick() {
  const stop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 350);
}

const ZOOM_BUTTONS = [
  { label: "＋", title: "확대", factor: 1.4 },
  { label: "－", title: "축소", factor: 1 / 1.4 },
  { label: "⤢", title: "전체 보기", factor: 0 }, // 0 = 화면에 맞추기
];

// 배경 먼지별 — 고정 시드라 매번 같은 하늘 (진짜 메모와 헷갈리지 않게 빛 번짐 없음)
const DUST = (() => {
  let seed = 20261222;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  return Array.from({ length: 70 }, (_, i) => ({
    left: rand() * 100,
    top: rand() * 100,
    size: 0.7 + rand() * 1.0,
    opacity: 0.08 + rand() * 0.16,
    twinkle: i % 9 === 0,
    delay: rand() * 6,
  }));
})();

export function NoteGraphView({ notes, links, linkMap, noteById, bookTitleById, refIndex, onLink, onOpen, onReadTag, onReadBook }: Props) {
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tagFocus, setTagFocus] = useState<string | null>(null);
  const [tagPick, setTagPick] = useState<string[] | null>(null); // 두 번 탭한 묶음의 태그가 여러 개일 때 고르기 (빈 배열이면 "없어요" 안내)

  // 같은 태그로 이어진 메모 쌍 (직접 연결과 겹치는 쌍은 빼서 실선만 보이게)
  const tagPairs = useMemo(
    () => tagEdges(notes, (a, b) => linkMap.get(a)?.has(b) ?? false),
    [notes, linkMap]
  );
  const linkedIds = useMemo(() => linkedNoteIds(links, tagPairs), [links, tagPairs]);
  const shownNotes = useMemo(
    () => (onlyLinked ? notes.filter((n) => linkedIds.has(n.id)) : notes),
    [notes, onlyLinked, linkedIds]
  );
  const linkedCount = useMemo(() => notes.filter((n) => linkedIds.has(n.id)).length, [notes, linkedIds]);
  const tagIndex = useMemo(() => buildTagIndex(shownNotes), [shownNotes]);
  const hasNodes = shownNotes.length > 0;
  const hasJournal = shownNotes.some((n) => n.source === "journal");

  // 지금 지도에 있는 것만 선택으로 인정 (메모 삭제·필터 전환 뒤 남은 선택은 무시)
  const candidate = selectedId ? noteById.get(selectedId) : undefined;
  const selectedNote = candidate && (!onlyLinked || linkedIds.has(candidate.id)) ? candidate : undefined;
  const selectedBookId = selectedId?.startsWith("book:") ? selectedId.slice(5) : null;
  const selectedBookCount = selectedBookId
    ? shownNotes.filter((n) => n.source === "book" && n.book_id === selectedBookId).length
    : 0;
  const activeSelectedId = selectedNote || selectedBookCount > 0 ? selectedId : null;
  const tagFocusIds = useMemo(() => {
    if (!tagFocus) return null;
    const ids = tagIndex.get(tagFocus.toLowerCase());
    return ids && ids.length > 0 ? new Set(ids) : null;
  }, [tagFocus, tagIndex]);

  // 별 이름표 글자
  const labels = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of shownNotes) {
      m.set(n.id, n.source === "journal" ? journalStarLabel(n.record_date) : truncate(plainNoteText(n.content), NOTE_LABEL_CHARS));
      if (n.source === "book" && n.book_id && !m.has(`book:${n.book_id}`)) {
        m.set(`book:${n.book_id}`, truncate(bookTitleById.get(n.book_id) ?? "책", BOOK_LABEL_CHARS));
      }
    }
    return m;
  }, [shownNotes, bookTitleById]);

  // ── 캔버스·장면 ───────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<ConstellationScene | null>(null);
  const rafRef = useRef<number | null>(null);
  const dprRef = useRef(1);
  const builtOnlyLinked = useRef<boolean | null>(null);

  const getScene = useCallback(() => {
    if (!sceneRef.current) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sceneRef.current = new ConstellationScene(reduced);
    }
    return sceneRef.current;
  }, []);

  // 그릴 게 있을 때만 requestAnimationFrame을 돌린다 (가만히 있으면 멈춤 — 배터리 절약)
  const kick = useCallback(() => {
    if (rafRef.current !== null) return;
    const loop = (now: number) => {
      const scene = sceneRef.current;
      const ctx = canvasRef.current?.getContext("2d");
      if (!scene || !ctx) {
        rafRef.current = null;
        return;
      }
      const more = scene.step(now);
      const dpr = dprRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene.draw(ctx);
      rafRef.current = more ? requestAnimationFrame(loop) : null;
    };
    rafRef.current = requestAnimationFrame(loop);
  }, []);

  // 사라질 때 정리. 장면도 버려서 다시 붙으면(개발 모드 StrictMode 포함) 처음부터 새로 그린다
  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      sceneRef.current = null;
      builtOnlyLinked.current = null;
    },
    []
  );

  // 캔버스 크기 (HiDPI는 2배까지만 — 휴대폰 메모리·속도)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = getScene();
    scene.fontFamily = getComputedStyle(canvas).fontFamily || "sans-serif";
    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      dprRef.current = dpr;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      scene.setSize(rect.width, rect.height);
      kick();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [getScene, kick]);

  // 데이터가 바뀌면 지도를 다시 만든다. 처음·필터 전환이면 별이 켜지는 연출, 아니면 위치를 이어받아 부드럽게
  useEffect(() => {
    const scene = getScene();
    const fresh = builtOnlyLinked.current !== onlyLinked || scene.graph.nodes.length === 0;
    const prev = fresh ? undefined : new Map(scene.graph.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    scene.setGraph(buildNoteGraph(notes, links, onlyLinked, tagPairs, prev, fresh ? SETTLE_TICKS : 0), fresh);
    builtOnlyLinked.current = onlyLinked;
    kick();
  }, [notes, links, onlyLinked, tagPairs, getScene, kick]);

  useEffect(() => {
    const scene = getScene();
    scene.labels = labels;
    kick();
  }, [labels, getScene, kick]);

  useEffect(() => {
    const scene = getScene();
    scene.setSelection(activeSelectedId);
    scene.setTagFocus(tagFocusIds);
    scene.setTagChip(!!tagFocusIds);
    kick();
  }, [activeSelectedId, tagFocusIds, getScene, kick]);

  // 휠 확대/축소 — React onWheel은 passive라 preventDefault가 안 되므로 직접 등록
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const rect = canvas!.getBoundingClientRect();
      getScene().zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
      kick();
    }
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [getScene, kick]);

  // ── 손가락·마우스 ─────────────────────────────────────
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    startX: number;
    startY: number;
    moved: boolean;
    tapId: string | null;
    dragId: string | null;
    dragging?: boolean; // 별을 당기기 시작했는지 (도중에 별이 사라지면 지도 이동으로 바꾸지 않는다)
    pinch?: { dist: number; x: number; y: number };
  }>({ startX: 0, startY: 0, moved: false, tapId: null, dragId: null });
  const lastTap = useRef<Tap | null>(null);

  // 다른 창으로 가면(포인터 끝 이벤트를 못 받을 수 있음) 누르고 있던 상태를 모두 정리
  useEffect(() => {
    function reset() {
      pointers.current.clear();
      lastTap.current = null;
      gesture.current = { startX: 0, startY: 0, moved: true, tapId: null, dragId: null };
      const scene = sceneRef.current;
      if (scene?.dragging) {
        scene.endDrag();
        kick();
      }
    }
    window.addEventListener("blur", reset);
    return () => window.removeEventListener("blur", reset);
  }, [kick]);

  function pinchState() {
    const [p1, p2] = [...pointers.current.values()];
    return { dist: Math.hypot(p1.x - p2.x, p1.y - p2.y), x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  }

  function local(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return; // 오른쪽·가운데 버튼은 무시
    const scene = getScene();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 1) {
      gesture.current = {
        startX: p.x,
        startY: p.y,
        moved: false,
        tapId: scene.hitTest(p.x, p.y, TAP_RADIUS_PX)?.id ?? null,
        dragId: scene.hitTest(p.x, p.y, DRAG_RADIUS_PX)?.id ?? null,
      };
    } else {
      // 두 번째 손가락 → 별 당기기를 놓고 핀치로
      if (scene.dragging) scene.endDrag();
      gesture.current = {
        ...gesture.current,
        moved: true,
        dragId: null,
        dragging: false,
        pinch: pointers.current.size === 2 ? pinchState() : undefined,
      };
      kick();
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const scene = getScene();
    const p = local(e);
    const prev = pointers.current.get(e.pointerId);
    if (!prev) {
      // 누르지 않은 마우스 → 올린 별과 이웃을 밝게
      if (e.pointerType === "mouse") {
        const hit = scene.hitTest(p.x, p.y, 14);
        scene.setHover(hit?.id ?? null);
        e.currentTarget.style.cursor = hit ? "pointer" : "grab";
        kick();
      }
      return;
    }
    pointers.current.set(e.pointerId, p);

    if (pointers.current.size === 1) {
      const g = gesture.current;
      if (!g.moved && Math.hypot(p.x - g.startX, p.y - g.startY) > TAP_SLOP_PX) {
        g.moved = true;
        const node = g.dragId ? scene.graph.nodes.find((n) => n.id === g.dragId) : undefined;
        if (node) {
          scene.startDrag(node);
          g.dragging = true;
        }
      }
      if (!g.moved) return;
      if (scene.dragging) scene.moveDrag(p.x, p.y);
      else if (!g.dragging) scene.panBy(p.x - prev.x, p.y - prev.y);
      kick();
      return;
    }

    if (pointers.current.size === 2) {
      // 두 손가락 사이 거리 = 확대/축소, 가운데 점의 이동 = 지도 이동
      const cur = pinchState();
      const last = gesture.current.pinch;
      gesture.current.pinch = cur;
      if (last && last.dist > 0 && cur.dist > 0) {
        // 이전 가운데 점을 기준으로 확대한 뒤, 가운데 점이 움직인 만큼 옮긴다 (손가락 아래 지점이 그대로 따라오게)
        scene.zoomAt(last.x, last.y, cur.dist / last.dist);
        scene.panBy(cur.x - last.x, cur.y - last.y);
        kick();
      }
    }
  }

  function finishPointer(e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) {
    if (!pointers.current.has(e.pointerId)) return;
    const scene = getScene();
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(e.pointerId);
    if (scene.dragging && pointers.current.size === 0) {
      scene.endDrag();
      kick();
    }
    if (wasSingle) {
      const g = gesture.current;
      const first = lastTap.current;
      lastTap.current = null;
      if (!g.moved && !cancelled) {
        const isDouble =
          !!first &&
          e.timeStamp - first.at <= DOUBLE_TAP_MS &&
          Math.hypot(g.startX - first.x, g.startY - first.y) <= DOUBLE_TAP_PX;
        if (isDouble && handleDoubleTap(first)) {
          swallowNextClick();
        } else {
          const edge = g.tapId
            ? null
            : scene.hitEdge(g.startX, g.startY, EDGE_TAP_PX, (a, b) => sharedTags(a, b).length > 0);
          lastTap.current = {
            at: e.timeStamp,
            x: g.startX,
            y: g.startY,
            starId: g.tapId,
            pair: edge ? [edge.a.id, edge.b.id] : null,
            selectedId: activeSelectedId,
            tagFocus: tagFocusIds ? tagFocus : null,
          };
          handleTap(g.tapId);
        }
      }
    }
    // 핀치 후 한 손가락이 남으면 그 위치부터 이동을 이어간다
    const rest = [...pointers.current.values()][0];
    if (rest) gesture.current = { startX: rest.x, startY: rest.y, moved: true, tapId: null, dragId: null };
    if (pointers.current.size === 2) gesture.current.pinch = pinchState();
  }

  /** 두 메모에 모두 붙은 태그 */
  function sharedTags(a: string, b: string): string[] {
    const na = noteById.get(a);
    const nb = noteById.get(b);
    if (!na || !nb) return [];
    const inB = new Set(noteTags(nb).map((t) => t.toLowerCase()));
    return noteTags(na).filter((t) => inB.has(t.toLowerCase()));
  }

  // 두 번 탭 → 같은 태그로 이어진 묶음(책 별이면 그 책 메모)을 한 줄로 읽는다. 읽을 게 없으면(별자리가 꺼진 채 빈 하늘) false → 보통 탭으로 처리
  function handleDoubleTap(first: Tap): boolean {
    const idsOf = (tag: string) => tagIndex.get(tag.toLowerCase()) ?? [];
    const note = first.starId ? noteById.get(first.starId) : undefined;
    // 태그 별자리가 켜져 있으면 어디를 두 번 눌러도(별 사이 빈 곳·흐려진 책 별 포함) 그 별자리를 읽는다.
    // 별자리 밖의 메모를 눌렀을 때만 그 메모의 태그로 읽는다
    const focused = first.tagFocus && (!note || idsOf(first.tagFocus).includes(note.id)) ? first.tagFocus : null;
    if (!focused && first.starId?.startsWith("book:")) {
      setSelectedId(first.starId);
      setTagPick(null);
      onReadBook(first.starId.slice(5));
      return true;
    }
    const tags = focused
      ? [focused]
      : note
        ? noteTags(note).filter((t) => idsOf(t).length >= 2)
        : first.pair
          ? sharedTags(...first.pair)
          : [];
    if (!note && tags.length === 0) return false;
    // 첫 탭이 끄거나 바꾼 선택·별자리를 되돌려 둔다
    setSelectedId(note?.id ?? first.selectedId);
    if (focused) {
      setTagFocus(focused);
      getScene().focusGroup(idsOf(focused)); // 첫 탭에 다른 별 쪽으로 간 지도를 별자리로 되돌린다
      kick();
    }
    if (tags.length === 1) {
      setTagPick(null);
      onReadTag(tags[0]);
    } else {
      setTagPick(tags);
    }
    return true;
  }

  function handleTap(id: string | null) {
    setTagPick(null);
    if (!id) {
      // 빈 하늘 → 전체로 돌아가기
      setSelectedId(null);
      setTagFocus(null);
      return;
    }
    if (id === activeSelectedId) {
      setSelectedId(null);
      return;
    }
    setSelectedId(id);
    if (tagFocusIds && !tagFocusIds.has(id)) setTagFocus(null);
    getScene().focusCamera(id);
    kick();
  }

  // 태그 별자리 켜기/끄기. 켤 때는 그 태그의 별이 모두 보이게 카메라를 옮긴다
  function toggleTagFocus(tag: string) {
    setTagPick(null);
    if (tagFocus?.toLowerCase() === tag.toLowerCase()) {
      setTagFocus(null);
      return;
    }
    setTagFocus(tag);
    const ids = tagIndex.get(tag.toLowerCase());
    if (ids && ids.length > 0) {
      getScene().focusGroup(ids);
      kick();
    }
  }

  function zoomBy(f: number) {
    const scene = getScene();
    scene.zoomAt(scene.width / 2, scene.height / 2, f, true);
    kick();
  }

  function fitAll() {
    getScene().fit(true);
    kick();
  }

  function toggleOnlyLinked() {
    setOnlyLinked((x) => !x);
    setSelectedId(null);
    setTagFocus(null);
    setTagPick(null);
  }

  // 선택한 메모와 금색 점선(같은 태그)으로 이어진 메모 수
  const selectedTagCount = selectedNote
    ? tagPairs.filter((p) => p.a === selectedNote.id || p.b === selectedNote.id).length
    : 0;
  const selectedTags = selectedNote ? noteTags(selectedNote) : [];
  // 고르는 동안 메모·태그가 바뀌면 더는 묶음이 아닌 태그를 뺀다
  const pickTags = tagPick?.filter((t) => (tagIndex.get(t.toLowerCase())?.length ?? 0) >= 2);

  return (
    <div className="flex flex-col gap-3">
      {/* 필터 */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={toggleOnlyLinked}
          aria-pressed={onlyLinked}
          className={`text-xs min-h-8 px-3 rounded-full transition-colors ${
            onlyLinked
              ? "bg-[#3D5A3E] text-white"
              : "bg-white dark:bg-[#242B24] text-gray-500 dark:text-gray-400 shadow-sm"
          }`}
        >
          {onlyLinked ? "✓ " : ""}연결된 메모만 ({linkedCount})
        </button>
        <span className="text-[11px] text-gray-400 dark:text-gray-500">
          메모 {shownNotes.length}개 · 연결 {links.length + tagPairs.length}개
        </span>
      </div>

      {/* 밤하늘 */}
      <div className="relative h-[420px] rounded-[20px] overflow-hidden ring-1 ring-inset ring-white/5 bg-[radial-gradient(ellipse_at_50%_40%,#19372F_0%,#0D201F_100%)] dark:bg-[radial-gradient(ellipse_at_50%_40%,#112A25_0%,#081614_100%)]">
        {/* 먼지별 */}
        <div className="absolute inset-0 pointer-events-none" aria-hidden>
          {DUST.map((d, i) => (
            <span
              key={i}
              className={`absolute rounded-full bg-white ${d.twinkle ? "bq-twinkle" : ""}`}
              style={
                {
                  left: `${d.left}%`,
                  top: `${d.top}%`,
                  width: d.size,
                  height: d.size,
                  opacity: d.opacity,
                  "--bq-o": d.opacity,
                  animationDelay: d.twinkle ? `${d.delay}s` : undefined,
                } as React.CSSProperties
              }
            />
          ))}
        </div>

        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full touch-none select-none cursor-grab active:cursor-grabbing"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishPointer(e, false)}
          onPointerCancel={(e) => finishPointer(e, true)}
          onLostPointerCapture={(e) => finishPointer(e, true)}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse" && !pointers.current.has(e.pointerId)) {
              getScene().setHover(null);
              kick();
            }
          }}
          role="img"
          aria-label={`메모 ${shownNotes.length}개와 연결 ${links.length + tagPairs.length}개를 별자리처럼 보여주는 연결 지도. 메모 목록은 책 메모·외부 메모 탭에서 볼 수 있어요.`}
        />

        {!hasNodes && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <p className="text-sm leading-relaxed text-[#CFE3D9]/80 whitespace-pre-line">
              {onlyLinked
                ? "아직 첫 별자리를 기다리고 있어요.\n메모를 🔗 연결하거나 같은 태그를 붙여 보세요."
                : "아직 메모가 없어요.\n메모를 남기면 여기에 별이 떠요."}
            </p>
            {onlyLinked && (
              <button
                onClick={toggleOnlyLinked}
                className="min-h-9 px-4 rounded-full text-xs font-medium text-[#FFEDBE] bg-white/10 hover:bg-white/15"
              >
                모든 메모 보기
              </button>
            )}
          </div>
        )}

        {/* 태그 별자리 표시 */}
        {tagFocus && tagFocusIds && (
          <button
            onClick={() => setTagFocus(null)}
            className="absolute top-3 left-3 flex items-center gap-1.5 min-h-8 px-3 rounded-full text-xs font-medium text-[#FFE9B0] bg-[#E2BF80]/15 ring-1 ring-inset ring-[#E2BF80]/30 backdrop-blur-sm"
            aria-label={`#${tagFocus} 별자리 보기 끄기`}
          >
            #{tagFocus} · {tagFocusIds.size}개 <span aria-hidden className="text-[#FFE9B0]/70">✕</span>
          </button>
        )}

        {hasNodes && (
          <div className="absolute top-3 right-3 flex flex-col gap-1.5">
            {ZOOM_BUTTONS.map((btn) => (
              <button
                key={btn.title}
                onClick={() => (btn.factor ? zoomBy(btn.factor) : fitAll())}
                aria-label={btn.title}
                title={btn.title}
                className="w-8 h-8 rounded-full bg-white/[0.07] ring-1 ring-inset ring-white/10 text-[#CFE3D9]/75 text-sm backdrop-blur-sm hover:text-white hover:bg-white/[0.12] transition-colors"
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}

        {/* 두 번 탭한 묶음에 태그가 여러 개 → 어느 태그로 읽을지 고르기 */}
        {hasNodes && pickTags && (
          <div
            role="group"
            aria-label="연결해서 읽을 태그 고르기"
            className="absolute left-3 right-3 bottom-8 z-10 rounded-2xl p-3 bg-[#0B1D1A]/90 ring-1 ring-inset ring-[#E2BF80]/30 backdrop-blur-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-[#FFE9B0]">
                {pickTags.length > 0 ? "🧵 어떤 태그로 연결해서 읽을까요?" : "같은 태그가 붙은 다른 메모가 아직 없어요"}
              </p>
              <button
                onClick={() => setTagPick(null)}
                aria-label="태그 고르기 닫기"
                className="flex-shrink-0 w-8 h-8 -my-1 -mr-1 rounded-full text-sm text-[#CFE3D9]/75 hover:text-white hover:bg-white/10"
              >
                ✕
              </button>
            </div>
            {pickTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5 max-h-32 overflow-y-auto overscroll-contain">
                {pickTags.map((tag) => (
                  <button
                    key={tag.toLowerCase()}
                    onClick={() => {
                      setTagPick(null);
                      onReadTag(tag);
                    }}
                    className="min-h-9 px-3 rounded-full text-[13px] font-medium text-[#FFE9B0] bg-[#E2BF80]/15 ring-1 ring-inset ring-[#E2BF80]/30 hover:bg-[#E2BF80]/25"
                  >
                    #{tag} <span className="opacity-70">{tagIndex.get(tag.toLowerCase())?.length ?? 0}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 범례 */}
        {hasNodes && (
          <div
            className="absolute left-3 right-3 bottom-2.5 flex items-center gap-3 pl-1 text-[10px] text-[#CFE3D9]/60 pointer-events-none overflow-hidden whitespace-nowrap"
            aria-hidden
          >
            {(
              [
                ["책", STAR_COLORS.book],
                ["책 메모", STAR_COLORS.bookNote],
                ["외부", STAR_COLORS.externalNote],
                ...(hasJournal ? ([["일기", STAR_COLORS.journalNote]] as const) : []),
              ] as const
            ).map(([label, color]) => (
              <span key={label} className="flex items-center gap-1">
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{ background: color, boxShadow: `0 0 6px 1px ${color}` }}
                />
                {label}
              </span>
            ))}
            <span className="flex items-center gap-1">
              <span className="inline-block w-3.5 h-px bg-[#8BD5B9]/70" />
              연결
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3.5 border-t border-dotted border-[#E2BF80]/80" />
              태그
            </span>
          </div>
        )}
      </div>

      {/* 태그 별자리의 메모를 한 줄로 이어 읽기 */}
      {tagFocus && tagFocusIds && (
        <button
          onClick={() => onReadTag(tagFocus)}
          className="min-h-11 px-4 rounded-xl text-sm font-medium bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white transition-colors"
        >
          🧵 #{tagFocus} 메모 {tagFocusIds.size}개 연결해서 읽기
        </button>
      )}

      {/* 선택한 별 정보 */}
      {selectedNote ? (
        <div className="bg-white dark:bg-[#242B24] rounded-2xl px-3.5 py-3 shadow-sm">
          <p className="text-[11px] text-gray-400 dark:text-gray-500 truncate mb-1">
            {noteIcon(selectedNote)} {noteOriginLabel(selectedNote, bookTitleById)}
          </p>
          <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words line-clamp-5">
            <NoteText content={selectedNote.content} refIndex={refIndex} onOpen={onOpen} />
          </p>
          {selectedTags.length > 0 && (
            <TagChips
              tags={selectedTags}
              activeTag={tagFocus ?? undefined}
              onTagClick={toggleTagFocus}
              className="mt-2"
            />
          )}
          <div className="flex items-center justify-between mt-2 gap-2">
            <span className="text-[11px] text-gray-400 dark:text-gray-500">
              {formatNoteDate(selectedNote.created_at)} · 연결 {linkMap.get(selectedNote.id)?.size ?? 0}개
              {selectedTagCount > 0 && ` · 같은 태그 ${selectedTagCount}개`}
            </span>
            <div className="flex gap-1 flex-shrink-0">
              <button
                onClick={() => onLink(selectedNote.id)}
                className="text-xs min-h-8 px-2.5 rounded-lg text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10 transition-colors"
              >
                🔗 연결
              </button>
              <button
                onClick={() => onOpen(selectedNote.id)}
                className="text-xs min-h-8 px-3 rounded-lg bg-[#3D5A3E] text-white dark:bg-[#6BA368] dark:text-[#1A1F1A]"
              >
                열기
              </button>
            </div>
          </div>
        </div>
      ) : selectedBookId && selectedBookCount > 0 ? (
        <div className="bg-white dark:bg-[#242B24] rounded-2xl px-3.5 py-3 shadow-sm">
          <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
            📚 {bookTitleById.get(selectedBookId) || "책"}
          </p>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
            메모 {selectedBookCount}개 · 둘레의 민트 별을 누르면 메모 내용이 보여요
          </p>
          <button
            onClick={() => onReadBook(selectedBookId)}
            className="mt-2.5 w-full min-h-10 px-4 rounded-xl text-[13px] font-medium bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white transition-colors"
          >
            🧵 이 책 메모 연결해서 읽기
          </button>
        </div>
      ) : (
        hasNodes && (
          <div className="flex flex-col gap-1 text-center">
            <p className="text-[13px] text-gray-600 dark:text-gray-300 break-keep">
              🧵 <b>두 번 누르면</b> 연결해서 읽어요
              <br />
              메모 별·점선은 같은 태그끼리, 책 별은 그 책 메모
            </p>
            <p className="text-[11px] text-gray-400 dark:text-gray-500">
              별을 누르면 메모가 보여요 · 별을 끌어 당겨 보세요 · 두 손가락으로 확대
            </p>
          </div>
        )
      )}
    </div>
  );
}
