// 이 파일이 하는 일: 휴지통 — 지운 메모·일기 목록 받기, 되돌리기, 완전히 지우기 (supabase-migration-memo-tools.sql의 note_trash)
// 메모를 지우면 DB 트리거가 휴지통에 담는다 → 지우는 쪽 코드는 예전처럼 reading_notes에서 지우기만 하면 된다
import { cleanUnusedPhotos, removePhotos } from "@/lib/note-photos";
import { fetchAllById } from "@/lib/supabase/fetch-all";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { ReadingNote, TrashedNote } from "@/types/database";

export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;

/** 완전히 지워지기까지 남은 날 (오늘 지워지면 0) */
export function daysLeft(deletedAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(deletedAt).getTime() + TRASH_DAYS * DAY_MS - now) / DAY_MS));
}

/** 휴지통 목록 (최근에 지운 것부터). 끝까지 받지 못했으면 null */
export async function loadTrash(userId: string): Promise<TrashedNote[] | null> {
  const { rows, complete } = await fetchAllById<TrashedNote>((afterId, signal) => {
    const q = getSupabaseBrowserClient()
      .from("note_trash")
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .order("id")
      .abortSignal(signal);
    return afterId ? q.gt("id", afterId) : q;
  });
  return complete ? rows.sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : -1)) : null;
}

export type RestoreResult =
  | { state: "done"; source: ReadingNote["source"]; bookGone: boolean; merged: boolean }
  | { state: "journal-exists" } // 그날 새로 쓴 일기가 있다 → 이어 붙일지 물어본다
  | { state: "gone" } // 이미 되돌렸거나 완전히 지웠다
  | { state: "failed" };

export async function restoreNote(id: string, merge = false): Promise<RestoreResult> {
  const { data, error } = await getSupabaseBrowserClient().rpc("restore_note", { p_id: id, p_merge: merge });
  if (error) {
    if (error.code === "23505") return { state: "journal-exists" };
    return { state: error.code === "P0002" ? "gone" : "failed" };
  }
  const r = data as { source: ReadingNote["source"]; book_gone: boolean; merged: boolean };
  return { state: "done", source: r.source, bookGone: r.book_gone, merged: r.merged };
}

/**
 * 화면에서 본 것들을 완전히 지운다. items가 없으면 30일 지난 것만. 됐으면 true.
 * 본 뒤에 다른 기기에서 되돌려 고치고 다시 지운 메모는 남긴다 (p_seen보다 늦게 휴지통에 들어왔다)
 */
export async function emptyTrash(items?: TrashedNote[]): Promise<boolean> {
  const seen = items?.reduce((last, i) => (i.deleted_at > last ? i.deleted_at : last), "");
  const { data, error } = await getSupabaseBrowserClient().rpc("empty_note_trash", items ? { p_ids: items.map((i) => i.id), p_seen: seen } : {});
  if (error) return false;
  void removePhotos((data as string[] | null) ?? []);
  return true;
}

let cleaned = false;
/** 30일 지난 것과 어디에도 안 붙은 사진 치우기 — 새로고침 전까지 한 번만. 따로 도는 예약 작업이 없어서 앱을 열 때 부른다 */
export function cleanOldTrash() {
  if (cleaned) return;
  cleaned = true;
  void emptyTrash().then(() => cleanUnusedPhotos()).catch(() => {});
}
