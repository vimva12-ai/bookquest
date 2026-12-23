// 이 파일이 하는 일: "🧵 연결해서 읽기" — 고른 태그들의 메모나 책 한 권의 메모를 골라 시간순으로 잇는다 (DOM·DB 없음, 순수 함수)
// - 날짜 기준은 noteDate: 일기는 그 일기의 날짜(record_date), 나머지는 쓴 날의 로컬 날짜
// - 태그는 noteTags(태그 칸 + 본문 #해시태그)로 보고, 똑같은 태그만 맞는 것으로 친다(대소문자 무시)
import { daysBetween } from "@/lib/date";
import { noteDate } from "@/lib/journal";
import { noteTags } from "@/lib/tags";
import type { ReadingNote } from "@/types/database";

export type ThreadMode = "any" | "all"; // any = 하나라도 있는 메모, all = 모두 있는 메모
export type ThreadOrder = "old" | "new"; // old = 오래된 글부터, new = 최신 글부터

export interface ThreadDay {
  date: string; // 로컬 YYYY-MM-DD
  gapDays: number; // 바로 앞 날짜와의 간격(일). 첫 날짜는 0
  notes: ReadingNote[];
}

/** 고른 태그에 맞는 메모를 날짜별로 묶어 순서대로 돌려준다. 태그가 없으면 빈 목록 */
export function buildTagThread(
  notes: ReadingNote[],
  tags: string[],
  mode: ThreadMode,
  order: ThreadOrder
): ThreadDay[] {
  const wanted = [...new Set(tags.map((t) => t.toLowerCase()))];
  if (wanted.length === 0) return [];

  const picked = notes.filter((n) => {
    const has = new Set(noteTags(n).map((t) => t.toLowerCase()));
    return mode === "all" ? wanted.every((t) => has.has(t)) : wanted.some((t) => has.has(t));
  });
  return threadDays(picked, order);
}

/** 그 책의 메모를 모두 날짜별로 묶어 순서대로 돌려준다 */
export function buildBookThread(notes: ReadingNote[], bookId: string, order: ThreadOrder): ThreadDay[] {
  return threadDays(notes.filter((n) => n.source === "book" && n.book_id === bookId), order);
}

function threadDays(notes: ReadingNote[], order: ThreadOrder): ThreadDay[] {
  const picked = notes
    .map((note) => ({ note, date: noteDate(note), at: new Date(note.created_at).getTime() }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at || a.note.id.localeCompare(b.note.id));
  if (order === "new") picked.reverse();

  const days: ThreadDay[] = [];
  for (const { note, date } of picked) {
    const last = days[days.length - 1];
    if (last?.date === date) last.notes.push(note);
    else days.push({ date, gapDays: last ? Math.abs(daysBetween(last.date, date)) : 0, notes: [note] });
  }
  return days;
}

/** 앞 기록과 일주일 넘게 떨어졌을 때 사이에 넣는 글자: "18일 뒤", "약 3개월 전". 가까우면 null */
export function threadGapLabel(gapDays: number, order: ThreadOrder): string | null {
  if (gapDays < 7) return null;
  const span =
    gapDays < 60 ? `${gapDays}일` : gapDays < 700 ? `약 ${Math.round(gapDays / 30.4)}개월` : `약 ${Math.round(gapDays / 365)}년`;
  return `${span} ${order === "old" ? "뒤" : "전"}`;
}
