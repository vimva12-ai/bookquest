// 이 파일이 하는 일: 하루의 기록을 세로선으로 이어 보여 준다 — 일기 → 독서(책마다) → 완독 → 메모 → 칭호
// 일기 화면의 "이날의 기록"과 타임라인이 같이 쓴다. 메모는 MEMOS_PER_DAY개까지 먼저 보이고 나머지는 펼친다
"use client";

import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { emptyJournalText, moodInfo } from "@/lib/journal";
import { noteOriginLabel } from "@/lib/notes";
import type { TimelineDay, TimelineFilter } from "@/lib/record/timeline";
import { plainNoteText } from "@/lib/wikilinks";

const MEMOS_PER_DAY = 3;

const timeOf = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

interface Props {
  day: TimelineDay;
  filter?: TimelineFilter;
  hideJournal?: boolean; // 일기 화면에서는 바로 위에 일기가 있으므로 뺀다
  bookTitleById: Map<string, string>;
  onOpenDay: (date: string) => void;
  onOpenNote: (id: string) => void;
  onOpenBook: (bookId: string) => void;
}

export function DayEvents({ day, filter = "all", hideJournal, bookTitleById, onOpenDay, onOpenNote, onOpenBook }: Props) {
  const [allMemos, setAllMemos] = useState(false);
  const memos = allMemos ? day.memos : day.memos.slice(0, MEMOS_PER_DAY);
  const show = (kind: TimelineFilter) => filter === "all" || filter === kind;

  return (
    <div className="pt-1">
      {show("journal") && day.journal && !hideJournal && (
        <EventRow icon="record" title="일기" meta={moodInfo(day.journal.mood)?.label} onClick={() => onOpenDay(day.date)}>
          {plainNoteText(day.journal.content).trim() || emptyJournalText(day.journal)}
        </EventRow>
      )}
      {show("reading") &&
        day.reading.map((r) => {
          const bookId = r.bookId && bookTitleById.has(r.bookId) ? r.bookId : null; // 지운 책은 열 곳이 없다
          return (
            <EventRow
              key={r.bookId ?? "deleted"}
              icon="book"
              title={r.title}
              meta={`${r.pages.toLocaleString()}쪽`}
              onClick={bookId ? () => onOpenBook(bookId) : undefined}
            />
          );
        })}
      {show("reading") &&
        day.completed.map((b) => (
          <EventRow key={b.id} icon="trophy" title={`「${b.title}」 완독`} onClick={() => onOpenBook(b.id)} />
        ))}
      {show("memo") &&
        memos.map((m) => (
          <EventRow
            key={m.id}
            icon="notes"
            title={noteOriginLabel(m, bookTitleById)}
            meta={[m.photos?.length && `사진 ${m.photos.length}`, timeOf(m.created_at)].filter(Boolean).join(" · ")}
            onClick={() => onOpenNote(m.id)}
          >
            {plainNoteText(m.content)}
          </EventRow>
        ))}
      {show("memo") && day.memos.length > MEMOS_PER_DAY && (
        <EventRow
          title={
            <span className="text-accent">{allMemos ? "메모 접기" : `메모 ${day.memos.length - MEMOS_PER_DAY}개 더 보기`}</span>
          }
          onClick={() => setAllMemos((v) => !v)}
        />
      )}
      {filter === "all" &&
        day.titles.map((t) => <EventRow key={t.id} icon="adventure" title={`칭호 「${t.name}」 획득`} />)}
    </div>
  );
}

function EventRow({
  icon,
  title,
  meta,
  onClick,
  children,
}: {
  icon?: IconName; // 없으면 작은 동그라미
  title: ReactNode;
  meta?: ReactNode;
  onClick?: () => void;
  children?: ReactNode; // 본문 미리보기
}) {
  const body = (
    <>
      <span className="grid h-6 w-[23px] flex-none place-items-center self-start text-accent">
        {icon ? <Icon name={icon} size={19} /> : <span className="size-[7px] rounded-full border-2 border-bar" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2.5">
          <span className="line-clamp-2 min-w-0 font-semibold leading-6">{title}</span>
          {meta && <span className="flex-none text-[13px] text-muted">{meta}</span>}
        </span>
        {children && <span className="mt-1 line-clamp-2 text-[15px] leading-[1.65] text-muted">{children}</span>}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="bq-event">
      {body}
    </button>
  ) : (
    <div className="bq-event">{body}</div>
  );
}
