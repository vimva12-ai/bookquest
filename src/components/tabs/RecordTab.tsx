// 이 파일이 하는 일: 기록 화면 — [일기 · 타임라인 · 주간 회고 · 통계]
// - [일기] 날짜별 일기 읽기·쓰기(JournalEditor) + 이날의 기록(DayEvents) + 과거의 나 만나기(PastMe)
// - [타임라인] 날짜별 일기·독서·메모·완독·칭호 + 접어 둔 기분 달력 (TimelineView). 날짜를 누르면 [일기]에서 그날을 연다
// - [주간 회고] 한 주 숫자 요약 + AI 주간 회고 (WeeklyReviewView)
// - [통계] StatsTab — Recharts가 무거워서 이 화면을 처음 열 때 따로 불러온다
// 어느 화면(view)·어느 날짜(date)를 보고 있는지는 AppShell이 들고 있다 (뒤로 가기로 돌아와도 그대로이게).
// 일기는 reading_notes(source='journal')라 메모와 같은 훅(useNoteGraph)으로 불러오고, 태그·[[링크]]·연결 지도를 그대로 쓴다.
// 독서 기록·책·칭호는 AppShell이 가진 것을 props로 받는다 (따로 조회하지 않음. 통계만 직접 조회한다)
// 일기는 EXP·골드를 주지 않는다 (handleStatChange가 독서 스트릭 날짜를 바꾸기 때문 — 나중에 별도 보상으로)
"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { flushSync } from "react-dom";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { dayHeading, StepNav } from "@/components/record/DateNav";
import { DateSheet } from "@/components/record/DateSheet";
import { DayEvents } from "@/components/record/DayEvents";
import { JournalEditor } from "@/components/record/JournalEditor";
import { PastMe } from "@/components/record/PastMe";
import { TimelineView } from "@/components/record/TimelineView";
import { WeeklyReviewView } from "@/components/record/WeeklyReviewView";
import { Icon } from "@/components/ui/Icon";
import { Empty, MoreLink, ScreenHeader, SectionHead, Tabs, Toast, type Option } from "@/components/ui/kit";
import { addDaysStr } from "@/lib/journal";
import { buildTimeline } from "@/lib/record/timeline";
import type { Book, ReadingLog, UserTitle } from "@/types/database";

export type RecordView = "journal" | "timeline" | "review" | "stats";

const VIEWS: readonly Option<RecordView>[] = [
  { id: "journal", label: "일기" },
  { id: "timeline", label: "타임라인" },
  { id: "review", label: "주간 회고" },
  { id: "stats", label: "통계" },
];

const StatsTab = dynamic(() => import("@/components/tabs/StatsTab").then((m) => m.StatsTab), { loading: Loading });

function Loading() {
  return <p className="py-16 text-center text-muted">불러오는 중…</p>;
}

interface Props {
  userId: string;
  books: Book[];
  logs: ReadingLog[];
  titles: UserTitle[];
  today: string;
  view: RecordView;
  onViewChange: (view: RecordView) => void;
  date: string | null; // 일기에서 볼 날짜 (null = 오늘 — 자정이 지나면 새 오늘을 따라간다)
  onDateChange: (date: string | null) => void;
  onOpenBook: (bookId: string) => void;
  onBack?: () => void; // 있으면 제목 앞에 뒤로 버튼 (오늘 화면에서 통계로 바로 온 경우)
  onAddBook?: () => void;
  onMemoChange?: () => void; // 여기서 책 메모의 체크를 바꾸면 오늘·책 상세의 메모도 맞춘다
  active?: boolean; // 지금 보이는 화면인지. 책 상세에 갔다가 돌아오면 그사이 쓴 메모를 다시 읽는다
}

