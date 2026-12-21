// 이 파일이 하는 일: 통합 타임라인 — 날짜별로 일기·독서 기록·메모·완독·칭호를 한 줄기로 모아 보여 준다
// - 맨 위 기분 달력(접기 가능): 그 달의 일기 기분 이모지, 기분 없이 쓴 날은 📔 점, 읽기만 한 날은 초록 점. 칸을 누르면 그날 기록으로
// - 필터 칩: 전체 / 일기 / 독서 / 메모. 기록 있는 날만 PAGE_DAYS일씩 "더 보기"로
"use client";

import { useMemo, useState } from "react";
import { addDaysStr, moodInfo, noteIcon, parseLocalDate, relativeDayLabel } from "@/lib/journal";
import { noteOriginLabel } from "@/lib/notes";
import { dayMatches, timelineDates, type TimelineDay, type TimelineFilter } from "@/lib/record/timeline";
import { plainNoteText } from "@/lib/wikilinks";

const PAGE_DAYS = 14;
const MEMOS_PER_DAY = 3; // 하루 카드에 먼저 보여 줄 메모 수 (나머지는 "더 보기")
const DOW_MON_FIRST = ["월", "화", "수", "목", "금", "토", "일"];

const FILTERS: { id: TimelineFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "journal", label: "📔 일기" },
  { id: "reading", label: "📖 독서" },
  { id: "memo", label: "📝 메모" },
];

interface Props {
  days: Map<string, TimelineDay>;
  today: string;
  bookTitleById: Map<string, string>;
  onOpenDay: (date: string) => void;
  onOpenNote: (id: string) => void;
}

export function TimelineView({ days, today, bookTitleById, onOpenDay, onOpenNote }: Props) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [shown, setShown] = useState(PAGE_DAYS);
  const dates = useMemo(() => timelineDates(days, filter, today), [days, filter, today]);

  const chipCls = (on: boolean) =>
    `shrink-0 min-h-9 px-3 rounded-full text-[13px] font-medium transition-colors ${
      on
        ? "bg-[#3D5A3E] text-white"
        : "bg-white dark:bg-[#242B24] text-gray-600 dark:text-gray-300 border border-[#E3DED5] dark:border-[#333D33]"
    }`;

  return (
    <div className="flex flex-col gap-3">
      <MoodCalendar days={days} today={today} onOpenDay={onOpenDay} />

      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-0.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => {
              setFilter(f.id);
              setShown(PAGE_DAYS);
            }}
            className={chipCls(filter === f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {dates.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8 leading-relaxed whitespace-pre-line">
          {filter === "all" ? "아직 기록이 없어요.\n오늘 탭에서 첫 기록을 남겨 보세요." : "이 종류의 기록이 아직 없어요."}
        </p>
      ) : (
        <ol className="relative flex flex-col gap-3 pl-5">
          {/* 세로 줄기 */}
          <span className="absolute left-[7px] top-2 bottom-2 w-px bg-[#DDD7CC] dark:bg-white/10" aria-hidden />
          {dates.slice(0, shown).map((date) => (
            <DayCard
              key={date}
              day={days.get(date)!}
              filter={filter}
              today={today}
              bookTitleById={bookTitleById}
              onOpenDay={onOpenDay}
              onOpenNote={onOpenNote}
            />
          ))}
        </ol>
      )}

      {dates.length > shown && (
        <button
          onClick={() => setShown((n) => n + PAGE_DAYS)}
          className="self-center min-h-10 px-4 rounded-xl text-[13px] font-medium text-[#3D5A3E] dark:text-[#6BA368] bg-white dark:bg-[#242B24] border border-[#E3DED5] dark:border-[#333D33]"
        >
          지난 기록 더 보기 ({dates.length - shown}일)
        </button>
      )}
    </div>
  );
}

