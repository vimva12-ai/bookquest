// 이 파일이 하는 일: 메모 본문 속 [[링크]] 문법 처리 (DOM·DB 없음, 순수 함수)
//
// 형식: [[표시 글자|메모 id 앞 8자]]   예) [[허구는 얼마든지 간단하게…|3f9a2c1b]]
// - 메모에는 제목이 없어서, 표시 글자는 대상 메모 본문 앞부분이다 (편집창에서도 읽히게 표시 글자를 앞에 둔다)
// - 실제 연결은 note_links 테이블이 기준이다. 저장할 때 본문의 [[ ]]를 읽어 연결을 추가만 한다
//   (본문에서 [[ ]]를 지워도 연결은 남는다 — 해제는 🔗 연결 화면에서)
// - 대상 메모를 고칠 때 표시 글자는 바뀌지 않는다 (id로 찾으므로 링크는 계속 동작)

import { plainChecks } from "@/lib/rich-text";
import type { ReadingNote } from "@/types/database";

export const WIKI_REF_LEN = 8;
const WIKI_RE = /\[\[([^[\]|\n]+)\|([0-9a-f]{8})\]\]/g;
const LABEL_MAX = 18;
const QUERY_MAX = 40;

export type WikiSegment = { type: "text"; text: string } | { type: "link"; label: string; ref: string };

export function noteRef(id: string): string {
  return id.slice(0, WIKI_REF_LEN).toLowerCase();
}

export function parseWikiSegments(content: string): WikiSegment[] {
  const out: WikiSegment[] = [];
  let last = 0;
  for (const m of content.matchAll(WIKI_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ type: "text", text: content.slice(last, at) });
    out.push({ type: "link", label: m[1], ref: m[2] });
    last = at + m[0].length;
  }
  if (last < content.length) out.push({ type: "text", text: content.slice(last) });
  return out;
}

// [[표시|id]] → 표시, 체크 줄 "- [ ] 우유" → "☐ 우유" (목록 미리보기·공유 문구·검색용)
export function plainNoteText(content: string): string {
  return plainChecks(content.replace(WIKI_RE, (_m, label: string) => label));
}

// [[표시|id]] → [[표시]] — 백업 글용 (다른 앱에서는 id를 쓸 수 없다. 체크 줄은 그대로 둔다)
export function wikiLabels(content: string): string {
  return content.replace(WIKI_RE, (_m, label: string) => `[[${label}]]`);
}

// 본문이 가리키는 메모 id 앞 8자 목록
export function wikiRefs(content: string): Set<string> {
  const refs = new Set<string>();
  for (const m of content.matchAll(WIKI_RE)) refs.add(m[2]);
  return refs;
}

// id 앞 8자 → 메모 (겹치면 먼저 들어온 것 — uuid 앞 8자가 겹칠 확률은 사실상 0)
export function buildRefIndex(notes: ReadingNote[]): Map<string, ReadingNote> {
  const map = new Map<string, ReadingNote>();
  for (const n of notes) {
    const ref = noteRef(n.id);
    if (!map.has(ref)) map.set(ref, n);
  }
  return map;
}

// 대상 메모를 가리키는 [[ ]] 조각 (뒤에 붙일 공백은 호출하는 쪽에서)
export function makeWikiToken(target: ReadingNote): string {
  // 일기는 본문을 다른 메모(공개 메모·커넥터가 읽는 메모일 수 있음)에 옮기지 않도록 날짜만 라벨로 쓴다
  if (target.source === "journal") {
    const [, m, d] = (target.record_date ?? "").split("-").map(Number);
    return `[[${m && d ? `일기 ${m}월 ${d}일` : "일기"}|${noteRef(target.id)}]]`;
  }
  const one = plainNoteText(target.content).replace(/[[\]|]/g, " ").replace(/\s+/g, " ").trim();
  const label = one.length > LABEL_MAX ? `${one.slice(0, LABEL_MAX).trimEnd()}…` : one || "메모";
  return `[[${label}|${noteRef(target.id)}]]`;
}

/**
 * 커서 바로 앞이 "[[검색어" 상태인지 — 자동완성 목록을 띄울지 판단
 * @returns `[[`의 위치와 검색어, 아니면 null
 */
export function findWikiQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf("[[");
  if (start < 0) return null;
  const query = before.slice(start + 2);
  if (query.length > QUERY_MAX || /[\]|\n]/.test(query)) return null;
  return { start, query };
}
