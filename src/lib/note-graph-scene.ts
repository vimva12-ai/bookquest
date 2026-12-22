// 이 파일이 하는 일: 연결 지도를 "숲속 밤하늘의 별자리"처럼 Canvas 2D에 그리고 움직인다 (React 없음)
// - 점은 빛나는 별(빛 번짐 + 색 중심 + 흰 하이라이트), 선은 가느다란 빛의 선
// - 처음 열면 가운데부터 별이 하나씩 켜지고 선이 그어진다 (움직임 줄이기 설정이면 바로 다 보임)
// - 별을 끌면 이웃 별이 탄력 있게 따라온다 (d3-force를 필요할 때만 돌림), 평소에는 멈춰 있다
// - 선택한 별과 이웃만 밝게, 나머지는 흐리게. 선택하면 이어진 선을 따라 빛이 한 번 지나간다
// 좌표: 배치 단위(world) → 화면 CSS px = world * cam.k + (cam.x, cam.y). 글자·선 두께는 화면 px로 고정한다.
// 빛 번짐은 색별로 한 번만 만든 작은 캔버스를 drawImage로 재사용한다 (매 프레임 shadowBlur·SVG 필터 없음 — 휴대폰 성능)

import type { GraphEdge, GraphNode, NoteGraph } from "@/lib/note-graph-layout";

export interface Camera {
  x: number;
  y: number;
  k: number;
}

// 밤하늘 위 별 색 (라이트·다크 모드 모두 지도 안은 밤하늘이라 한 벌이면 된다)
export const STAR_COLORS = {
  book: "#FFEDBE", // 책 — 따뜻한 금백색 기준별
  bookNote: "#96E2BC", // 책 메모 — 민트
  externalNote: "#FFBC87", // 외부 메모 — 살구
  journalNote: "#BFC8FF", // 일기 — 달빛
} as const;
const EDGE_STYLE = {
  link: { color: "#8BD5B9", alpha: 0.5, width: 0.9, dash: [] as number[] },
  tag: { color: "#E2BF80", alpha: 0.42, width: 0.8, dash: [1, 3] },
  member: { color: "#8AA69E", alpha: 0.24, width: 0.6, dash: [3, 4] },
} as const;
const LABEL_FILL = { book: "#F3E6C4", note: "#CFE3D9" };
const LABEL_HALO = "rgba(6, 18, 15, 0.85)";
const RING_COLOR = "#FFF1CA";

const DIM_NODE = 0.16; // 초점 밖 별 밝기
const DIM_EDGE = 0.05;
const FOCUS_EDGE = 0.9; // 선택한 별에 닿은 선
const SIDE_EDGE = 0.28; // 초점 안이지만 선택한 별에 닿지 않은 선
const EASE_MS = 70; // 밝기 전환 속도 (작을수록 빠름, 약 180ms 안에 끝남)
const APPEAR_MS = 450;
const GROW_MS = 420;
const PULSE_MS = 700;
const LABEL_TOP_BOOKS = 10; // 기본 배율에서 이름을 보여줄 책 수 (겹치면 메모 적은 책부터 숨김)
const BOOK_LABELS_ALL_Z = 1.5; // 이 배율(화면 맞춤 대비)부터 책 이름을 모두 시도
const NOTE_LABELS_Z = 2.2; // 이 배율부터 메모 앞부분을 보여줌
const FIT_MAX_K = 2.2; // 점이 몇 개 없을 때 너무 크게 확대되지 않게
const SIM_STOP_ALPHA = 0.012;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

