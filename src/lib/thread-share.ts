// 이 파일이 하는 일: 메모를 밖으로 공유하는 글 만들기 — "연결해서 읽기"의 AI 요약 글·메모 모음 글, 메모 하나 글 (DOM·DB 없음)
// - 밖으로 나가는 글이라 일기는 언제나 뺀다 (shareableNotes). 일기에만 붙은 태그도 제목 줄에 넣지 않는다 (shareTags)
import { dayLabel, noteDate } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";
import { bodyOf } from "@/lib/rich-text";
import { noteTags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

/** 무엇을 모은 글인지: 책 한 권 / 태그 */
export type ShareFrom = { bookTitle: string } | { tags: string[] };

export const SHARE_FOOT = "— Book Quest에서 정리 📚";
const LINE = "──────────"; // 휴대폰 말풍선에서 줄이 넘어가지 않는 길이

/** 밖으로 내보낼 글이 있는 메모만 (일기와, 글 없이 사진만 있는 메모는 뺀다. 사진은 공유하지 않는다) */
export function shareableNotes<T extends Pick<ReadingNote, "source" | "content"> & { photos?: string[] }>(notes: T[]): T[] {
  return notes.filter((n) => n.source !== "journal" && plainNoteText(bodyOf(n)).trim());
}

/** 고른 태그 중 공유하는 메모에 실제로 붙은 것만 */
export function shareTags(tags: string[], notes: Pick<ReadingNote, "tags" | "content">[]): string[] {
  const has = new Set(notes.flatMap((n) => noteTags(n)).map((t) => t.toLowerCase()));
  return tags.filter((t) => has.has(t.toLowerCase()));
}

/** 제목 줄 앞부분: "📖 「데미안」" / "🧵 #자유 #의지" */
export function shareHead(from: ShareFrom): string {
  return "bookTitle" in from ? `📖 「${from.bookTitle}」` : `🧵 ${from.tags.map((t) => `#${t}`).join(" ")}`;
}

/** 메모 하나의 머리: "「데미안」 p.98 · 12월 1일 (화)". 책 한 권을 모은 글이면 책 이름은 제목 줄에 있으니 뺀다 */
export function memoHeading(note: ReadingNote, from: ShareFrom, bookTitleById: Map<string, string>): string {
  const title = "tags" in from && note.book_id ? bookTitleById.get(note.book_id) : null;
  const where = [title && `「${title}」`, positionLabel(note)].filter(Boolean).join(" ");
  return [where, dayLabel(noteDate(note))].filter(Boolean).join(" · ");
}

/** 메모 하나를 공유하는 글. 책 메모는 책 이름·위치를 붙이고 따옴표로 감싼다. 외부 메모는 본문만. 둘 다 끝에 서명 한 줄 */
export function buildNoteText(note: ReadingNote, bookTitleById: Map<string, string>): string {
  const text = plainNoteText(note.content).trim();
  const foot = "— Book Quest에서 기록 중 📚";
  if (note.source !== "book") return `${text}\n\n${foot}`;
  // 책 이름을 아직 모르면(다른 기기에서 방금 추가한 책) 위치만이라도 적는다
  const title = note.book_id ? bookTitleById.get(note.book_id) : null;
  const where = [title && `「${title}」`, positionLabel(note)].filter(Boolean).join(" ");
  return [where && `📖 ${where}`, `"${text}"`, foot].filter(Boolean).join("\n\n");
}

/** 메모 원문을 하나씩 줄로 나눠 이어 붙인 글 (받은 순서 그대로) */
export function buildMemosText(notes: ReadingNote[], from: ShareFrom, bookTitleById: Map<string, string>): string {
  const blocks = notes.map(
    (n, i) => `${LINE}\n${i + 1}. ${memoHeading(n, from, bookTitleById)}\n\n${plainNoteText(n.content).trim()}`
  );
  return [`${shareHead(from)} 메모 ${notes.length}개`, ...blocks, `${LINE}\n${SHARE_FOOT}`].join("\n\n");
}

/** 공유 글에서 무엇이 빠지는지 알려 주는 말 (빠지는 것이 없으면 null) */
export function leftOutLabel(notes: Pick<ReadingNote, "source" | "photos">[]): string | null {
  const journals = notes.filter((n) => n.source === "journal").length;
  const photos = notes.some((n) => n.source !== "journal" && n.photos?.length);
  if (!journals && !photos) return null;
  return `${[photos && "사진", journals > 0 && `일기 ${journals}개`].filter(Boolean).join("과 ")}${journals > 0 ? "는" : "은"} 공유 글에 넣지 않아요`;
}
