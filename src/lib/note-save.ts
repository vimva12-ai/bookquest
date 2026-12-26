// 이 파일이 하는 일: 메모·일기 한 줄을 새로 넣거나 고치기 — 다른 기기에서 먼저 고친 글을 덮어쓰지 않게 확인하면서
// - 고칠 때: 글·기분·사진이 들어 있으면 "내가 고치기 시작했을 때의 rev 그대로일 때만" 고친다
//   (rev는 글·기분·사진이 바뀔 때마다 DB가 올린다 — supabase-migration-memo-tools.sql).
//   고쳐지지 않으면 그 메모를 다시 읽어 왜 안 됐는지 나눈다:
//   지워졌거나 옮겨졌다 / 사실은 저장돼 있었다(답만 못 받음) / 내가 고치는 칸은 그대로다(다시 저장) / 다른 기기가 먼저 고쳤다
// - 새로 넣을 때: 화면이 만든 id로 넣는다. 답을 못 받아 다시 눌러도 같은 id라 메모가 두 개가 되지 않는다
import { PHOTO_ONLY_TEXT } from "@/lib/rich-text";
import type { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { ReadingNote } from "@/types/database";

type SupabaseBrowser = ReturnType<typeof getSupabaseBrowserClient>;

/** 고치기 시작했을 때의 메모. 화면의 메모는 고치는 사이에도 새 값으로 바뀌므로, 시작할 때 이만큼을 따로 적어 둔다 */
export type NoteBase = Pick<ReadingNote, "id" | "source" | "book_id" | "content" | "mood" | "photos" | "rev">;

export function baseOf(n: ReadingNote): NoteBase {
  return { id: n.id, source: n.source, book_id: n.book_id, content: n.content, mood: n.mood, photos: n.photos, rev: n.rev };
}

export type NoteSave =
  | { state: "saved"; note: ReadingNote }
  | { state: "conflict"; theirs: ReadingNote } // 다른 기기에서 먼저 고쳤다
  | { state: "gone" } // 지웠거나 다른 곳으로 옮겼다
  | { state: "failed"; code?: string };

const GUARDED = ["content", "mood", "photos"] as const;

/** 두 값이 같은지 (사진 목록은 순서까지. 없는 칸과 빈 목록은 같다고 본다) */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const [x, y] = [(a ?? []) as unknown[], (b ?? []) as unknown[]];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return (a ?? null) === (b ?? null);
}
export const samePhotos = (a: string[] | undefined, b: string[] | undefined) => same(a, b);

/** 글·사진·기분이 하나도 없는 기록인지 */
const isEmpty = (n: Pick<ReadingNote, "content" | "photos" | "mood">) =>
  !n.photos?.length && (n.mood ?? null) === null && ["", PHOTO_ONLY_TEXT].includes(n.content.trim());

export async function updateNote(supabase: SupabaseBrowser, base: NoteBase, values: Partial<ReadingNote>, retry = true): Promise<NoteSave> {
  let query = supabase.from("reading_notes").update(values).eq("id", base.id).eq("source", base.source);
  if (base.book_id) query = query.eq("book_id", base.book_id);
  // 공개로 바꿀 때는 글을 고치지 않았어도 본다 — 그사이 다른 기기에서 더 쓴 글이 모르는 채 공개되지 않게
  const guarded = GUARDED.filter((k) => k in values || values.is_public === true);
  if (base.rev !== undefined && guarded.length > 0) query = query.eq("rev", base.rev);
  const { data, error } = await query.select("*");
  if (error) return { state: "failed", code: error.code };
  if (data?.[0]) return { state: "saved", note: data[0] as ReadingNote };

  const now = await supabase.from("reading_notes").select("*").eq("id", base.id).maybeSingle();
  if (now.error) return { state: "failed", code: now.error.code };
  const theirs = now.data as ReadingNote | null;
  if (!theirs || theirs.source !== base.source || theirs.book_id !== base.book_id) return { state: "gone" };
  // 지난번 저장이 실은 됐고 답만 못 받았다 (태그는 그 뒤에 AI가 채웠을 수 있어 비교하지 않는다)
  if (Object.entries(values).every(([k, v]) => k === "tags" || same(theirs[k as keyof ReadingNote], v))) return { state: "saved", note: theirs };
  // 내가 고치는 칸은 그대로고 다른 칸(예: 사진)만 바뀌었다 → 그 위에 저장하면 둘 다 남는다
  // (한쪽은 글만, 한쪽은 사진만 지웠으면 합친 결과가 빈 기록이 되므로 그때는 물어본다)
  if (retry && guarded.every((k) => same(theirs[k], base[k])) && !isEmpty({ ...theirs, ...values })) return updateNote(supabase, baseOf(theirs), values, false);
  return { state: "conflict", theirs };
}

