// 이 파일이 하는 일: 메모 한 줄·메모 상세의 제목 — 책 메모는 책 제목, 책 없이 쓴 메모는 "책 없이 쓴 메모", 다른 앱에서 온 메모는 "외부 메모 (Claude)", 일기는 "일기 · 12월 22일 (화)"
// 위치(p.12)까지 한 줄에 붙은 이름이 필요하면 src/lib/notes.ts의 noteOriginLabel을 쓴다
import { noteKind } from "@/lib/journal";
import { LOOSE_NOTE, noteOriginLabel, noteWriter, sourceAppLabel } from "@/lib/notes";
import { bookTitleTag } from "@/lib/tags";
import type { ReadingNote } from "@/types/database";

export function noteTitle(note: ReadingNote, bookTitleById: Map<string, string>): string {
  const kind = noteKind(note);
  if (kind === "journal") return noteOriginLabel(note, bookTitleById);
  if (kind === "external" && noteWriter(note) === "me") return LOOSE_NOTE;
  if (kind === "external") return note.source_app ? `외부 메모 (${sourceAppLabel(note.source_app)})` : "외부 메모";
  return (note.book_id && bookTitleById.get(note.book_id)) || "삭제된 책";
}

/** 책 메모의 "책 제목 태그" (DB에 없고 책 제목에서 만든다 — src/lib/tags.ts의 bookTitleTag). 책 메모가 아니면 "" */
export function noteBookTag(note: ReadingNote, bookTitleById: Map<string, string>): string {
  return note.source === "book" && note.book_id ? bookTitleTag(bookTitleById.get(note.book_id)) : "";
}
