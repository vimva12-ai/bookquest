// 이 파일이 하는 일: 연결 지도 — 메모와 연결을 숲속 밤하늘의 별자리처럼 보여준다
// - 책은 금백색 기준별, 책 메모는 민트 별, 외부 메모는 살구색 별. 연결이 많을수록 별이 크다
// - 직접 연결은 가느다란 빛의 실선, 같은 태그는 금빛 점선, 같은 책 묶음은 희미한 파선
// - 한 손가락 끌기 = 이동(별 위에서 끌면 별을 당김), 두 손가락 = 확대/축소, 휠 = 확대/축소, 별 탭 = 선택
// - 별이나 금빛 점선을 두 번 탭 = 같은 태그로 이어진 묶음을 "연결해서 읽기"로 연다 (태그가 여러 개면 지도 위에서 고른다). 책 별이면 그 책 메모
// - 선택한 메모의 #태그를 누르거나 위의 "태그 별자리"에서 태그를 고르면 그 태그의 별자리만 밝게 보인다
//   → 지도 아래 "연결해서 읽기"로 그 메모들을 한 줄로 읽는다
// 배치·물리는 src/lib/note-graph-layout.ts, 그리기·움직임은 src/lib/note-graph-scene.ts (Canvas 2D)
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildNoteGraph, linkedNoteIds, SETTLE_TICKS } from "@/lib/note-graph-layout";
import { ConstellationScene, STAR_COLORS } from "@/lib/note-graph-scene";
import { plainNoteText } from "@/lib/wikilinks";
import { buildTagIndex, noteTags, tagEdges, topTags } from "@/lib/tags";
import { NoteRow } from "@/components/notes/NoteRow";
import { Icon } from "@/components/ui/Icon";
import { Empty, MoreLink, Sheet, Tabs } from "@/components/ui/kit";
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
  onReadTag: (tag: string) => void; // 이 태그 메모를 연결해서 읽기 (TagThreadModal)
  onReadBook: (bookId: string) => void; // 이 책 메모를 연결해서 읽기
  onReadPick: () => void; // 태그를 직접 골라 연결해서 읽기
}

type Mode = "all" | "linked" | "tag";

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
  { icon: "plus", title: "확대", factor: 1.4 },
  { icon: "minus", title: "축소", factor: 1 / 1.4 },
  { icon: "reset", title: "전체 보기", factor: 0 }, // 0 = 화면에 맞추기
] as const;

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

