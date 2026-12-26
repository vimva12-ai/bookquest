// 이 파일이 하는 일: 과거의 나 만나기 — 고른 날짜의 n년 전·한 달 전·일주일 전 같은 날 기록을 보여 준다
// - 그날 일기(기분), 독서 기록, 메모, 완독을 한 묶음으로. 일기를 누르면 그날로 이동, 메모를 누르면 메모 상세
// - 그런 날이 하나도 없으면 14일 넘은 일기·메모 하나를 날짜 시드로 골라 보여 준다 (같은 날엔 같은 기록)
// - 고른 날 일기에 태그가 있으면 "이어지는 예전 기록": 같은 태그를 가진 예전 일기·메모
"use client";

import { useMemo, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SectionHead } from "@/components/ui/kit";
import { MoodFace } from "@/components/record/MoodFace";
import { dayLabel, emptyJournalText, moodInfo, noteDate } from "@/lib/journal";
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

const QUOTE = "line-clamp-3 text-[16px] leading-[1.75]";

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

  return (
    <>
      <section className="border-t border-line pb-3">
        <SectionHead title="과거의 나 만나기">
          {!isToday && <span className="flex-none text-[13px] text-muted">{dayLabel(date, today)} 기준</span>}
        </SectionHead>

        {moments.map(({ label, day }) => {
          const mood = moodInfo(day.journal?.mood);
          const text = day.journal ? plainNoteText(day.journal.content).trim() : "";
          return (
            <article key={day.date} className="border-b border-hair pb-4 last:border-b-0">
              <button
                type="button"
                onClick={() => onOpenDay(day.date)}
                className="flex min-h-12 w-full items-center justify-between gap-2.5 text-left"
              >
                <h3 className="text-[17px]">{isToday ? label : label.replace("오늘", "이날")}</h3>
                <span className="flex flex-none items-center gap-1 text-[13px] text-muted">
                  {dayLabel(day.date, today)}
                  <Icon name="right" size={16} />
                </span>
              </button>

              {day.journal && (
                <button type="button" onClick={() => onOpenDay(day.date)} className="flex min-h-11 w-full items-start gap-2.5 py-1 text-left">
                  <span className="mt-0.5 flex-none text-accent">
                    {mood ? <MoodFace mood={mood.value} size={24} /> : <Icon name="record" size={20} />}
                  </span>
                  <span className={`min-w-0 ${QUOTE}`}>
                    {mood && <span className="sr-only">기분 {mood.label}. </span>}
                    {text ? `“${text}”` : emptyJournalText(day.journal)}
                  </span>
                </button>
              )}

              {day.reading.length > 0 && (
                <Line icon="book">
                  {day.reading.slice(0, 2).map((r) => `${r.title} ${r.pages}쪽`).join(" · ")}
                  {day.reading.length > 2 && ` 외 ${day.reading.length - 2}권`}
                </Line>
              )}
              {day.completed.map((b) => (
                <Line key={b.id} icon="trophy">
                  「{b.title}」 완독
                </Line>
              ))}
              {day.titles.map((t) => (
                <Line key={t.id} icon="adventure">
                  칭호 「{t.name}」 획득
                </Line>
              ))}

              {day.memos.slice(0, 2).map((m) => (
                <button key={m.id} type="button" onClick={() => onOpenNote(m.id)} className="flex min-h-11 w-full items-start gap-2.5 py-1 text-left">
                  <Icon name="notes" size={20} className="mt-1 text-accent" />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] text-muted">{noteOriginLabel(m, bookTitleById)}</span>
                    <span className={QUOTE}>{plainNoteText(m.content)}</span>
                  </span>
                </button>
              ))}
              {day.memos.length > 2 && (
                <button type="button" onClick={() => onOpenDay(day.date)} className="bq-link pl-[30px]">
                  메모 {day.memos.length - 2}개 더 보기
                  <Icon name="right" size={16} />
                </button>
              )}
            </article>
          );
        })}

        {fallback && (
          <button type="button" onClick={() => onOpenNote(fallback.id)} className="block w-full pb-4 text-left">
            <span className="flex items-baseline justify-between gap-2.5 text-[13px] text-muted">
              <span>그때의 내 생각</span>
              <span className="flex-none">{daysBetween(noteDate(fallback), date)}일 전</span>
            </span>
            <span className={`mt-1.5 ${QUOTE}`}>“{plainNoteText(fallback.content)}”</span>
            <span className="mt-1.5 block truncate text-[13px] text-muted">{noteOriginLabel(fallback, bookTitleById)}</span>
          </button>
        )}

        {moments.length === 0 && !fallback && (
          <p className="pb-4 leading-[1.75] text-muted">
            기록이 쌓이면 일주일 전, 한 달 전, 1년 전 같은 날의 내가 여기 나타나요.
          </p>
        )}
      </section>

      {related.length > 0 && (
        <section className="border-t border-line pb-3">
          <SectionHead title="이어지는 예전 기록" />
          {related.map(({ note, shared }) => (
            <button
              key={note.id}
              type="button"
              onClick={() => (note.source === "journal" && note.record_date ? onOpenDay(note.record_date) : onOpenNote(note.id))}
              className="block w-full border-b border-hair py-3 text-left last:border-b-0"
            >
              <span className="flex items-baseline justify-between gap-2.5 text-[13px]">
                <span className="min-w-0 truncate text-muted">{noteOriginLabel(note, bookTitleById)}</span>
                <span className="flex-none text-accent">#{shared[0]}</span>
              </span>
              <span className="mt-1 line-clamp-2 text-[16px] leading-[1.75]">
                {plainNoteText(note.content).trim() || emptyJournalText(note)}
              </span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}

function Line({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 py-1 text-[15px]">
      <Icon name={icon} size={20} className="mt-px text-accent" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