export function RecordTab({
  userId, books, logs, titles, today, view, onViewChange, date: picked, onDateChange, onOpenBook, onBack, onAddBook, onMemoChange, active = true,
}: Props) {
  const { notes, linkMap, noteById, refIndex, tagIndex, taggingIds, autoTag, journalAi, setJournalAi, loading, failed, reload, linkRefs, toggleLink, toggleCheck } =
    useNoteGraph(userId);
  const date = picked && picked < today ? picked : today;
  const [dateOpen, setDateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pickerNoteId, setPickerNoteId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [savingAi, setSavingAi] = useState(false); // 일기 AI 설정 저장 중 (연달아 눌러 화면과 DB가 어긋나지 않게 잠근다)

  const bookTitleById = useMemo(() => new Map(books.map((b) => [b.id, b.title])), [books]);
  const days = useMemo(() => buildTimeline({ notes, logs, books, titles }), [notes, logs, books, titles]);
  const day = days.get(date);
  const journal = day?.journal ?? null;
  const hasEvents = Boolean(day && (day.reading.length || day.completed.length || day.memos.length || day.titles.length));
  const pickerNote = pickerNoteId ? noteById.get(pickerNoteId) : undefined;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) void reload();
    wasActive.current = active;
  }, [active, reload]);

  const latestViewChange = useRef(onViewChange);
  useLayoutEffect(() => {
    latestViewChange.current = onViewChange;
  });

  function changeDate(d: string) {
    onDateChange(d >= today ? null : d);
  }

  // 다른 화면에서 그날 일기로 — 날짜와 화면을 함께 바꾼다.
  // 부모는 "지금 값 + 바뀐 것 하나"로 저장하므로 연달아 부르면 뒤의 것이 앞의 날짜를 되돌린다
  // → 날짜를 먼저 반영하고, 그 뒤에 새로 받은 함수로 화면을 바꾼다
  function openDay(d: string) {
    flushSync(() => {
      changeDate(d);
      setDetailId(null);
      setDateOpen(false);
    });
    latestViewChange.current("journal");
    window.scrollTo(0, 0);
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerNoteId) return;
    const message = await toggleLink(pickerNoteId, targetId, currentlyLinked);
    if (message) setToast(message);
  }

  async function handleCheck(noteId: string, line: number, text: string, done: boolean) {
    const message = await checkNote(noteId, line, text, done);
    if (message) setToast(message);
  }
  const checkNote: typeof toggleCheck = async (noteId, ...item) => {
    const message = await toggleCheck(noteId, ...item);
    if (!message && noteById.get(noteId)?.source === "book") onMemoChange?.();
    return message;
  };

  return (
    <div>
      <ScreenHeader title="기록" onBack={onBack}>
        <button type="button" onClick={() => setDateOpen(true)} aria-label="날짜 고르기" className="bq-icon -mr-2.5">
          <Icon name="calendar" />
        </button>
      </ScreenHeader>
      <Tabs options={VIEWS} value={view} onChange={onViewChange} label="기록 화면" />

      {view === "stats" ? (
        <StatsTab
          userId={userId}
          today={today}
          logsVersion={logs}
          booksVersion={books}
          onOpenBook={onOpenBook}
          onOpenRecordDate={openDay}
          onAddBook={onAddBook}
        />
      ) : loading ? (
        <Loading />
      ) : failed ? (
        <Empty action="다시 불러오기" onAction={() => void reload()}>
          기록을 불러오지 못했어요
        </Empty>
      ) : view === "journal" ? (
        <>
          <div className="py-2.5">
            <StepNav
              prevLabel="전날"
              nextLabel="다음 날"
              onPrev={() => changeDate(addDaysStr(date, -1))}
              onNext={() => changeDate(addDaysStr(date, 1))}
              nextDisabled={date === today}
            >
              <button
                type="button"
                onClick={() => setDateOpen(true)}
                className="flex min-h-11 max-w-full items-center gap-1.5 px-2 font-semibold"
              >
                <span className="min-w-0">{dayHeading(date, today)}</span>
                <Icon name="down" size={16} />
              </button>
            </StepNav>
            {date !== today && (
              <button type="button" onClick={() => changeDate(today)} className="bq-link mx-auto flex justify-center text-accent">
                오늘로 돌아가기
              </button>
            )}
          </div>

          <JournalEditor
            key={`${date}|${journal?.id ?? "new"}`}
            userId={userId}
            date={date}
            today={today}
            journal={journal}
            notes={notes}
            refIndex={refIndex}
            linkRefs={linkRefs}
            bookTitleById={bookTitleById}
            tagging={journal ? taggingIds.has(journal.id) : false}
            journalAi={journalAi}
            reload={reload}
            autoTag={autoTag}
            onOpenNote={setDetailId}
            onCheck={handleCheck}
            onToast={setToast}
          />

          <section className="mt-6 border-t border-line">
            <SectionHead title="이날의 기록">
              {day && day.pages > 0 && (
                <MoreLink onClick={() => onViewChange("stats")} label={`${day.pages}쪽, 독서 통계 보기`}>
                  {day.pages.toLocaleString()}쪽
                </MoreLink>
              )}
            </SectionHead>
            {day && hasEvents ? (
              <DayEvents
                key={date}
                day={day}
                hideJournal
                bookTitleById={bookTitleById}
                onOpenDay={openDay}
                onOpenNote={setDetailId}
                onOpenBook={onOpenBook}
              />
            ) : (
              <p className="pb-5 leading-[1.75] text-muted">
                {date === today ? "오늘 읽은 책과 메모가 여기에 모여요." : "이날은 독서·메모 기록이 없어요."}
              </p>
            )}
          </section>

          <PastMe
            date={date}
            today={today}
            days={days}
            notes={notes}
            journal={journal}
            tagIndex={tagIndex}
            noteById={noteById}
            linkMap={linkMap}
            bookTitleById={bookTitleById}
            onOpenDay={openDay}
            onOpenNote={setDetailId}
          />
        </>
      ) : view === "timeline" ? (
        <TimelineView
          days={days}
          today={today}
          bookTitleById={bookTitleById}
          onOpenDay={openDay}
          onOpenNote={setDetailId}
          onOpenBook={onOpenBook}
        />
      ) : (
        <WeeklyReviewView
          userId={userId}
          today={today}
          notes={notes}
          logs={logs}
          books={books}
          bookTitleById={bookTitleById}
          journalAi={journalAi}
          journalAiSaving={savingAi}
          onChangeJournalAi={async (on) => {
            if (savingAi) return;
            setSavingAi(true);
            const ok = await setJournalAi(on);
            setSavingAi(false);
            if (!ok) setToast("설정을 저장하지 못했어요");
          }}
          onOpenDay={openDay}
        />
      )}

      {dateOpen && <DateSheet days={days} today={today} date={date} onPick={openDay} onClose={() => setDateOpen(false)} />}

      {detailId && (
        <NoteDetailModal
          key={detailId}
          noteId={detailId}
          notes={notes}
          linkMap={linkMap}
          noteById={noteById}
          refIndex={refIndex}
          bookTitleById={bookTitleById}
          tagIndex={tagIndex}
          onLink={setPickerNoteId}
          onCheck={checkNote}
          onOpenDay={openDay}
          onClose={() => setDetailId(null)}
        />
      )}

      {pickerNote && (
        <LinkPickerModal
          sourceNote={pickerNote}
          notes={notes}
          bookTitleById={bookTitleById}
          linkedIds={linkMap.get(pickerNote.id) ?? new Set()}
          onToggle={handleToggleLink}
          onClose={() => setPickerNoteId(null)}
        />
      )}

      {toast && <Toast z={90}>{toast}</Toast>}
    </div>
  );
}
