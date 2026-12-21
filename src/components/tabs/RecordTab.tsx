// 이 파일이 하는 일: 기록 탭 — 하루 기록(일기) · 통합 타임라인 · 주간 회고
// - [오늘] 날짜별 일기 쓰기(JournalEditor) + 과거의 나 만나기(PastMe)
// - [타임라인] 기분 달력 + 날짜별 일기·독서·메모·완독·칭호 (TimelineView). 날짜를 누르면 [오늘]에서 그날 일기를 연다
// - [회고] 한 주 숫자 요약 + AI 주간 회고 (WeeklyReviewView)
// 일기는 reading_notes(source='journal')라 메모와 같은 훅(useNoteGraph)으로 불러오고, 태그·[[링크]]·연결 지도를 그대로 쓴다.
// 독서 기록·책·칭호는 AppShell이 가진 것을 props로 받는다 (따로 조회하지 않음).
// 일기는 EXP·골드를 주지 않는다 (handleStatChange가 독서 스트릭 날짜를 바꾸기 때문 — 나중에 별도 보상으로)
"use client";

import { useEffect, useMemo, useState } from "react";
import { useNoteGraph } from "@/components/notes/useNoteGraph";
import { NoteDetailModal } from "@/components/notes/NoteDetailModal";
import { LinkPickerModal } from "@/components/notes/LinkPickerModal";
import { JournalEditor } from "@/components/record/JournalEditor";
import { PastMe } from "@/components/record/PastMe";
import { TimelineView } from "@/components/record/TimelineView";
import { WeeklyReviewView } from "@/components/record/WeeklyReviewView";
import { useToday } from "@/components/record/useToday";
import { buildTimeline } from "@/lib/record/timeline";
import type { Book, ReadingLog, UserTitle } from "@/types/database";

type Segment = "today" | "timeline" | "review";

const SEGMENTS: { id: Segment; label: string }[] = [
  { id: "today", label: "📔 하루 기록" },
  { id: "timeline", label: "🧭 타임라인" },
  { id: "review", label: "✨ 회고" },
];

interface Props {
  userId: string;
  books: Book[];
  logs: ReadingLog[];
  titles: UserTitle[];
}

export function RecordTab({ userId, books, logs, titles }: Props) {
  const { notes, linkMap, noteById, refIndex, tagIndex, taggingIds, autoTag, journalAi, setJournalAi, loading, reload, toggleLink } =
    useNoteGraph(userId);
  const today = useToday();
  const [segment, setSegment] = useState<Segment>("today");
  const [picked, setPicked] = useState<string | null>(null); // null = 오늘 (자정이 지나면 새 오늘을 따라간다)
  const date = picked && picked < today ? picked : today;
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pickerNoteId, setPickerNoteId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [savingAi, setSavingAi] = useState(false); // 일기 AI 설정 저장 중 (연달아 눌러 화면과 DB가 어긋나지 않게 잠근다)

  const bookTitleById = useMemo(() => new Map(books.map((b) => [b.id, b.title])), [books]);
  const days = useMemo(() => buildTimeline({ notes, logs, books, titles }), [notes, logs, books, titles]);
  const journal = days.get(date)?.journal ?? null;
  const pickerNote = pickerNoteId ? noteById.get(pickerNoteId) : undefined;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  function changeDate(d: string) {
    setPicked(d >= today ? null : d);
  }

  function openDay(d: string) {
    changeDate(d);
    setSegment("today");
    setDetailId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleToggleLink(targetId: string, currentlyLinked: boolean) {
    if (!pickerNoteId) return;
    const message = await toggleLink(pickerNoteId, targetId, currentlyLinked);
    if (message) setToast(message);
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-bold text-gray-800 dark:text-gray-100">📔 기록</h1>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">하루를 남기고, 지난 나를 다시 만나요</p>
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 bg-[#E9E5DD] dark:bg-[#1A1F1A] rounded-xl">
        {SEGMENTS.map((s) => (
          <button
            key={s.id}
            onClick={() => setSegment(s.id)}
            className={`py-2 rounded-lg text-xs font-medium transition-colors ${
              segment === s.id
                ? "bg-white dark:bg-[#242B24] text-[#3D5A3E] dark:text-[#6BA368] shadow-sm"
                : "text-gray-600 dark:text-gray-400"
            }`}
            aria-pressed={segment === s.id}
          >
            {s.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-gray-500 text-center py-8">불러오는 중…</p>
      ) : segment === "today" ? (
        <>
          <JournalEditor
            key={`${date}|${journal?.id ?? "new"}`}
            userId={userId}
            date={date}
            today={today}
            journal={journal}
            notes={notes}
            refIndex={refIndex}
            linkMap={linkMap}
            bookTitleById={bookTitleById}
            tagging={journal ? taggingIds.has(journal.id) : false}
            journalAi={journalAi}
            reload={reload}
            autoTag={autoTag}
            onChangeDate={changeDate}
            onToast={setToast}
          />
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
      ) : segment === "timeline" ? (
        <TimelineView days={days} today={today} bookTitleById={bookTitleById} onOpenDay={openDay} onOpenNote={setDetailId} />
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

      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-4 py-2 rounded-full shadow-lg w-max max-w-[calc(100vw-2rem)] text-center">
          {toast}
        </div>
      )}
    </div>
  );
}