// 색 하나의 빛 번짐 스프라이트 (가운데 진하고 바깥으로 사라지는 원)
function makeGlow(color: string): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, hexAlpha(color, 0.75));
  grad.addColorStop(0.22, hexAlpha(color, 0.32));
  grad.addColorStop(0.55, hexAlpha(color, 0.08));
  grad.addColorStop(1, hexAlpha(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function hexAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export class ConstellationScene {
  graph: NoteGraph = { nodes: [], edges: [], simulation: null };
  cam: Camera = { x: 0, y: 0, k: 1 };
  fitK = 1;
  width = 0;
  height = 0;
  userMoved = false; // 사용자가 이동/확대했는지 (안 했으면 크기가 바뀔 때 다시 화면에 맞춘다)
  labels = new Map<string, string>(); // 점 id → 이름표 글자
  private reserved: { x1: number; y1: number; x2: number; y2: number }[] = []; // 버튼이 떠 있는 자리 (이름표를 피한다)
  private tagChipShown = false;
  fontFamily = "sans-serif";

  private reducedMotion: boolean;
  private glows: Record<string, HTMLCanvasElement> = {};
  private adjacency = new Map<string, Set<string>>();
  private nodeIndex = new Map<string, number>();
  private nodeVis = new Float32Array(0);
  private edgeVis = new Float32Array(0);
  private appearAt = new Float32Array(0); // 별이 켜지기 시작하는 시각(ms)
  private growAt = new Float32Array(0); // 선이 그어지기 시작하는 시각(ms)
  private growFromA = new Uint8Array(0); // 1이면 a에서 b로 그어짐
  private clock = 0; // 장면 시각(ms)
  private lastNow: number | null = null;
  private selectedId: string | null = null;
  private hoverId: string | null = null;
  private tagFocus: Set<string> | null = null;
  private camTween: { from: Camera; to: Camera; t0: number; dur: number } | null = null;
  private pulse: { t0: number; from: GraphNode; edges: GraphEdge[] } | null = null;
  private dragNode: GraphNode | null = null;
  private simRunning = false;
  private refitWhenSettled = false; // 데이터가 바뀌어 자리 잡기가 끝나면 화면 맞춤 기준(fitK)을 다시 잰다
  private topBooks = new Set<string>(); // 기본 배율에서 이름을 보여줄 책 (메모 많은 순)
  private textWidth = new Map<string, number>();

  constructor(reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    if (typeof document !== "undefined") {
      for (const [kind, color] of Object.entries(STAR_COLORS)) this.glows[kind] = makeGlow(color);
      this.glows.pulse = makeGlow("#FFF6DD");
    }
  }

  // ── 데이터 ─────────────────────────────────────────────

  /** fresh: 처음 열기·필터 전환 (별이 켜지는 연출 + 화면 맞춤). 아니면 이어받기 (새 별만 켜지고 물리로 자리 잡기) */
  setGraph(graph: NoteGraph, fresh: boolean) {
    const old = this.graph;
    const oldIndex = this.nodeIndex;
    const oldVis = this.nodeVis;
    const oldEdgeKeys = new Set(old.edges.map(edgeKey));
    const oldAlpha = old.simulation?.alpha() ?? 0;
    const dragId = this.dragNode?.id ?? null;
    const dragFix = this.dragNode ? { fx: this.dragNode.fx, fy: this.dragNode.fy } : null;

    this.graph = graph;
    this.nodeIndex = new Map(graph.nodes.map((n, i) => [n.id, i]));
    this.adjacency = new Map();
    for (const e of graph.edges) {
      if (!this.adjacency.has(e.a.id)) this.adjacency.set(e.a.id, new Set());
      if (!this.adjacency.has(e.b.id)) this.adjacency.set(e.b.id, new Set());
      this.adjacency.get(e.a.id)!.add(e.b.id);
      this.adjacency.get(e.b.id)!.add(e.a.id);
    }
    const n = graph.nodes.length;
    this.nodeVis = new Float32Array(n).fill(1);
    this.edgeVis = new Float32Array(graph.edges.length);
    graph.edges.forEach((e, i) => (this.edgeVis[i] = EDGE_STYLE[e.kind].alpha));
    this.appearAt = new Float32Array(n);
    this.growAt = new Float32Array(graph.edges.length);
    this.growFromA = new Uint8Array(graph.edges.length).fill(1);
    if (this.selectedId && !this.nodeIndex.has(this.selectedId)) this.selectedId = null;
    if (this.hoverId && !this.nodeIndex.has(this.hoverId)) this.hoverId = null;
    this.dragNode = null;
    this.pulse = null;
    this.topBooks = new Set(
      graph.nodes
        .filter((n) => n.kind === "book")
        .sort((a, b) => b.noteCount - a.noteCount || a.order - b.order)
        .slice(0, LABEL_TOP_BOOKS)
        .map((n) => n.id)
    );

    const now = this.clock;
    if (fresh) {
      // 가운데에서 바깥으로 별이 켜진다
      let cx = 0, cy = 0;
      for (const node of graph.nodes) {
        cx += node.x;
        cy += node.y;
      }
      cx /= Math.max(1, n);
      cy /= Math.max(1, n);
      const dist = graph.nodes.map((node) => Math.hypot(node.x - cx, node.y - cy));
      const maxDist = Math.max(1, ...dist);
      graph.nodes.forEach((node, i) => {
        this.appearAt[i] = this.reducedMotion ? -1e9 : now + 60 + (dist[i] / maxDist) * 650 + (node.kind === "book" ? 0 : 40);
      });
      this.userMoved = false;
      this.camTween = null;
      this.simRunning = false;
      this.fit(false);
    } else {
      graph.nodes.forEach((node, i) => {
        const j = oldIndex.get(node.id);
        this.appearAt[i] = j === undefined && !this.reducedMotion ? now : -1e9;
        if (j !== undefined) this.nodeVis[i] = oldVis[j] ?? 1;
      });
      // 점·선 구성이 그대로면(메모 본문만 고침 등) 물리를 다시 돌리지 않는다 — 배터리 절약
      const sameShape =
        old.nodes.length === n &&
        graph.nodes.every((node) => oldIndex.has(node.id)) &&
        graph.edges.length === oldEdgeKeys.size &&
        graph.edges.every((e) => oldEdgeKeys.has(edgeKey(e)));
      const sim = graph.simulation;
      if (sim && sameShape) {
        // 새 시뮬레이션은 alpha 1로 시작하므로 이전 값으로 맞춘다 (자리 잡는 중이었으면 그대로 이어서)
        sim.alpha(this.simRunning ? Math.max(oldAlpha, SIM_STOP_ALPHA * 2) : 0).alphaTarget(0);
      } else if (sim && !this.reducedMotion) {
        // 이어받은 위치에서 물리로 부드럽게 자리 잡기
        sim.alpha(0.3).alphaTarget(0);
        this.simRunning = true;
        this.refitWhenSettled = true;
      } else if (sim) {
        sim.alpha(0.3).alphaTarget(0).tick(200);
        this.refitAfterChange();
      }
      // 끌던 별이 새 지도에도 있으면 계속 끈다 (자동 태그 도착 등으로 지도가 바뀌어도 손가락을 놓치지 않게)
      const dragged = dragId ? graph.nodes.find((node) => node.id === dragId) : undefined;
      if (dragged && dragFix && sim) {
        dragged.fx = dragFix.fx;
        dragged.fy = dragFix.fy;
        this.dragNode = dragged;
        sim.alphaTarget(0.22);
        if (sim.alpha() < 0.08) sim.alpha(0.08);
        this.simRunning = true;
      }
    }
    graph.edges.forEach((e, i) => {
      const ia = this.nodeIndex.get(e.a.id)!;
      const ib = this.nodeIndex.get(e.b.id)!;
      const aFirst = this.appearAt[ia] <= this.appearAt[ib];
      this.growFromA[i] = aFirst ? 1 : 0;
      const existed = !fresh && oldEdgeKeys.has(edgeKey(e));
      this.growAt[i] = existed || this.reducedMotion ? -1e9 : Math.max(this.appearAt[ia], this.appearAt[ib], now) + 200;
    });
  }

  // ── 화면 크기·카메라 ───────────────────────────────────

  /** 지도 위에 떠 있는 버튼 자리 — 오른쪽 위 확대 버튼, 태그 별자리 칩(왼쪽 위) */
  setTagChip(shown: boolean) {
    this.tagChipShown = shown;
    this.updateReserved();
  }

  private updateReserved() {
    this.reserved = [{ x1: this.width - 52, y1: 0, x2: this.width, y2: 136 }];
    if (this.tagChipShown) this.reserved.push({ x1: 0, y1: 0, x2: Math.min(200, this.width - 60), y2: 48 });
  }

  setSize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    const center = this.width > 0 ? this.toWorld(this.width / 2, this.height / 2) : null;
    this.width = width;
    this.height = height;
    this.updateReserved();
    if (!this.userMoved || !center) {
      this.fit(false);
    } else {
      this.camTween = null;
      this.cam = { ...this.cam, x: width / 2 - center.x * this.cam.k, y: height / 2 - center.y * this.cam.k };
      this.fitK = this.computeFit().k;
    }
  }

  private computeFit(): Camera {
    const nodes = this.graph.nodes;
    if (nodes.length === 0 || this.width === 0) return { x: this.width / 2, y: this.height / 2, k: 1 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y);
    }
    // 가장자리 별의 빛과 책 이름이 잘리지 않게 여백 (좌우 34px, 위 28px, 아래 44px — 범례 자리)
    const padX = 34, padTop = 28, padBottom = 44;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const k = Math.min((this.width - padX * 2) / bw, (this.height - padTop - padBottom) / bh, FIT_MAX_K);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return { k, x: this.width / 2 - cx * k, y: padTop + (this.height - padTop - padBottom) / 2 - cy * k };
  }

  fit(animate: boolean) {
    const target = this.computeFit();
    this.fitK = target.k;
    this.userMoved = false;
    if (animate && !this.reducedMotion) this.animateTo(target, 320);
    else {
      this.camTween = null;
      this.cam = target;
    }
  }

  // 데이터가 바뀐 뒤 자리 잡기가 끝나면: 사용자가 안 움직였으면 새 범위로 부드럽게 맞추고, 움직였으면 기준만 갱신
  private refitAfterChange() {
    this.refitWhenSettled = false;
    if (this.width === 0) return;
    if (!this.userMoved) this.fit(!this.reducedMotion);
    else this.fitK = this.computeFit().k;
  }

  private get kMin() {
    return this.fitK * 0.5;
  }
  private get kMax() {
    return Math.max(this.fitK * 6, 3);
  }

  toWorld(sx: number, sy: number) {
    return { x: (sx - this.cam.x) / this.cam.k, y: (sy - this.cam.y) / this.cam.k };
  }

  private animateTo(to: Camera, dur: number) {
    this.camTween = { from: { ...this.cam }, to, t0: this.clock, dur };
  }

  panBy(dx: number, dy: number) {
    this.camTween = null;
    this.userMoved = true;
    this.cam = { ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy };
  }

  zoomAt(sx: number, sy: number, factor: number, animate = false) {
    const base = this.camTween && animate ? this.camTween.to : this.cam;
    const k = Math.min(this.kMax, Math.max(this.kMin, base.k * factor));
    const real = k / base.k;
    const to = { k, x: sx - (sx - base.x) * real, y: sy - (sy - base.y) * real };
    this.userMoved = true;
    if (animate && !this.reducedMotion) this.animateTo(to, 200);
    else {
      this.camTween = null;
      this.cam = to;
    }
  }

  /** 선택한 별과 이웃(주변 별자리)이 한눈에 들어오게 부드럽게 옮긴다. 이미 다 잘 보이면 그대로 */
  focusCamera(id: string) {
    if (!this.nodeIndex.has(id)) return;
    this.focusGroup([id, ...(this.adjacency.get(id) ?? [])]);
  }

  /** 별 묶음(주변 별자리·태그 별자리)이 한눈에 들어오게 */
  focusGroup(ids: Iterable<string>) {
    const group: GraphNode[] = [];
    for (const nid of ids) {
      const j = this.nodeIndex.get(nid);
      if (j !== undefined) group.push(this.graph.nodes[j]);
    }
    if (group.length === 0) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of group) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y);
    }
    // 이름표(오른쪽)·버튼(오른쪽 위)·범례(아래) 자리를 남긴다
    const padL = 40, padR = 110, padT = 52, padB = 56;
    const availW = Math.max(40, this.width - padL - padR);
    const availH = Math.max(40, this.height - padT - padB);
    const kLocal = Math.min(availW / Math.max(1, maxX - minX), availH / Math.max(1, maxY - minY));
    const k = Math.min(this.kMax, Math.max(this.fitK, Math.min(kLocal, this.fitK * 2)));
    const visible = group.every((n) => {
      const sx = n.x * this.cam.k + this.cam.x;
      const sy = n.y * this.cam.k + this.cam.y;
      return sx > padL * 0.5 && sx < this.width - padR * 0.5 && sy > padT * 0.5 && sy < this.height - padB * 0.6;
    });
    if (visible && this.cam.k >= k * 0.8) {
      this.camTween = null; // 앞서 고른 별로 가던 이동을 멈춘다
      return;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const to = { k, x: padL + availW / 2 - cx * k, y: padT + availH / 2 - cy * k };
    this.userMoved = true;
    if (this.reducedMotion) this.cam = to;
    else this.animateTo(to, 320);
  }

  // ── 고르기·끌기 ────────────────────────────────────────

  /** 화면 좌표에서 radius px 안의 가장 가까운 별 */
  hitTest(sx: number, sy: number, radius: number): GraphNode | null {
    let best: GraphNode | null = null;
    let bestD = Infinity;
    const scale = this.sizeScale();
    for (const n of this.graph.nodes) {
      if (this.clock < this.appearAt[n.order] + APPEAR_MS * 0.3) continue; // 아직 켜지지 않은 별
      const d = Math.hypot(n.x * this.cam.k + this.cam.x - sx, n.y * this.cam.k + this.cam.y - sy);
      const reach = Math.max(radius, this.starRadius(n, scale) + 8);
      if (d <= reach && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  /** 화면 좌표에서 radius px 안의 가장 가까운 선 (같은 책 묶음선은 뺀다). accept가 false인 선은 건너뛴다 */
  hitEdge(sx: number, sy: number, radius: number, accept: (a: string, b: string) => boolean): GraphEdge | null {
    let best: GraphEdge | null = null;
    let bestD = radius;
    this.graph.edges.forEach((e, i) => {
      if (e.kind === "member" || this.clock < this.growAt[i] + GROW_MS) return; // 아직 그어지는 중인 선도 뺀다
      const ax = e.a.x * this.cam.k + this.cam.x;
      const ay = e.a.y * this.cam.k + this.cam.y;
      const dx = (e.b.x - e.a.x) * this.cam.k;
      const dy = (e.b.y - e.a.y) * this.cam.k;
      const t = clamp01(((sx - ax) * dx + (sy - ay) * dy) / Math.max(1e-6, dx * dx + dy * dy));
      const d = Math.hypot(ax + dx * t - sx, ay + dy * t - sy);
      if (d <= bestD && accept(e.a.id, e.b.id)) {
        best = e;
        bestD = d;
      }
    });
    return best;
  }

  startDrag(node: GraphNode) {
    this.dragNode = node;
    node.fx = node.x;
    node.fy = node.y;
    this.camTween = null;
    const sim = this.graph.simulation;
    if (sim) {
      sim.alphaTarget(0.22);
      if (sim.alpha() < 0.08) sim.alpha(0.08);
      this.simRunning = true;
    }
  }

  moveDrag(sx: number, sy: number) {
    if (!this.dragNode) return;
    const w = this.toWorld(sx, sy);
    this.dragNode.fx = w.x;
    this.dragNode.fy = w.y;
    // 움직임 줄이기 설정이면 물리를 프레임마다 돌리지 않으므로 끈 별만 바로 옮긴다
    if (this.reducedMotion) {
      this.dragNode.x = w.x;
      this.dragNode.y = w.y;
    }
  }

  endDrag() {
    const node = this.dragNode;
    if (!node) return;
    node.fx = null;
    node.fy = null;
    this.dragNode = null;
    this.graph.simulation?.alphaTarget(0);
  }

  get dragging() {
    return this.dragNode !== null;
  }

  setHover(id: string | null) {
    this.hoverId = id;
  }

  setSelection(id: string | null) {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.pulse = null;
    if (!id || this.reducedMotion) return;
    const i = this.nodeIndex.get(id);
    if (i === undefined) return;
    const from = this.graph.nodes[i];
    const edges = this.graph.edges.filter((e) => e.kind !== "member" && (e.a === from || e.b === from));
    if (edges.length > 0) this.pulse = { t0: this.clock + 120, from, edges };
  }

  /** 태그 별자리: 이 id들만 밝게 (null이면 해제) */
  setTagFocus(ids: Set<string> | null) {
    this.tagFocus = ids;
  }

  private focusSet(): { ids: Set<string>; center: string | null } | null {
    if (this.tagFocus) return { ids: this.tagFocus, center: null };
    // 끌고 있는 별도 이웃과 함께 밝힌다 (옵시디언처럼)
    const center = this.selectedId ?? this.dragNode?.id ?? this.hoverId;
    if (!center) return null;
    const ids = new Set(this.adjacency.get(center) ?? []);
    ids.add(center);
    return { ids, center };
  }

  // ── 시간 진행 ──────────────────────────────────────────

  /** 한 프레임 진행. 더 그릴 게 남았으면 true */
  step(now: number): boolean {
    const dt = this.lastNow === null ? 16 : Math.min(64, now - this.lastNow);
    this.lastNow = now;
    this.clock += dt;
    let busy = false;

    // 물리 (끌기·자리 잡기 중에만)
    const sim = this.graph.simulation;
    if (sim && this.simRunning) {
      if (this.reducedMotion && !this.dragNode) {
        this.simRunning = false;
      } else if (!this.reducedMotion) {
        sim.tick(1);
        if (!this.dragNode && sim.alpha() < SIM_STOP_ALPHA) {
          this.simRunning = false;
          if (this.refitWhenSettled) this.refitAfterChange();
        }
        busy = true;
      }
    }

    // 카메라 이동
    if (this.camTween) {
      const t = clamp01((this.clock - this.camTween.t0) / this.camTween.dur);
      const e = easeInOut(t);
      const { from, to } = this.camTween;
      this.cam = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e };
      if (t >= 1) this.camTween = null;
      else busy = true;
    }

    // 밝기 전환
    const focus = this.focusSet();
    const f = 1 - Math.exp(-dt / EASE_MS);
    const nodes = this.graph.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const target = !focus || focus.ids.has(nodes[i].id) ? 1 : DIM_NODE;
      const cur = this.nodeVis[i];
      if (Math.abs(target - cur) > 0.004) {
        this.nodeVis[i] = cur + (target - cur) * f;
        busy = true;
      } else this.nodeVis[i] = target;
    }
    const edges = this.graph.edges;
    for (let i = 0; i < edges.length; i++) {
      const target = this.edgeTarget(edges[i], focus);
      const cur = this.edgeVis[i];
      if (Math.abs(target - cur) > 0.004) {
        this.edgeVis[i] = cur + (target - cur) * f;
        busy = true;
      } else this.edgeVis[i] = target;
    }

    // 켜지는 연출·빛 지나가기가 끝났는지
    for (let i = 0; i < nodes.length; i++) if (this.clock < this.appearAt[i] + APPEAR_MS) busy = true;
    for (let i = 0; i < edges.length; i++) if (this.clock < this.growAt[i] + GROW_MS) busy = true;
    if (this.pulse) {
      if (this.clock > this.pulse.t0 + PULSE_MS) this.pulse = null;
      else busy = true;
    }
    if (!busy) this.lastNow = null; // 다음 시작 때 긴 dt가 들어가지 않게
    return busy;
  }

  private edgeTarget(e: GraphEdge, focus: { ids: Set<string>; center: string | null } | null): number {
    const base = EDGE_STYLE[e.kind].alpha;
    if (!focus) return base;
    const inA = focus.ids.has(e.a.id);
    const inB = focus.ids.has(e.b.id);
    if (focus.center) {
      if (e.a.id === focus.center || e.b.id === focus.center) return FOCUS_EDGE;
      return inA && inB ? SIDE_EDGE : DIM_EDGE;
    }
    // 태그 별자리: 초점 안끼리의 태그·연결 선만 밝게
    return inA && inB && e.kind !== "member" ? FOCUS_EDGE : DIM_EDGE;
  }

  // ── 그리기 ─────────────────────────────────────────────

  private sizeScale() {
    const z = this.cam.k / this.fitK;
    return Math.min(1.6, Math.max(0.8, Math.sqrt(z)));
  }

  starRadius(n: GraphNode, scale = this.sizeScale()): number {
    const r =
      n.kind === "book"
        ? 4 + Math.min(2, Math.sqrt(n.noteCount) * 0.65)
        : 2.5 + Math.min(2, Math.sqrt(n.degree) * 0.75);
    return r * scale * (n.id === this.selectedId ? 1.35 : 1);
  }

  draw(ctx: CanvasRenderingContext2D) {
    const { cam } = this;
    ctx.clearRect(0, 0, this.width, this.height);
    const nodes = this.graph.nodes;
    const edges = this.graph.edges;
    const sx = (n: GraphNode) => n.x * cam.k + cam.x;
    const sy = (n: GraphNode) => n.y * cam.k + cam.y;
    const appear = (i: number) => (this.reducedMotion ? 1 : easeOut(clamp01((this.clock - this.appearAt[i]) / APPEAR_MS)));
    const focus = this.focusSet();

    // 1) 선
    ctx.lineCap = "round";
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const grow = this.reducedMotion ? 1 : easeOut(clamp01((this.clock - this.growAt[i]) / GROW_MS));
      if (grow <= 0) continue;
      const style = EDGE_STYLE[e.kind];
      const [p, q] = this.growFromA[i] ? [e.a, e.b] : [e.b, e.a];
      const x1 = sx(p), y1 = sy(p);
      const x2 = x1 + (sx(q) - x1) * grow;
      const y2 = y1 + (sy(q) - y1) * grow;
      const vis = this.edgeVis[i];
      const emphasized = !!focus && vis > style.alpha + 0.05;
      ctx.globalAlpha = vis;
      ctx.strokeStyle = style.color;
      ctx.lineWidth = emphasized ? Math.max(style.width, 1.4) : style.width;
      ctx.setLineDash(style.dash);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 2) 선을 따라 지나가는 빛 (선택 직후 한 번)
    if (this.pulse) {
      const t = clamp01((this.clock - this.pulse.t0) / PULSE_MS);
      if (t > 0 && t < 1) {
        const e = easeInOut(t);
        const fade = Math.sin(t * Math.PI);
        ctx.globalCompositeOperation = "lighter";
        for (const edge of this.pulse.edges) {
          const to = edge.a === this.pulse.from ? edge.b : edge.a;
          const x = sx(this.pulse.from) + (sx(to) - sx(this.pulse.from)) * e;
          const y = sy(this.pulse.from) + (sy(to) - sy(this.pulse.from)) * e;
          ctx.globalAlpha = 0.9 * fade;
          ctx.drawImage(this.glows.pulse, x - 9, y - 9, 18, 18);
        }
        ctx.globalCompositeOperation = "source-over";
      }
    }

    // 3) 별 — 빛 번짐은 더하기 합성으로 겹칠수록 밝게
    const scale = this.sizeScale();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const a = appear(i);
      if (a <= 0) continue;
      const r = this.starRadius(n, scale) * (0.6 + 0.4 * a);
      const gr = r * (n.kind === "book" ? 4.4 : 3.6);
      if (!this.onScreen(sx(n), sy(n), gr)) continue;
      ctx.globalAlpha = this.nodeVis[i] * a * (n.kind === "book" ? 0.85 : 0.7);
      ctx.drawImage(this.glows[n.kind], sx(n) - gr, sy(n) - gr, gr * 2, gr * 2);
    }
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const a = appear(i);
      if (a <= 0) continue;
      const x = sx(n), y = sy(n);
      const r = this.starRadius(n, scale) * (0.6 + 0.4 * a);
      if (!this.onScreen(x, y, r + 6)) continue;
      const vis = this.nodeVis[i] * a;
      ctx.globalAlpha = vis * 0.95;
      ctx.fillStyle = STAR_COLORS[n.kind];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = vis * 0.9;
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
      if (n.id === this.selectedId) {
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = RING_COLOR;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 4) 이름표
    this.drawLabels(ctx, appear, focus);
    ctx.globalAlpha = 1;
  }

  private drawLabels(
    ctx: CanvasRenderingContext2D,
    appear: (i: number) => number,
    focus: { ids: Set<string>; center: string | null } | null
  ) {
    const z = this.cam.k / this.fitK;
    const nodes = this.graph.nodes;
    const scale = this.sizeScale();
    // 우선순위: 선택 > 마우스 올린 별 > 초점 안 > 메모 많은 책 > 연결 많은 메모
    const topBooks = this.topBooks;
    const candidates: { i: number; prio: number }[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!this.labels.has(n.id) || appear(i) < 0.5) continue;
      let prio: number;
      if (n.id === this.selectedId) prio = 0;
      else if (n.id === this.hoverId) prio = 1;
      else if (focus?.ids.has(n.id)) prio = n.kind === "book" ? 2 : 3;
      else if (focus) continue; // 초점이 있으면 흐린 별의 이름은 숨긴다
      else if (n.kind === "book" && (z >= BOOK_LABELS_ALL_Z || topBooks.has(n.id))) prio = 4 + (topBooks.has(n.id) ? 0 : 1);
      else if (n.kind !== "book" && z >= NOTE_LABELS_Z) prio = 6;
      else continue;
      candidates.push({ i, prio });
    }
    candidates.sort((a, b) => a.prio - b.prio || nodes[b.i].degree + nodes[b.i].noteCount - (nodes[a.i].degree + nodes[a.i].noteCount));

    type Box = { x1: number; y1: number; x2: number; y2: number };
    const placed: Box[] = [];
    const hits = (b: Box, list: Box[]) => list.some((p) => b.x1 < p.x2 + 3 && b.x2 > p.x1 - 3 && b.y1 < p.y2 && b.y2 > p.y1);
    const inside = (b: Box) => b.x1 >= 2 && b.x2 <= this.width - 2 && b.y1 >= 2 && b.y2 <= this.height - 2;
    ctx.lineJoin = "round";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (const { i, prio } of candidates) {
      const n = nodes[i];
      const text = this.labels.get(n.id)!;
      const isBook = n.kind === "book";
      const size = prio === 0 ? 12 : isBook ? 11 : 10;
      const weight = prio === 0 ? 600 : isBook ? 500 : 400;
      const font = `${weight} ${size}px ${this.fontFamily}`;
      const w = this.measure(ctx, font, text);
      const h = size + 2;
      const r = this.starRadius(n, scale);
      const x0 = n.x * this.cam.k + this.cam.x;
      const y0 = n.y * this.cam.k + this.cam.y;
      // 놓을 자리 후보 — 책: 아래·위·오른쪽·왼쪽 / 메모: 오른쪽·왼쪽·위·아래
      const right = { x1: x0 + r + 5, y1: y0 - h / 2, x2: x0 + r + 5 + w, y2: y0 + h / 2 };
      const left = { x1: x0 - r - 5 - w, y1: y0 - h / 2, x2: x0 - r - 5, y2: y0 + h / 2 };
      const below = { x1: x0 - w / 2, y1: y0 + r + 4, x2: x0 + w / 2, y2: y0 + r + 4 + h };
      const above = { x1: x0 - w / 2, y1: y0 - r - 4 - h, x2: x0 + w / 2, y2: y0 - r - 4 };
      const options = isBook ? [below, above, right, left] : [right, left, above, below];
      // 화면 안 + 버튼 자리 피하기 + (선택 이름표가 아니면) 다른 이름표와 안 겹치기
      let box = options.find((b) => inside(b) && !hits(b, this.reserved) && (prio === 0 || !hits(b, placed)));
      if (!box && prio === 0 && this.onScreen(x0, y0, 0)) {
        // 선택한 별(화면 안에 있을 때) 이름은 꼭 보여준다 — 자리가 없으면 화면 안으로 밀어 넣되 버튼 자리는 피한다
        const pushed = options.map((b) => {
          const dx = Math.max(2 - b.x1, Math.min(0, this.width - 2 - b.x2));
          const dy = Math.max(2 - b.y1, Math.min(0, this.height - 2 - b.y2));
          return { x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy };
        });
        box = pushed.find((b) => !hits(b, this.reserved)) ?? pushed[0];
      }
      if (!box) continue;
      placed.push(box);
      ctx.font = font;
      const ty = (box.y1 + box.y2) / 2;
      ctx.globalAlpha = Math.max(0.35, this.nodeVis[i]) * appear(i);
      ctx.strokeStyle = LABEL_HALO;
      ctx.lineWidth = 3;
      ctx.strokeText(text, box.x1, ty);
      ctx.fillStyle = isBook ? LABEL_FILL.book : LABEL_FILL.note;
      ctx.fillText(text, box.x1, ty);
    }
  }

  private onScreen(x: number, y: number, margin: number) {
    return x > -margin && x < this.width + margin && y > -margin && y < this.height + margin;
  }

  private measure(ctx: CanvasRenderingContext2D, font: string, text: string): number {
    const key = `${font}|${text}`;
    let w = this.textWidth.get(key);
    if (w === undefined) {
      ctx.font = font;
      w = ctx.measureText(text).width;
      if (this.textWidth.size > 2000) this.textWidth.clear();
      this.textWidth.set(key, w);
    }
    return w;
  }
}

function edgeKey(e: GraphEdge) {
  return `${e.kind}|${e.a.id}|${e.b.id}`;
}
