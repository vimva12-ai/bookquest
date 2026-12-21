// 이 파일이 하는 일: 노트 연결 지도(NoteGraphView)의 점·선과 물리 시뮬레이션을 만든다 (DOM 없음)
// - 점: 책(허브) · 책 메모 · 외부 메모
// - 선: 메모 → 자기 책 ("같은 책" 묶음) / 메모 ↔ 메모 (note_links의 직접 연결)
//        / 메모 ↔ 메모 (같은 태그 — src/lib/tags.ts의 tagEdges, DB에 저장하지 않음)
// d3-force 시뮬레이션은 멈춘(stop) 채로 돌려준다. 미리 preTicks만큼 돌려 대부분 자리를 잡아 두고,
// 화면(NoteGraphView)이 requestAnimationFrame마다 tick()을 불러 남은 "자리 잡기"와 끌기 반응을 보여 준다.
// 처음 위치는 d3-force가 노드 순서로 정하므로(phyllotaxis, x·y가 NaN일 때) 같은 데이터면 항상 같은 모양이 나온다.
// 지도를 보는 중에 데이터가 바뀌면(자동 태그 도착 등) 이전 위치(prev)를 이어받아 모양이 크게 흔들리지 않게 한다.

import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type { NoteLink, ReadingNote } from "@/types/database";

export type GraphNodeKind = "book" | "bookNote" | "externalNote" | "journalNote";

export interface GraphNode extends SimulationNodeDatum {
  id: string; // 메모 id 또는 "book:<book_id>"
  kind: GraphNodeKind;
  noteId?: string; // 메모 점일 때
  bookId?: string; // 책 점일 때
  noteCount: number; // 책 점: 그 책의 메모 수 / 메모 점: 0
  degree: number; // 직접 연결 + 같은 태그 연결 수 (책 묶음선 제외) — 별 크기에 쓴다
  order: number; // 나타나는 순서 (책 먼저)
  x: number;
  y: number;
}

export type GraphEdgeKind = "member" | "link" | "tag";

export interface GraphEdge {
  kind: GraphEdgeKind;
  a: GraphNode;
  b: GraphNode;
}

interface SimEdge extends SimulationLinkDatum<GraphNode> {
  kind: GraphEdgeKind;
}

export interface NoteGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  simulation: Simulation<GraphNode, SimEdge> | null; // 점이 없으면 null
}

// 겹치지 않게 띄우는 거리(배치 단위). 화면에 그리는 별 크기와는 따로다(note-graph-render.ts의 starRadius)
export function nodeRadius(n: Pick<GraphNode, "kind" | "noteCount">): number {
  if (n.kind === "book") return 7 + Math.min(Math.sqrt(n.noteCount) * 2.5, 10);
  return 5;
}

export function bookNodeId(bookId: string): string {
  return `book:${bookId}`;
}

export const SETTLE_TICKS = 300; // 처음부터 끝까지 자리를 잡는 데 드는 횟수

/**
 * @param onlyLinked true면 직접 연결이나 같은 태그로 이어진 메모(와 그 책)만 그린다
 * @param tagPairs 같은 태그로 이어진 메모 쌍
 * @param prev 이전 지도의 점 위치 (있으면 이어받고, 새 점은 자기 책·이웃 근처에서 시작)
 * @param preTicks 돌려주기 전에 미리 돌릴 횟수
 */
