// 이 파일이 하는 일: 노트 연결 지도(NoteGraphView)의 점·선 배치를 계산한다 (DOM 없음, 순수 함수)
// - 점: 책(허브) · 책 메모 · 외부 메모
// - 선: 메모 → 자기 책 (점선, "같은 책" 묶음) / 메모 ↔ 메모 (실선, note_links의 직접 연결)
//        / 메모 ↔ 메모 (금색 점선, 같은 태그 — src/lib/tags.ts의 tagEdges, DB에 저장하지 않음)
// d3-force를 화면에 그리기 전에 고정 횟수만큼 돌려 정적 배치를 만든다.
// 초기 위치는 d3-force가 노드 순서로 정하므로(phyllotaxis) 같은 데이터면 항상 같은 모양이 나온다.

import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type { NoteLink, ReadingNote } from "@/types/database";

export type GraphNodeKind = "book" | "bookNote" | "externalNote";

export interface GraphNode extends SimulationNodeDatum {
  id: string; // 메모 id 또는 "book:<book_id>"
  kind: GraphNodeKind;
  noteId?: string; // 메모 점일 때
  bookId?: string; // 책 점일 때
  noteCount: number; // 책 점: 그 책의 메모 수 / 메모 점: 0
  x: number;
  y: number;
}

export type GraphEdgeKind = "member" | "link" | "tag";

export interface GraphEdge {
  kind: GraphEdgeKind;
  a: GraphNode;
  b: GraphNode;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  bounds: { x: number; y: number; w: number; h: number };
}

interface SimEdge extends SimulationLinkDatum<GraphNode> {
  kind: GraphEdgeKind;
}

const TICKS = 300;
// 화면 맞춤 경계에 책 이름 폭을 넣을 때 쓰는 대략값 (휴대폰 폭에서 10px 한글 1자 ≈ 배치 12~14단위)
const LABEL_UNITS_PER_CHAR = 12;
const LABEL_UNITS_HEIGHT = 18;

export function nodeRadius(n: Pick<GraphNode, "kind" | "noteCount">): number {
  if (n.kind === "book") return 7 + Math.min(Math.sqrt(n.noteCount) * 2.5, 10);
  return 5;
}

export function bookNodeId(bookId: string): string {
  return `book:${bookId}`;
}

/**
 * @param onlyLinked true면 직접 연결이나 같은 태그로 이어진 메모(와 그 책)만 그린다
 * @param bookLabelChars 책 점 아래에 붙는 이름의 글자 수 (화면 가장자리에서 잘리지 않게 경계에 반영)
 * @param tagPairs 같은 태그로 이어진 메모 쌍 (선택)
 */
export function buildNoteGraphLayout(
  notes: ReadingNote[],
  links: NoteLink[],
  onlyLinked: boolean,
  bookLabelChars: (bookId: string) => number = () => 0,
  tagPairs: { a: string; b: string }[] = []
): GraphLayout {
  const linkedIds = new Set<string>();
  for (const l of [...links.map((x) => ({ a: x.note_a, b: x.note_b })), ...tagPairs]) {
    linkedIds.add(l.a);
    linkedIds.add(l.b);
  }
  const shown = onlyLinked ? notes.filter((n) => linkedIds.has(n.id)) : notes;

  const nodes: GraphNode[] = [];
  const byId = new Map<string, GraphNode>();
  const simEdges: SimEdge[] = [];

  // 책 점 먼저 (책별 메모 수 집계)
  for (const n of shown) {
    if (n.source === "external" || !n.book_id) continue;
    const id = bookNodeId(n.book_id);
    const hub = byId.get(id);
    if (hub) {
      hub.noteCount++;
    } else {
      const node: GraphNode = { id, kind: "book", bookId: n.book_id, noteCount: 1, x: 0, y: 0 };
      nodes.push(node);
      byId.set(id, node);
    }
  }

  for (const n of shown) {
    const isExternal = n.source === "external" || !n.book_id;
    const node: GraphNode = {
      id: n.id,
      kind: isExternal ? "externalNote" : "bookNote",
      noteId: n.id,
      noteCount: 0,
      x: 0,
      y: 0,
    };
    nodes.push(node);
    byId.set(n.id, node);
    if (!isExternal) simEdges.push({ kind: "member", source: n.id, target: bookNodeId(n.book_id!) });
  }

  for (const l of links) {
    // 양쪽 메모가 모두 화면에 있을 때만 (forceLink는 없는 id를 만나면 예외를 던진다)
    if (byId.has(l.note_a) && byId.has(l.note_b)) {
      simEdges.push({ kind: "link", source: l.note_a, target: l.note_b });
    }
  }
  for (const t of tagPairs) {
    if (byId.has(t.a) && byId.has(t.b)) simEdges.push({ kind: "tag", source: t.a, target: t.b });
  }

  if (nodes.length > 0) {
    forceSimulation<GraphNode>(nodes)
      .force(
        "link",
        forceLink<GraphNode, SimEdge>(simEdges)
          .id((d) => d.id)
          .distance((e) => (e.kind === "member" ? 30 : e.kind === "link" ? 70 : 90))
          .strength((e) => (e.kind === "member" ? 0.9 : e.kind === "link" ? 0.25 : 0.08))
      )
      .force("charge", forceManyBody<GraphNode>().strength((d) => (d.kind === "book" ? -160 : -35)))
      .force("collide", forceCollide<GraphNode>((d) => nodeRadius(d) + 3))
      .force("x", forceX<GraphNode>(0).strength(0.06))
      .force("y", forceY<GraphNode>(0).strength(0.06))
      .stop()
      .tick(TICKS);
  }

  const edges: GraphEdge[] = simEdges.map((e) => ({
    kind: e.kind,
    a: e.source as GraphNode,
    b: e.target as GraphNode,
  }));

  // 화면 맞춤용 경계 (책 이름이 점 아래에 붙으므로 아래쪽 여백을 더 준다)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const r = nodeRadius(n);
    const halfLabel = n.kind === "book" && n.bookId ? (bookLabelChars(n.bookId) * LABEL_UNITS_PER_CHAR) / 2 : 0;
    minX = Math.min(minX, n.x - Math.max(r, halfLabel));
    maxX = Math.max(maxX, n.x + Math.max(r, halfLabel));
    minY = Math.min(minY, n.y - r);
    maxY = Math.max(maxY, n.y + r + (n.kind === "book" ? LABEL_UNITS_HEIGHT : 0));
  }
  const pad = 16;
  const bounds =
    nodes.length === 0
      ? { x: -100, y: -100, w: 200, h: 200 }
      : { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };

  return { nodes, edges, bounds };
}