function DayCard({
  day,
  filter,
  today,
  bookTitleById,
  onOpenDay,
  onOpenNote,
}: {
  day: TimelineDay;
  filter: TimelineFilter;
  today: string;
  bookTitleById: Map<string, string>;
  onOpenDay: (date: string) => void;
  onOpenNote: (id: string) => void;
}) {
  const mood = moodInfo(day.journal?.mood);
  const [allMemos, setAllMemos] = useState(false);
  const memos = allMemos ? day.memos : day.memos.slice(0, MEMOS_PER_DAY);
  const show = (kind: TimelineFilter) => filter === "all" || filter === kind;
  const rowCls = "w-full text-left flex gap-2 py-1.5";
  return (
    <li className="relative">
      <span
        className="absolute -left-5 top-4 w-[15px] h-[15px] rounded-full border-2 border-[#F5F2ED] dark:border-[#1A1F1A]"
        style={{ background: mood?.color ?? (day.journal ? "#8E9BD6" : day.pages > 0 ? "#5B8C5A" : "#C9C2B6") }}
        aria-hidden
      />
      <article className="bg-white dark:bg-[#242B24] rounded-2xl px-4 py-3 shadow-sm">
        <button onClick={() => onOpenDay(day.date)} className="w-full flex items-center justify-between gap-2 text-left">
          <span className="text-[14px] font-bold text-gray-800 dark:text-gray-100">{relativeDayLabel(day.date, today)}</span>
          <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            {mood && <span className="text-base leading-none" aria-label={mood.label}>{mood.emoji}</span>}
            {day.pages > 0 && <span>{day.pages}쪽</span>}
            <span aria-hidden>›</span>
          </span>
        </button>

        <div className="mt-1 flex flex-col">
          {show("journal") && day.journal && (
            <button onClick={() => onOpenDay(day.date)} className={rowCls}>
              <span aria-hidden>📔</span>
              <span className="min-w-0 text-[14px] leading-6 text-gray-800 dark:text-gray-100 line-clamp-2 break-words">
                {plainNoteText(day.journal.content).trim() || <span className="text-gray-500">기분만 남긴 날</span>}
              </span>
            </button>
          )}
          {show("reading") && day.reading.length > 0 && (
            <p className={`${rowCls} text-[13px] text-gray-700 dark:text-gray-300`}>
              <span aria-hidden>📖</span>
              <span className="min-w-0">{day.reading.map((r) => `${r.title} ${r.pages}쪽`).join(" · ")}</span>
            </p>
          )}
          {show("reading") &&
            day.completed.map((b) => (
              <p key={b.id} className={`${rowCls} text-[13px] font-medium text-[#8A6420] dark:text-[#E0B868]`}>
                <span aria-hidden>🎉</span>
                <span className="min-w-0">「{b.title}」 완독</span>
              </p>
            ))}
          {show("memo") &&
            memos.map((m) => (
              <button key={m.id} onClick={() => onOpenNote(m.id)} className={rowCls}>
                <span aria-hidden>{noteIcon(m)}</span>
                <span className="min-w-0">
                  <span className="block text-[14px] leading-6 text-gray-800 dark:text-gray-100 line-clamp-2 break-words">
                    {plainNoteText(m.content)}
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{noteOriginLabel(m, bookTitleById)}</span>
                </span>
              </button>
            ))}
          {show("memo") && day.memos.length > MEMOS_PER_DAY && (
            <button
              onClick={() => setAllMemos((v) => !v)}
              className="self-start min-h-8 pl-7 text-xs font-medium text-[#3D5A3E] dark:text-[#6BA368]"
            >
              {allMemos ? "메모 접기" : `메모 ${day.memos.length - MEMOS_PER_DAY}개 더 보기`}
            </button>
          )}
          {filter === "all" &&
            day.titles.map((t) => (
              <p key={t.id} className={`${rowCls} text-[13px] text-gray-700 dark:text-gray-300`}>
                <span aria-hidden>🏅</span>
                <span className="min-w-0">
                  칭호 {t.icon} {t.name} 획득
                </span>
              </p>
            ))}
        </div>
      </article>
    </li>
  );
}

function MoodCalendar({ days, today, onOpenDay }: { days: Map<string, TimelineDay>; today: string; onOpenDay: (date: string) => void }) {
  const [open, setOpen] = useState(true);
  const [month, setMonth] = useState(today.slice(0, 7)); // "YYYY-MM"
  const thisMonth = today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);

  const cells = useMemo(() => {
    const first = `${month}-01`;
    const lead = (parseLocalDate(first).getDay() + 6) % 7; // 월요일 시작
    const count = new Date(y, m, 0).getDate();
    const list: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 0; d < count; d++) list.push(addDaysStr(first, d));
    return list;
  }, [month, y, m]);

  const moodCount = cells.filter((d) => d && days.get(d)?.journal).length;
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const navBtn =
    "w-9 h-9 rounded-full flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30";

  return (
    <section className="bg-white dark:bg-[#242B24] rounded-2xl px-3 py-3 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center">
          <button onClick={() => shiftMonth(-1)} className={navBtn} aria-label="이전 달">
            ‹
          </button>
          <span className="min-w-[88px] text-center text-[14px] font-bold text-gray-800 dark:text-gray-100">
            {y}년 {m}월
          </span>
          <button onClick={() => shiftMonth(1)} disabled={month >= thisMonth} className={navBtn} aria-label="다음 달">
            ›
          </button>
        </div>
        <button
          onClick={() => setOpen((v) => !v)}
          className="min-h-9 px-2.5 rounded-lg text-xs font-medium text-gray-500 dark:text-gray-400 hover:bg-black/5 dark:hover:bg-white/10"
          aria-expanded={open}
        >
          {open ? "접기" : `기분 달력 · ${moodCount}일`}
        </button>
      </div>

      {open && (
        <>
          <div className="mt-1 grid grid-cols-7 text-center text-[11px] text-gray-500 dark:text-gray-400">
            {DOW_MON_FIRST.map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((date, i) => {
              if (!date) return <span key={`blank-${i}`} />;
              const day = days.get(date);
              const mood = moodInfo(day?.journal?.mood);
              const future = date > today;
              const hasAny = day && dayMatches(day, "all");
              return (
                <button
                  key={date}
                  disabled={future}
                  onClick={() => onOpenDay(date)}
                  aria-label={`${Number(date.slice(8))}일${mood ? ` 기분 ${mood.label}` : day?.journal ? " 일기 있음" : ""}`}
                  className={`aspect-square rounded-lg flex flex-col items-center justify-center text-[11px] leading-none transition-colors ${
                    future ? "opacity-30" : "hover:bg-black/[0.04] dark:hover:bg-white/5"
                  } ${date === today ? "ring-1 ring-[#3D5A3E] dark:ring-[#6BA368]" : ""}`}
                  style={mood ? { background: `${mood.color}2E` } : undefined}
                >
                  {mood ? (
                    <>
                      <span className="text-[16px] leading-none">{mood.emoji}</span>
                      <span className="mt-0.5 text-[9px] text-gray-600 dark:text-gray-300">{Number(date.slice(8))}</span>
                    </>
                  ) : (
                    <>
                      <span className={hasAny ? "text-gray-700 dark:text-gray-200" : "text-gray-400 dark:text-gray-500"}>
                        {Number(date.slice(8))}
                      </span>
                      {day?.journal ? (
                        <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#8E9BD6]" aria-hidden />
                      ) : day && day.pages > 0 ? (
                        <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#5B8C5A]" aria-hidden />
                      ) : hasAny ? (
                        <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#C9C2B6]" aria-hidden />
                      ) : null}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
