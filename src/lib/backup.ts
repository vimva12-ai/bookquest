// 이 파일이 하는 일: 백업 파일의 내용 만들기 — 사람이 읽는 글(메모.md·일기.md)과 전체 자료(backup.json) (DOM·DB 없음, 순수 함수)
// - 일기를 빼고 받으면 일기 줄뿐 아니라 일기와의 연결도 뺀다
// - 사진은 zip의 사진/ 폴더에 넣고, 글에서는 ![사진](사진/…)으로 가리킨다
import { localDateOfInstant } from "@/lib/date";
import { dayLabel, moodInfo, noteDate } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";
import { sourceAppLabel } from "@/lib/notes";
import { noteTags } from "@/lib/tags";
import { wikiLabels } from "@/lib/wikilinks";
import type { Book, NoteLink, ReadingLog, ReadingNote } from "@/types/database";

export interface BackupData {
  notes: ReadingNote[];
  links: NoteLink[];
  books: Book[];
  logs: ReadingLog[];
}

/** 일기를 빼고 받을 때: 일기와, 일기에 이어진 연결을 뺀다 */
export function withoutJournals(data: BackupData): BackupData {
  const kept = new Set(data.notes.filter((n) => n.source !== "journal").map((n) => n.id));
  return {
    ...data,
    notes: data.notes.filter((n) => kept.has(n.id)),
    links: data.links.filter((l) => kept.has(l.note_a) && kept.has(l.note_b)),
  };
}

/** zip 안에서의 사진 이름 (계정 id 폴더는 뗀다) */
export const photoName = (path: string) => `사진/${path.split("/").pop()}`;

function body(note: ReadingNote, photos: ReadonlySet<string>): string {
  const text = wikiLabels(note.content).trim();
  const images = (note.photos ?? []).map((p) => (photos.has(p) ? `![사진](${encodeURI(photoName(p))})` : "(사진 — 이 백업에는 들어 있지 않아요)"));
  return [text, ...images].filter(Boolean).join("\n\n");
}

const byDate = (a: ReadingNote, b: ReadingNote) => noteDate(a).localeCompare(noteDate(b)) || a.created_at.localeCompare(b.created_at);

function memoBlock(note: ReadingNote, photos: ReadonlySet<string>): string {
  const from = note.source === "external" && note.source_app && note.source_app !== "manual" ? sourceAppLabel(note.source_app) : null;
  const head = [localDateOfInstant(note.created_at), positionLabel(note), from, noteTags(note).map((t) => `#${t}`).join(" ")];
  return `### ${head.filter(Boolean).join(" · ")}\n\n${body(note, photos)}`;
}

/** 메모.md — 책마다 모으고(책 제목순), 책과 상관없는 메모는 맨 뒤에. photos = zip에 실제로 들어간 사진 경로 */
export function memosMarkdown({ notes, books }: BackupData, today: string, photos: ReadonlySet<string>): string {
  const memos = notes.filter((n) => n.source !== "journal").sort(byDate);
  const sections = [...books]
    .sort((a, b) => a.title.localeCompare(b.title, "ko"))
    .map((book) => ({ title: `「${book.title}」${book.author ? ` — ${book.author}` : ""}`, list: memos.filter((n) => n.book_id === book.id) }));
  const known = new Set(books.map((b) => b.id));
  sections.push({ title: "책 없이 쓴 메모", list: memos.filter((n) => !n.book_id || !known.has(n.book_id)) });
  const parts = sections
    .filter((s) => s.list.length > 0)
    .map((s) => [`## ${s.title}`, ...s.list.map((n) => memoBlock(n, photos))].join("\n\n"));
  return [`# Book Quest 메모`, `${today}에 받은 백업 · 메모 ${memos.length}개`, ...parts].join("\n\n") + "\n";
}

/** 일기.md — 오래된 날부터 */
export function journalsMarkdown({ notes }: BackupData, today: string, photos: ReadonlySet<string>): string {
  const days = notes.filter((n) => n.source === "journal").sort(byDate);
  const parts = days.map((n) => {
    const date = noteDate(n);
    const head = [dayLabel(date, ""), moodInfo(n.mood ?? null)?.label, noteTags(n).map((t) => `#${t}`).join(" ")];
    return `## ${head.filter(Boolean).join(" · ")}\n\n${body(n, photos) || "(글 없이 기분만 남긴 날)"}`;
  });
  return [`# Book Quest 일기`, `${today}에 받은 백업 · 일기 ${days.length}개`, ...parts].join("\n\n") + "\n";
}

/** backup.json — DB에 있는 모양 그대로. 나중에 되살리거나 다른 앱으로 옮길 때 쓴다. included = 일기·사진을 넣었는지 */
export function backupJson(data: BackupData, now: Date, included: { journals: boolean; photos: boolean }): string {
  return JSON.stringify(
    { app: "Book Quest", format: 1, exported_at: now.toISOString(), included, books: data.books, notes: data.notes, note_links: data.links, reading_logs: data.logs },
    null,
    2
  );
}
