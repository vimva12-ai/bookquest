// 이 파일이 하는 일: 과거의 나 만나기 — 고른 날짜의 n년 전·한 달 전·일주일 전 같은 날 기록을 보여 준다
// - 그날 일기(기분), 독서 기록, 메모, 완독을 한 카드에. 일기를 누르면 그날로 이동, 메모를 누르면 메모 상세
// - 그런 날이 하나도 없으면 14일 넘은 일기·메모 하나를 날짜 시드로 골라 보여 준다 (같은 날엔 같은 기록)
// - 고른 날 일기에 태그가 있으면 "이어지는 기록": 같은 태그를 가진 예전 일기·메모
"use client";

import { useMemo } from "react";
import { dayLabel, moodInfo, noteDate, noteIcon } from "@/lib/journal";
import { noteOriginLabel } from "@/lib/notes";
import { daysBetween, pastMoments, randomPastNote, type TimelineDay } from "@/lib/record/timeline";
import { tagRelated } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

interface Props {
  date: string;
  today: string;
  days: Map<string, TimelineDay>;
  notes: ReadingNote[];
  journal: ReadingNote | null;
  tagIndex: Map<string, string[]>;
  noteById: Map<string, ReadingNote>;
  linkMap: Map<string, Set<string>>;
  bookTitleById: Map<string, string>;
  onOpenDay: (date: string) => void;
  onOpenNote: (id: string) => void;
}

export function PastMe({ date, today, days, notes, journal, tagIndex, noteById, linkMap, bookTitleById, onOpenDay, onOpenNote }: Props) {
  const isToday = date === today;
  const moments = useMemo(() => pastMoments(days, date), [days, date]);
  const fallback = useMemo(() => (moments.length === 0 ? randomPastNote(notes, date) : null), [moments, notes, date]);
  const related = useMemo(
    () =>
      journal
        ? tagRelated(journal, tagIndex, noteById, linkMap.get(journal.id), 6)
            .map((r) => ({ ...r, note: noteById.get(r.noteId) }))
            .filter((r): r is typeof r & { note: ReadingNote } => Boolean(r.note) && noteDate(r.note!) < date)
            .slice(0, 3)
        : [],
    [journal, tagIndex, noteById, linkMap, date]
  );

  const snippetCls = "block text-[14px] leading-6 text-gray-800 dark:text-gray-100 line-clamp-2 break-words";

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-[15px] font-bold text-gray-800 dark:text-gray-100">🕰 과거의 나 만나기</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">{isToday ? "오늘과 같은 날" : `${dayLabel(date, today)} 기준`}</span>
      </div>

      {moments.map(({ label, day }) => (
        <article
          key={day.date}
          className="rounded-2xl p-4 bg-gradient-to-br from-[#EEF0FA] to-[#F4F1EA] dark:from-[#22263A] dark:to-[#1F2A22] border border-[#DCE0F2] dark:border-[#343B55]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#4A5A9A] dark:text-[#B5C2F2]">
              {isToday ? label : label.replace("오늘", "이날")}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400">{dayLabel(day.date, today)}</span>
          </div>

          {day.journal && (
            <button onClick={() => onOpenDay(day.date)} className="mt-2 w-full text-left">
              <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                📔 그날의 일기 {moodInfo(day.journal.mood) && <span aria-label={moodInfo(day.journal.mood)!.label}>{moodInfo(day.journal.mood)!.emoji}</span>}
              </span>
              {plainNoteText(day.journal.content).trim() && (
                <span className={`${snippetCls} mt-0.5`}>“{plainNoteText(day.journal.content)}”</span>
              )}
            </button>
          )}

          {day.reading.length > 0 && (
            <p className="mt-2 text-[13px] text-gray-700 dark:text-gray-300">
              📖 {day.reading.slice(0, 2).map((r) => `${r.title} ${r.pages}쪽`).join(" · ")}
              {day.reading.length > 2 && ` 외 ${day.reading.length - 2}권`}
            </p>
          )}
          {day.completed.map((b) => (
            <p key={b.id} className="mt-1 text-[13px] text-gray-700 dark:text-gray-300">🎉 「{b.title}」 완독</p>
          ))}

          {day.memos.slice(0, 2).map((m) => (
            <button key={m.id} onClick={() => onOpenNote(m.id)} className="mt-2 w-full text-left">
              <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">
                {noteIcon(m)} {noteOriginLabel(m, bookTitleById)}
              </span>
              <span className={snippetCls}>{plainNoteText(m.content)}</span>
            </button>
          ))}
          {day.memos.length > 2 && (
            <button
              onClick={() => onOpenDay(day.date)}
              className="mt-1 min-h-8 text-xs font-medium text-[#4A5A9A] dark:text-[#B5C2F2]"
            >
              메모 {day.memos.length - 2}개 더 ›
            </button>
          )}
        </article>
      ))}

      {fallback && (
        <button
          onClick={() => onOpenNote(fallback.id)}
          className="text-left rounded-2xl p-4 bg-gradient-to-br from-[#F3EBDD] to-[#EEF3EE] dark:from-[#2A2A1F] dark:to-[#1F2A1F] border border-[#E6D9C0] dark:border-[#3D4A30]"
        >
          <span className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#8A6420] dark:text-[#E0B868]">🌱 그때의 내 생각</span>
            <span className="text-xs text-gray-500 dark:text-gray-400">{daysBetween(noteDate(fallback), date)}일 전</span>
          </span>
          <span className="block mt-2 text-[15px] leading-7 text-gray-800 dark:text-gray-100 line-clamp-3 break-words">
            “{plainNoteText(fallback.content)}”
          </span>
          <span className="block mt-2 text-xs text-gray-500 dark:text-gray-400 truncate">
            {noteIcon(fallback)} {noteOriginLabel(fallback, bookTitleById)}
          </span>
        </button>
      )}

      {moments.length === 0 && !fallback && (
        <p className="rounded-2xl p-4 text-[13px] leading-6 text-gray-500 dark:text-gray-400 bg-white/60 dark:bg-white/5 text-center">
          기록이 쌓이면 일주일 전·한 달 전·1년 전<br />같은 날의 내가 여기 나타나요.
        </p>
      )}

      {related.length > 0 && (
        <div className="rounded-2xl p-4 bg-white dark:bg-[#242B24] shadow-sm">
          <p className="text-[13px] font-semibold text-gray-700 dark:text-gray-200">🔗 이어지는 예전 기록</p>
          <div className="mt-1.5 flex flex-col">
            {related.map(({ note, shared }) => (
              <button
                key={note.id}
                onClick={() => (note.source === "journal" && note.record_date ? onOpenDay(note.record_date) : onOpenNote(note.id))}
                className="py-2 text-left border-t first:border-t-0 border-[#F0ECE5] dark:border-white/5"
              >
                <span className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <span className="truncate">
                    {noteIcon(note)} {noteOriginLabel(note, bookTitleById)}
                  </span>
                  <span className="flex-shrink-0 text-[#8A6420] dark:text-[#E0B868]">#{shared[0]}</span>
                </span>
                <span className={snippetCls}>{plainNoteText(note.content) || "(기분만 남긴 날)"}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
