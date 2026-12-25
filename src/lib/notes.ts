// 이 파일이 하는 일: 메모 링크(노트) 기능 공용 헬퍼 — 전체 메모·링크 조회, 링크 추가/해제, 출처 라벨
// supabase 클라이언트는 호출하는 쪽("use client" 컴포넌트의 핸들러/useEffect)에서 넘겨받는다 (Critical Rules #2)
import type { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { NoteLink, ReadingNote } from "@/types/database";
import { noteRef, wikiRefs } from "@/lib/wikilinks";
import { dayLabel } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";

type SupabaseBrowser = ReturnType<typeof getSupabaseBrowserClient>;

export interface NoteGraph {
  notes: ReadingNote[];
  links: NoteLink[];
}

// Supabase는 한 번에 1,000행까지만 돌려준다 → 기록이 그보다 많아져도 오래된 메모·일기가 빠지지 않게 나눠서 끝까지 읽는다
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>
): Promise<T[] | null> {
  const out: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE_SIZE, (i + 1) * PAGE_SIZE - 1);
    if (error || !data) return null; // 일부만 받고 "이게 전부"라고 하지 않게
    out.push(...(data as T[]));
    if (data.length < PAGE_SIZE) break;
  }
  return out;
}

// 사용자 메모 전체(책 메모 + 외부 메모 + 일기)와 링크 전체를 조회. 끝까지 받지 못하면 null (빈 목록과 헷갈리지 않게)
export async function fetchNoteGraph(supabase: SupabaseBrowser, userId: string): Promise<NoteGraph | null> {
  const [notes, links] = await Promise.all([
    fetchAllRows<ReadingNote>((from, to) =>
      supabase
        .from("reading_notes")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<NoteLink>((from, to) =>
      supabase.from("note_links").select("*").eq("user_id", userId).order("id").range(from, to)
    ),
  ]);
  return notes && links ? { notes, links } : null;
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

// 메모 한 줄 라벨: 책 메모는 "책 제목 · p.12"(전자책은 "책 제목 · 37%"), 외부 메모는 "외부 · 직접 입력", 일기는 "일기 · 12월 22일 (화)"
export function noteOriginLabel(note: ReadingNote, bookTitleById: Map<string, string>): string {
  if (note.source === "journal") return note.record_date ? `일기 · ${dayLabel(note.record_date)}` : "일기";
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
