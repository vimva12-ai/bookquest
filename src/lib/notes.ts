// 이 파일이 하는 일: 메모 링크(노트) 기능 공용 헬퍼 — 전체 메모·링크 조회, 링크 추가/해제, 출처 라벨
// supabase 클라이언트는 호출하는 쪽("use client" 컴포넌트의 핸들러/useEffect)에서 넘겨받는다 (Critical Rules #2)
import type { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { NoteLink, ReadingNote } from "@/types/database";
import { fetchAllById } from "@/lib/supabase/fetch-all";
import { noteRef, wikiRefs } from "@/lib/wikilinks";
import { dayLabel } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";

type SupabaseBrowser = ReturnType<typeof getSupabaseBrowserClient>;

export interface NoteGraph {
  notes: ReadingNote[];
  links: NoteLink[];
}

// 사용자 메모 전체(책 메모 + 외부 메모 + 일기, 최근에 쓴 것부터)와 링크 전체를 조회.
// 끝까지 받지 못하면 null (빈 목록과 헷갈리지 않게 — 응답 줄 수 한도는 fetchAllById가 확인한다. Critical Rules #7)
export async function fetchNoteGraph(supabase: SupabaseBrowser, userId: string): Promise<NoteGraph | null> {
  const all = (table: "reading_notes" | "note_links") => (afterId: string | null, signal: AbortSignal) => {
    const q = supabase.from(table).select("*", { count: "exact" }).eq("user_id", userId).order("id").abortSignal(signal);
    return afterId ? q.gt("id", afterId) : q;
  };
  const [notes, links] = await Promise.all([fetchAllById<ReadingNote>(all("reading_notes")), fetchAllById<NoteLink>(all("note_links"))]);
  if (!notes.complete || !links.complete) return null;
  return {
    notes: notes.rows.sort((a, b) => (a.created_at === b.created_at ? (a.id < b.id ? -1 : 1) : a.created_at < b.created_at ? 1 : -1)),
    links: links.rows,
  };
}

/** 고정한 메모를 맨 위로 (나중에 고정한 것부터). 나머지 순서는 그대로 — 넘겨받은 목록은 바꾸지 않는다 */
export function pinnedFirst(notes: ReadingNote[]): ReadingNote[] {
  const pinned = notes.filter((n) => n.pinned_at).sort((a, b) => (a.pinned_at! < b.pinned_at! ? 1 : -1));
  return pinned.length === 0 ? notes : [...pinned, ...notes.filter((n) => !n.pinned_at)];
}

/** 누가 쓴 글인지: 앱에서 직접 쓴 글 / Claude가 적어 준 글 / 그 밖의 앱(피클 등)에서 온 글 */
export type NoteWriter = "me" | "claude" | "other";
export function noteWriter(note: ReadingNote): NoteWriter {
  if (!note.source_app || note.source_app === "manual") return "me";
  return note.source_app === "claude" ? "claude" : "other";
}

// DB는 note_a < note_b 순서만 허용 (중복 방지). uuid 소문자 문자열 비교 = Postgres uuid 정렬 순서
export function orderPair(x: string, y: string): [string, string] {
  return x < y ? [x, y] : [y, x];
}

export async function linkNotes(supabase: SupabaseBrowser, userId: string, x: string, y: string) {
  if (x === y) return { error: null };
  const [note_a, note_b] = orderPair(x, y);
  return supabase.from("note_links").insert({ user_id: userId, note_a, note_b });
}

export async function unlinkNotes(supabase: SupabaseBrowser, x: string, y: string) {
  const [note_a, note_b] = orderPair(x, y);
  return supabase.from("note_links").delete().eq("note_a", note_a).eq("note_b", note_b);
}

/**
 * 저장한 메모 본문의 [[링크]]가 가리키는 메모와 연결을 만든다 (이미 연결된 것은 건너뜀, 해제는 하지 않음)
 * @returns 연결하지 못한 개수
 */
export async function linkWikiTargets(
  supabase: SupabaseBrowser,
  userId: string,
  noteId: string,
  content: string,
  refIndex: Map<string, ReadingNote>,
  linkMap: Map<string, Set<string>>
): Promise<number> {
  const existing = linkMap.get(noteId);
  const targets = new Set<string>();
  for (const ref of wikiRefs(content)) {
    const target = refIndex.get(ref);
    if (target && target.id !== noteId && !existing?.has(target.id)) targets.add(target.id);
  }
  const results = await Promise.all([...targets].map((t) => linkNotes(supabase, userId, noteId, t)));
  return results.filter((r) => r.error).length;
}

/** 본문에서 이 메모를 [[ ]]로 가리키는 다른 메모들 */
export function notesMentioning(noteId: string, notes: ReadingNote[]): ReadingNote[] {
  const ref = noteRef(noteId);
  return notes.filter((n) => n.id !== noteId && wikiRefs(n.content).has(ref));
}

// 메모 id → 연결된 메모 id 집합
export function buildLinkMap(links: NoteLink[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    let set = map.get(from);
    if (!set) {
      set = new Set();
      map.set(from, set);
    }
    set.add(to);
  };
  for (const link of links) {
    add(link.note_a, link.note_b);
    add(link.note_b, link.note_a);
  }
  return map;
}

export const LOOSE_NOTE = "책 없이 쓴 메모"; // 앱에서 직접 쓴 외부 메모의 이름

// 외부 메모 출처 앱 표시 이름
const SOURCE_APP_LABELS: Record<string, string> = {
  manual: "직접 입력",
  claude: "Claude",
  pickle: "피클",
  shortcut: "단축어",
};

export function sourceAppLabel(app: string | null): string {
  if (!app) return "외부";
  return SOURCE_APP_LABELS[app] ?? app;
}

// 메모 한 줄 라벨: 책 메모는 "책 제목 · p.12"(전자책은 "책 제목 · 37%"), 책 없이 쓴 메모는 "책 없이 쓴 메모", 다른 앱에서 온 메모는 "외부 · Claude", 일기는 "일기 · 12월 22일 (화)"
export function noteOriginLabel(note: ReadingNote, bookTitleById: Map<string, string>): string {
  if (note.source === "journal") return note.record_date ? `일기 · ${dayLabel(note.record_date)}` : "일기";
  if (note.source === "external" && noteWriter(note) === "me") return LOOSE_NOTE;
  if (note.source === "external") return `외부 · ${sourceAppLabel(note.source_app)}`;
  const title = (note.book_id && bookTitleById.get(note.book_id)) || "삭제된 책";
  const position = positionLabel(note);
  return position ? `${title} · ${position}` : title;
}

// 메모 카드용 날짜: 오늘 22:10 / 어제 22:10 / 12월 20일 / (다른 해) 2025년 12월 20일
export function friendlyNoteDate(isoStr: string, now: Date = new Date()): string {
  const d = new Date(isoStr);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (days === 0) return `오늘 ${hm}`;
  if (days === 1) return `어제 ${hm}`;
  const md = `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}년 ${md}`;
}

export function formatNoteDate(isoStr: string): string {
  const d = new Date(isoStr);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