export function NoteGraphView({ notes, links, linkMap, noteById, bookTitleById, refIndex, onLink, onOpen, onReadTag, onReadBook, onReadPick }: Props) {
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tagFocus, setTagFocus] = useState<string | null>(null);
  const [tagPick, setTagPick] = useState<string[] | null>(null); // 두 번 탭한 묶음의 태그가 여러 개일 때 고르기 (빈 배열이면 "없어요" 안내)
  const [choosingTag, setChoosingTag] = useState(false); // "태그 별자리"에서 볼 태그를 고르는 창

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

  function showOnlyLinked(on: boolean) {
    setTagFocus(null);
    setTagPick(null);
    if (on === onlyLinked) return;
    setOnlyLinked(on);
    setSelectedId(null);
  }

  // 전체 / 연결된 메모 / 태그 별자리. 별자리는 어느 태그를 볼지 먼저 고른다 (켜져 있을 때 다시 누르면 다른 태그로)
  function changeMode(next: Mode) {
    if (next === "tag") setChoosingTag(true);
    else showOnlyLinked(next === "linked");
  }

  function chooseTag(tag: string) {
    setChoosingTag(false);
    if (tagFocus?.toLowerCase() === tag.toLowerCase()) return;
    setSelectedId(null);
    toggleTagFocus(tag);
  }

  // 선택한 메모와 금색 점선(같은 태그)으로 이어진 메모 수
  const selectedTagCount = selectedNote
    ? tagPairs.filter((p) => p.a === selectedNote.id || p.b === selectedNote.id).length
    : 0;
  // 고르는 동안 메모·태그가 바뀌면 더는 묶음이 아닌 태그를 뺀다
  const pickTags = tagPick?.filter((t) => (tagIndex.get(t.toLowerCase())?.length ?? 0) >= 2);

  const mode: Mode = tagFocusIds ? "tag" : onlyLinked ? "linked" : "all";
  // 별자리가 되는 태그 = 두 개 이상 메모에 붙은 태그
  const groupTags = choosingTag ? topTags(shownNotes, Infinity).filter((t) => t.count >= 2) : [];
  const skyButton = "flex size-11 items-center justify-center text-[#CFE3D9]/80 active:bg-white/15";

  return (
    <div>
      <Tabs
        label="지도에 보일 별"
        options={[
          { id: "all", label: "전체" },
          { id: "linked", label: <>연결된 메모 {linkedCount}</> },
          { id: "tag", label: "태그 별자리" },
        ]}
        value={mode}
        onChange={changeMode}
      />

      {/* 밤하늘 (지도 안은 밝은 화면에서도 밤이다 — 별 색에 맞춘 고정 색) */}
      <div className="relative mt-3 h-[clamp(360px,54svh,520px)] overflow-hidden rounded bg-[radial-gradient(ellipse_at_50%_40%,#19372F_0%,#0D201F_100%)] dark:bg-[radial-gradient(ellipse_at_50%_40%,#112A25_0%,#081614_100%)]">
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
          aria-label={`메모 ${shownNotes.length}개와 연결 ${links.length + tagPairs.length}개를 별자리처럼 보여주는 연결 지도. 메모 목록은 노트 화면에서 볼 수 있어요.`}
        />

        {!hasNodes && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <p className="whitespace-pre-line leading-[1.75] text-[#CFE3D9]/85">
              {onlyLinked
                ? "아직 첫 별자리를 기다리고 있어요.\n메모를 연결하거나 같은 태그를 붙여 보세요."
                : "아직 메모가 없어요.\n메모를 남기면 여기에 별이 떠요."}
            </p>
            {onlyLinked && (
              <button type="button" onClick={() => showOnlyLinked(false)} className="min-h-11 rounded-sm bg-white/10 px-4 text-[14px] font-semibold text-[#FFEDBE]">
                모든 메모 보기
              </button>
            )}
          </div>
        )}

        {/* 태그 별자리 표시 */}
        {tagFocus && tagFocusIds && (
          <button
            type="button"
            onClick={() => setTagFocus(null)}
            className="absolute top-2 left-2 flex min-h-11 max-w-[190px] items-center gap-1.5 rounded-sm bg-[#E2BF80]/20 px-3 text-[14px] font-semibold text-[#FFE9B0]"
            aria-label={`#${tagFocus} 별자리 보기 끄기`}
          >
            <span className="min-w-0 truncate">#{tagFocus}</span>
            <span className="flex-none font-normal">{tagFocusIds.size}개</span>
            <Icon name="close" size={15} />
          </button>
        )}

        {hasNodes && (
          <div className="absolute top-2 right-2 flex flex-col rounded-sm bg-white/[0.07]">
            {ZOOM_BUTTONS.map((btn) => (
              <button
                key={btn.title}
                type="button"
                onClick={() => (btn.factor ? zoomBy(btn.factor) : fitAll())}
                aria-label={btn.title}
                title={btn.title}
                className={skyButton}
              >
                <Icon name={btn.icon} size={19} />
              </button>
            ))}
          </div>
        )}

        {/* 두 번 탭한 묶음에 태그가 여러 개 → 어느 태그로 읽을지 고르기 */}
        {hasNodes && pickTags && (
          <div
            role="group"
            aria-label="연결해서 읽을 태그 고르기"
            className="absolute right-3 bottom-10 left-3 z-10 rounded-sm bg-[#0B1D1A]/95 p-3 text-[#FFE9B0]"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 text-[14px] font-semibold">
                {pickTags.length > 0 ? "어떤 태그로 연결해서 읽을까요?" : "같은 태그가 붙은 다른 메모가 아직 없어요"}
              </p>
              <button type="button" onClick={() => setTagPick(null)} aria-label="태그 고르기 닫기" className="bq-icon -my-2 -mr-2">
                <Icon name="close" size={18} />
              </button>
            </div>
            {pickTags.length > 0 && (
              <div className="mt-1 flex max-h-36 flex-wrap gap-x-4 overflow-y-auto overscroll-contain">
                {pickTags.map((tag) => (
                  <button
                    key={tag.toLowerCase()}
                    type="button"
                    onClick={() => {
                      setTagPick(null);
                      onReadTag(tag);
                    }}
                    className="inline-flex min-h-11 min-w-11 items-center gap-1 text-[15px] font-semibold"
                  >
                    #{tag} <span className="text-[13px] font-normal opacity-80">{tagIndex.get(tag.toLowerCase())?.length ?? 0}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 범례 */}
        {hasNodes && (
          <div
            className="pointer-events-none absolute right-1 bottom-2 left-1 flex items-center gap-2.5 overflow-hidden px-2 text-[13px] whitespace-nowrap text-[#CFE3D9]/75"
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
              <span className="inline-block w-3 h-px bg-[#8BD5B9]/70" />
              연결
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 border-t border-dotted border-[#E2BF80]/80" />
              태그
            </span>
          </div>
        )}
      </div>

      <div className="flex min-h-[52px] items-center justify-between gap-2 text-[13px] text-muted">
        <span>
          메모 {shownNotes.length}개 · 연결 {links.length + tagPairs.length}개
        </span>
        {tagIndex.size > 0 && <MoreLink onClick={onReadPick}>연결해서 읽기</MoreLink>}
      </div>

      {/* 태그 별자리의 메모를 한 줄로 이어 읽기 */}
      {tagFocus && tagFocusIds && (
        <button type="button" onClick={() => onReadTag(tagFocus)} className="bq-btn mb-4 w-full">
          <span className="min-w-0 truncate">
            #{tagFocus} 메모 {tagFocusIds.size}개 연결해서 읽기
          </span>
        </button>
      )}

      {/* 선택한 별 정보 */}
      {selectedNote ? (
        <section className="border-t-2 border-ink">
          <NoteRow
            note={selectedNote}
            bookTitleById={bookTitleById}
            refIndex={refIndex}
            onOpen={onOpen}
            linkCount={linkMap.get(selectedNote.id)?.size}
            activeTag={tagFocus ?? undefined}
            onTagClick={toggleTagFocus}
            noBookTag
          />
          {selectedTagCount > 0 && <p className="mt-1 text-[13px] text-muted">같은 태그로 이어진 메모 {selectedTagCount}개 · 태그를 누르면 별자리로 보여요</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onLink(selectedNote.id)} className="bq-outline">
              연결 관리
            </button>
            <button type="button" onClick={() => onOpen(selectedNote.id)} className="bq-outline">
              메모 열기
            </button>
          </div>
        </section>
      ) : selectedBookId && selectedBookCount > 0 ? (
        <section className="border-t-2 border-ink pt-4">
          <p className="line-clamp-2 break-words text-[17px] font-semibold">{bookTitleById.get(selectedBookId) || "책"}</p>
          <p className="mt-1 text-[13px] text-muted">메모 {selectedBookCount}개 · 둘레의 민트 별을 누르면 메모 내용이 보여요</p>
          <button type="button" onClick={() => onReadBook(selectedBookId)} className="bq-btn mt-4 w-full">
            이 책 메모 연결해서 읽기
          </button>
        </section>
      ) : (
        hasNodes && (
          <div className="border-t-2 border-ink pt-4 text-[14px] leading-[1.75] break-keep text-muted">
            <p>별을 누르면 메모가 보여요. 별을 옮기거나 두 손가락으로 확대해 보세요.</p>
            <p className="mt-1">
              <b className="text-ink">두 번 누르면</b> 연결해서 읽어요. 메모 별과 점선은 같은 태그끼리, 책 별은 그 책의 메모예요.
            </p>
          </div>
        )
      )}

      {choosingTag && (
        <Sheet title="어떤 태그의 별자리를 볼까요?" onClose={() => setChoosingTag(false)}>
          {groupTags.length === 0 ? (
            <Empty>두 개 이상의 메모에 같은 태그가 붙으면 별자리가 생겨요</Empty>
          ) : (
            groupTags.map(({ tag, count }) => {
              const on = tagFocusIds !== null && tagFocus?.toLowerCase() === tag.toLowerCase();
              return (
                <button key={tag.toLowerCase()} type="button" aria-pressed={on} onClick={() => chooseTag(tag)} className="bq-item">
                  <span className={`min-w-0 flex-1 truncate font-semibold ${on ? "text-accent" : ""}`}>#{tag}</span>
                  <span className="flex-none text-[13px] text-muted">메모 {count}개</span>
                  {on && <Icon name="check" size={18} className="text-accent" />}
                </button>
              );
            })
          )}
        </Sheet>
      )}
    </div>
  );
}