export type NewNote = Pick<ReadingNote, "id" | "user_id" | "book_id" | "source" | "content"> & Partial<ReadingNote>;

/** 저장하려던 내용을 한 줄로 — 답을 못 받은 저장이 실제로 들어갔는지 DB의 메모와 견줄 때 쓴다 */
export const signOf = (n: Partial<ReadingNote>) =>
  JSON.stringify([(n.content ?? "").trim(), n.photos ?? [], n.mood ?? null, n.page ?? null, n.percent ?? null]);

/**
 * id를 정해서 새로 넣는다. 같은 id가 이미 있으면 지난번에 답만 못 받은 것이다 → 하나 더 만들지 않는다.
 * tried = 이 id로 지난번까지 보낸 내용들(signOf). 이것으로 저장돼 있는 메모가 내가 보낸 그대로인지 안다.
 * conflict = 저장된 메모를 그사이 다른 곳에서 고쳤다 → 덮어쓰지 않고 돌려준다. 새 메모로 넣을지는 부르는 쪽이 정한다
 */
export async function insertNote(supabase: SupabaseBrowser, row: NewNote, tried: string[] = []): Promise<NoteSave> {
  const { data, error } = await supabase.from("reading_notes").insert(row).select("*").single();
  if (data) return { state: "saved", note: data as ReadingNote };
  if (error?.code !== "23505") return { state: "failed", code: error?.code };
  const before = await supabase.from("reading_notes").select("*").eq("id", row.id).maybeSingle();
  if (before.error) return { state: "failed", code: before.error.code };
  if (!before.data) return { state: "failed", code: "23505" }; // 같은 id가 아니라 같은 날짜의 일기가 있다
  const saved = before.data as ReadingNote;

  // 이미 지금 글 그대로거나, 보낸 적 있는 것이 지금 글뿐이다(그 뒤에 다른 기기에서 고쳤어도 건드리지 않는다)
  const now = signOf(row);
  if (signOf(saved) === now || (tried.length > 0 && tried.every((t) => t === now))) {
    // 공개로 보냈다가 "나만 보기"로 바꿔 다시 눌렀으면 그것만은 꼭 맞춘다. 반대로 공개로 바꾸지는 않는다(다른 기기에서 비공개로 돌렸을 수 있다)
    return saved.is_public && !row.is_public ? updateNote(supabase, baseOf(saved), { is_public: false }) : { state: "saved", note: saved };
  }
  // 내가 보낸 그대로 있을 때만 지금 글로 맞춘다
  const untouched = saved.source === row.source && saved.book_id === row.book_id && (saved.rev ?? 1) === 1 && tried.includes(signOf(saved));
  if (!untouched) return { state: "conflict", theirs: saved };
  const values = Object.fromEntries(
    // 지운 사진·위치도 빠뜨리지 않게 빈 값까지 견준다. DB에 없는 칸은 보내지 않는다
    Object.entries({ photos: [], percent: null, ...row }).filter(
      ([k, v]) => k in saved && !["id", "user_id", "source", "book_id"].includes(k) && !same(saved[k as keyof ReadingNote], v)
    )
  ) as Partial<ReadingNote>;
  if (values.is_public) delete values.is_public;
  return updateNote(supabase, baseOf(saved), values);
}

const DIVIDER = "────────────";

/** 두 기기에서 따로 고친 글을 한 글로. 한쪽이 다른 쪽을 이미 담고 있으면 두 번 넣지 않는다 */
export function mergeTexts(theirs: string, mine: string): string {
  const [a, b] = [theirs.trim(), mine.trim()];
  if (!a || b.startsWith(a)) return b;
  if (!b || a.startsWith(b)) return a;
  return `${a}\n\n${DIVIDER}\n\n${b}`;
}

export const mergePhotos = (theirs: string[] | undefined, mine: string[] | undefined) => [...new Set([...(theirs ?? []), ...(mine ?? [])])];