export function buildNoteGraph(
  notes: ReadingNote[],
  links: NoteLink[],
  onlyLinked: boolean,
  tagPairs: { a: string; b: string }[] = [],
  prev?: Map<string, { x: number; y: number }>,
  preTicks = SETTLE_TICKS
): NoteGraph {
  const linkedIds = linkedNoteIds(links, tagPairs);
  const shown = onlyLinked ? notes.filter((n) => linkedIds.has(n.id)) : notes;

  const nodes: GraphNode[] = [];
  const byId = new Map<string, GraphNode>();
  const simEdges: SimEdge[] = [];
  const base = { degree: 0, order: 0, x: NaN, y: NaN };

  // 책 점 먼저 (책별 메모 수 집계)
  for (const n of shown) {
    if (n.source !== "book" || !n.book_id) continue;
    const id = bookNodeId(n.book_id);
    const hub = byId.get(id);
    if (hub) {
      hub.noteCount++;
    } else {
      const node: GraphNode = { ...base, id, kind: "book", bookId: n.book_id, noteCount: 1 };
      nodes.push(node);
      byId.set(id, node);
    }
  }

  for (const n of shown) {
    const isExternal = n.source === "external" || n.source === "journal" || !n.book_id;
    const kind: GraphNodeKind = n.source === "journal" ? "journalNote" : isExternal ? "externalNote" : "bookNote";
    const node: GraphNode = { ...base, id: n.id, kind, noteId: n.id, noteCount: 0 };
    nodes.push(node);
    byId.set(n.id, node);
    if (!isExternal) simEdges.push({ kind: "member", source: n.id, target: bookNodeId(n.book_id!) });
  }

  // 양쪽 메모가 모두 화면에 있을 때만 (forceLink는 없는 id를 만나면 예외를 던진다)
  const pairs: [GraphEdgeKind, string, string][] = [
    ...links.map((l): [GraphEdgeKind, string, string] => ["link", l.note_a, l.note_b]),
    ...tagPairs.map((t): [GraphEdgeKind, string, string] => ["tag", t.a, t.b]),
  ];
  for (const [kind, a, b] of pairs) {
    const na = byId.get(a);
    const nb = byId.get(b);
    if (!na || !nb) continue;
    simEdges.push({ kind, source: a, target: b });
    na.degree++;
    nb.degree++;
  }
  nodes.forEach((n, i) => (n.order = i));

  if (prev && prev.size > 0) placeFromPrevious(nodes, simEdges, prev);

  if (nodes.length === 0) return { nodes, edges: [], simulation: null };

  const simulation = forceSimulation<GraphNode>(nodes)
    .force(
      "link",
      forceLink<GraphNode, SimEdge>(simEdges)
        .id((d) => d.id)
        .distance((e) => (e.kind === "member" ? 30 : e.kind === "link" ? 70 : 90))
        .strength((e) => (e.kind === "member" ? 0.9 : e.kind === "link" ? 0.25 : 0.08))
    )
    .force("charge", forceManyBody<GraphNode>().strength((d) => (d.kind === "book" ? -170 : -40)))
    .force("collide", forceCollide<GraphNode>((d) => nodeRadius(d) + 4))
    .force("x", forceX<GraphNode>(0).strength(0.06))
    .force("y", forceY<GraphNode>(0).strength(0.06))
    .stop();
  simulation.tick(preTicks);

  // forceLink가 초기화되면서 source/target을 점 객체로 바꿔 둔다
  const edges: GraphEdge[] = simEdges.map((e) => ({ kind: e.kind, a: e.source as GraphNode, b: e.target as GraphNode }));
  return { nodes, edges, simulation };
}

// 이전 위치를 이어받는다. 새 점은 이미 자리가 있는 이웃(자기 책 우선) 옆에서 시작 — 이웃도 없으면 NaN(d3가 배치)
function placeFromPrevious(nodes: GraphNode[], simEdges: SimEdge[], prev: Map<string, { x: number; y: number }>) {
  for (const n of nodes) {
    const p = prev.get(n.id);
    if (p) {
      n.x = p.x;
      n.y = p.y;
    }
  }
  const neighbors = new Map<string, string[]>();
  for (const e of simEdges) {
    const a = e.source as string;
    const b = e.target as string;
    // 책 묶음선을 앞에 넣어 자기 책 옆을 먼저 고른다
    const push = (from: string, to: string) => {
      const list = neighbors.get(from) ?? [];
      if (e.kind === "member") list.unshift(to);
      else list.push(to);
      neighbors.set(from, list);
    };
    push(a, b);
    push(b, a);
  }
  nodes.forEach((n, i) => {
    if (!Number.isNaN(n.x)) return;
    const anchor = (neighbors.get(n.id) ?? []).map((id) => prev.get(id)).find(Boolean);
    if (!anchor) return;
    const angle = i * 2.39996; // 황금각 — 같은 이웃 옆의 새 점들이 겹치지 않게
    n.x = anchor.x + Math.cos(angle) * 14;
    n.y = anchor.y + Math.sin(angle) * 14;
  });
}

/** 직접 연결이나 같은 태그로 이어진 메모 id ("연결된 메모만" 필터와 그 개수) */
export function linkedNoteIds(links: NoteLink[], tagPairs: { a: string; b: string }[]): Set<string> {
  const ids = new Set<string>();
  for (const l of links) {
    ids.add(l.note_a);
    ids.add(l.note_b);
  }
  for (const t of tagPairs) {
    ids.add(t.a);
    ids.add(t.b);
  }
  return ids;
}

/** 점들의 경계 (배치 단위). 점이 없으면 null */
export function graphBounds(nodes: Pick<GraphNode, "x" | "y">[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (nodes.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y);
  }
  return { minX, minY, maxX, maxY };
}
