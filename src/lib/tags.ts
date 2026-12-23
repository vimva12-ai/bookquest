// 이 파일이 하는 일: 메모 태그 처리 (DOM·DB 없음, 순수 함수)
//
// 태그는 두 곳에서 온다:
//   1) reading_notes.tags 칸 — 저장할 때 AI가 자동으로 붙이거나(/api/notes/tags) 사용자가 고친 값
//   2) 본문 속 #해시태그 — 직접 쓴 것, 그리고 Claude 커넥터(mcp-worker)가 마지막 줄에 붙인 "#태그"
// 화면에서는 둘을 합쳐서 보여 준다.
//
// 책 메모에는 여기에 더해 "책 제목 태그"(bookTitleTag)가 칩 맨 앞에 항상 보인다. 이 태그는 DB에 저장하지 않고
// 책 제목에서 그때그때 만든다 → 예전 메모·Claude로 넣은 메모·옮긴 메모에도 똑같이 보이고, 책 제목을 고치면 같이 바뀐다.
// 책 제목 태그는 아래 "태그로 연결"(같은 태그 메모·연결 지도 선·많이 쓴 태그 목록)에는 넣지 않는다 —
// 같은 책 메모는 이미 책으로 묶여 있어서, 넣으면 책마다 메모 전부가 서로 이어져 주제 태그의 연결이 묻힌다.
// 눌렀을 때는 태그 검색이 아니라 "그 책 메모 보기"(책 id 기준)로 간다 → 제목이 같은 책끼리 섞이지 않는다.
//
// "태그로 연결": 같은 태그를 가진 메모끼리 관련 메모로 보여 준다. note_links(직접 연결)와 달리
// DB에 저장하지 않고 그때그때 계산한다 → 태그를 바꾸면 연결도 저절로 바뀐다.
import type { ReadingNote } from "@/types/database";

export const MAX_TAGS_PER_NOTE = 5;
export const MAX_TAG_LENGTH = 20;

// 너무 일반적이어서 연결에 쓸모없는 태그 (AI가 만들어도 버린다)
const STOP_TAGS = new Set(["독서", "메모", "생각", "책", "기록", "독서메모", "느낌", "감상", "인상"]);

const HASHTAG_RE = /(^|[\s(（[「『"'“‘])#([\p{L}\p{N}_]{1,20})/gu;

/** 태그 하나를 정리: 앞의 #·공백 제거, 띄어쓰기 없앰, 길이 제한. 쓸 수 없으면 "" */
export function normalizeTag(raw: string): string {
  const t = raw.trim().replace(/^#+/, "").replace(/\s+/g, "").replace(/[.,!?;:·]+$/u, "");
  if (!t || t.length > MAX_TAG_LENGTH) return "";
  if (!/^[\p{L}\p{N}_]+$/u.test(t)) return "";
  if (STOP_TAGS.has(t)) return "";
  return t;
}

/**
 * 책 제목을 태그 모양으로 바꾼다 (책 메모 칩 맨 앞에 보이는 "책 제목 태그").
 * 부제(":", "(", "[", " - " 뒤)는 떼고, 띄어쓰기·기호를 없애고, 태그 길이 한도로 자른다. 쓸 글자가 없으면 ""
 * 예) "사피엔스: 유인원에서 사이보그까지" → "사피엔스", "칵테일을 마시는 철학자들" → "칵테일을마시는철학자들", "[세트] 토지" → "토지"
 * 글자·숫자가 하나도 없는 제목("…")은 태그를 만들 수 없어 ""를 돌려준다 (칩을 그리지 않는다).
 * 일반 태그와 달리 STOP_TAGS(너무 일반적인 말)로 거르지 않는다 — 책 제목이 "생각"이어도 그 책의 이름이다.
 */
export function bookTitleTag(title: string | null | undefined): string {
  if (!title) return "";
  const strip = (s: string) => s.replace(/[^\p{L}\p{N}_]+/gu, "");
  // 맨 앞의 "[세트]"·"(개정판)" 같은 꼬리표는 (여러 개여도) 뗀다. 떼고 남는 글자가 없으면 그대로 둔다
  const body = title.replace(/^(?:\s*[[(（［][^\])）］]*[\])）］]\s*)+/u, "");
  const base = strip(body) ? body : title;
  // 숫자 사이의 ":"("12:30")는 부제 표시가 아니다
  const main = strip(base.split(/(?<!\d):|:(?!\d)|[：(（[［]|\s[-–—]\s/u)[0]);
  return (main || strip(base)).slice(0, MAX_TAG_LENGTH);
}

/** 중복 제거(대소문자 무시) + 정리 + 개수 제한 */
export function cleanTags(tags: Iterable<string>, max = MAX_TAGS_PER_NOTE): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const t = normalizeTag(raw);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** 본문 속 #해시태그 */
export function inlineHashtags(content: string): string[] {
  const out: string[] = [];
  for (const m of content.matchAll(HASHTAG_RE)) out.push(m[2]);
  return cleanTags(out, 20);
}

/** 메모의 모든 태그 (태그 칸 + 본문 #해시태그) */
export function noteTags(note: Pick<ReadingNote, "tags" | "content">): string[] {
  return cleanTags([...(note.tags ?? []), ...inlineHashtags(note.content)], 20);
}

/** 태그 → 그 태그를 가진 메모 id들 (최신순) */
export function buildTagIndex(notes: ReadingNote[]): Map<string, string[]> {
  const sorted = [...notes].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const index = new Map<string, string[]>();
  for (const n of sorted) {
    for (const t of noteTags(n)) {
      const key = t.toLowerCase();
      const list = index.get(key);
      if (list) list.push(n.id);
      else index.set(key, [n.id]);
    }
  }
  return index;
}

/** 많이 쓴 순서의 태그 목록 (AI가 기존 태그를 다시 쓰도록 넘겨 줄 때·필터 칩) */
export function topTags(notes: ReadingNote[], limit = 40): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const n of notes) {
    for (const t of noteTags(n)) {
      const key = t.toLowerCase();
      const cur = counts.get(key);
      if (cur) cur.count++;
      else counts.set(key, { tag: t, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, limit);
}

export interface TagRelated {
  noteId: string;
  shared: string[]; // 겹치는 태그
}

/**
 * 같은 태그로 이어진 메모 (직접 연결된 메모는 뺀다).
 * 겹치는 태그가 많은 순 → 최신순, 최대 limit개.
 */
export function tagRelated(
  note: ReadingNote,
  tagIndex: Map<string, string[]>,
  noteById: Map<string, ReadingNote>,
  exclude: Set<string> | undefined,
  limit = 5
): TagRelated[] {
  const shared = new Map<string, string[]>();
  for (const t of noteTags(note)) {
    for (const id of tagIndex.get(t.toLowerCase()) ?? []) {
      if (id === note.id || exclude?.has(id)) continue;
      const list = shared.get(id);
      if (list) list.push(t);
      else shared.set(id, [t]);
    }
  }
  return [...shared.entries()]
    .map(([noteId, tags]) => ({ noteId, shared: tags }))
    .sort((a, b) => {
      if (b.shared.length !== a.shared.length) return b.shared.length - a.shared.length;
      const ca = noteById.get(a.noteId)?.created_at ?? "";
      const cb = noteById.get(b.noteId)?.created_at ?? "";
      return cb.localeCompare(ca);
    })
    .slice(0, limit);
}

/**
 * 연결 지도용 태그 선: 태그마다 메모를 시간순으로 한 줄로 잇는다(실타래처럼).
 * 모든 쌍을 잇지 않으므로 메모가 많아도 선이 폭발하지 않는다. 직접 연결과 겹치는 쌍은 뺀다.
 */
export function tagEdges(
  notes: ReadingNote[],
  isLinked: (a: string, b: string) => boolean
): { a: string; b: string; tag: string }[] {
  const index = buildTagIndex(notes);
  const byId = new Map(notes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const edges: { a: string; b: string; tag: string }[] = [];
  for (const [key, ids] of index) {
    if (ids.length < 2) continue;
    // 인덱스 키는 소문자라, 화면에 보일 원래 표기를 메모에서 찾아온다
    const first = byId.get(ids[0]);
    const tag = (first && noteTags(first).find((t) => t.toLowerCase() === key)) || key;
    for (let i = 0; i + 1 < ids.length; i++) {
      const [a, b] = ids[i] < ids[i + 1] ? [ids[i], ids[i + 1]] : [ids[i + 1], ids[i]];
      const pair = `${a}|${b}`;
      if (seen.has(pair) || isLinked(a, b)) continue;
      seen.add(pair);
      edges.push({ a, b, tag });
    }
  }
  return edges;
}

/** 검색어가 태그와 맞는지 ("#부조리" 또는 "부조리"). exact면 똑같은 태그만, 아니면 포함 */
export function matchesTagQuery(note: ReadingNote, query: string, exact = false): boolean {
  const q = query.trim().replace(/^#/, "").toLowerCase();
  if (!q) return false;
  return noteTags(note).some((t) => (exact ? t.toLowerCase() === q : t.toLowerCase().includes(q)));
}
