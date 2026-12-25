// 이 파일이 하는 일: 쪽수 입력 창 — "몇 쪽까지 읽으셨나요?" (쪽 또는 %). 오늘·서재·책 상세에서 같이 쓴다
// 미리보기의 보상은 실제 저장과 같은 함수(readingReward)로 계산한다
"use client";

import { useState } from "react";
import { Segment, Sheet } from "@/components/ui/kit";
import { GENRE_INFO, PAGES_PER_STAT } from "@/lib/game/stats";
import { readingReward, targetText, type RecordedReading, type RecordResult } from "@/lib/reading/progress";
import type { Book, ReadingLog } from "@/types/database";
import { useSingleRun } from "@/lib/single-run";

type Unit = "page" | "percent";

interface Props {
  book: Book;
  books: Book[];
  logs: ReadingLog[];
  logsComplete: boolean; // 전부 받았을 때만 "능력치 +1"을 미리 보여 준다
  today: string;
  onClose: () => void;
  onSave: (bookId: string, toPage: number, targetDate: string | null) => Promise<RecordResult>;
  onRecorded: (result: RecordedReading) => void;
}

/** 입력한 %를 쪽으로 (반올림). 100%를 적었을 때만 마지막 쪽이 된다 — 99.8%가 완독으로 저장되지 않게 */
function percentToPage(percent: number, total: number): number {
  const page = Math.round((total * percent) / 100);
  return percent < 100 ? Math.min(page, total - 1) : page;
}

export function ReadingLogSheet({ book, books, logs, logsComplete, today, onClose, onSave, onRecorded }: Props) {
  const [unit, setUnit] = useState<Unit>("page");
  const [text, setText] = useState("");
  const [targetDate, setTargetDate] = useState(book.target_date ?? "");
  const [saving, setSaving] = useState(false);
  const once = useSingleRun();
  const [error, setError] = useState("");

  const total = book.total_pages;
  const value = Number(text);
  const typed = text.trim() !== "" && Number.isFinite(value);
  const inRange = typed && value > 0 && value <= (unit === "page" ? total : 100) && (unit === "percent" || Number.isInteger(value));
  const toPage = !inRange ? 0 : unit === "page" ? value : percentToPage(value, total);
  const reward = readingReward(book, toPage, books);
  const valid = inRange && reward.pages > 0;

  const info = GENRE_INFO[book.genre];
  const genrePages = logsComplete ? logs.reduce((sum, l) => sum + (l.genre === book.genre ? l.pages_read : 0), 0) : null;
  const statGain =
    genrePages === null ? 0 : Math.floor((genrePages + reward.pages) / PAGES_PER_STAT) - Math.floor(genrePages / PAGES_PER_STAT);
  const left = total - (valid ? toPage : book.read_pages);

  function switchUnit(next: Unit) {
    if (next === unit) return;
    setText(!inRange ? "" : next === "percent" ? String(Math.round((toPage / total) * 1000) / 10) : String(toPage));
    setUnit(next);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (valid) void once(save);
  }

  async function save() {
    if (targetDate && targetDate < today && targetDate !== book.target_date) {
      setError("완독 목표일은 오늘부터 고를 수 있어요.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await onSave(book.id, toPage, targetDate || null);
      if (result.ok) {
        onRecorded(result);
        return; // 창이 닫힌다
      }
      setError(result.message);
    } catch {
      setError("저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    }
    setSaving(false);
  }

  return (
    <Sheet title={book.title} onClose={onClose} busy={saving}>
      {/* noValidate: 이미 지난 목표일이 남아 있는 책도 기록할 수 있게, 브라우저 대신 아래 save()에서 확인한다 */}
      <form onSubmit={handleSubmit} noValidate>
        <p className="text-[13px] text-muted">
          지난번에는 {book.read_pages}쪽까지 읽었어요 · 총 {total}쪽
        </p>
        <label htmlFor="reading-position" className="mt-5 block text-[23px] font-semibold leading-[1.3] tracking-[-0.055em]">
          {unit === "page" ? "몇 쪽까지 읽으셨나요?" : "몇 %까지 읽으셨나요?"}
        </label>
        <div className="mt-4 flex items-center gap-2.5 border-b-2 border-accent">
          <input
            id="reading-position"
            autoFocus
            type="text"
            inputMode={unit === "page" ? "numeric" : "decimal"}
            autoComplete="off"
            maxLength={6}
            value={text}
            disabled={saving}
            placeholder={unit === "page" ? "쪽수 입력" : "퍼센트 입력"}
            onChange={(e) => setText(e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))}
            aria-describedby="reading-preview"
            className="min-h-[68px] w-full min-w-0 flex-1 bg-transparent text-[52px] font-semibold leading-none tracking-[-0.04em] outline-none placeholder:text-[24px] placeholder:font-medium placeholder:text-muted"
          />
          <Segment
            label="입력 단위"
            value={unit}
            onChange={switchUnit}
            options={[
              { id: "page", label: "쪽" },
              { id: "percent", label: "%" },
            ]}
          />
        </div>

        <div id="reading-preview" aria-live="polite" className="min-h-[84px] py-3.5 leading-[1.8]">
          {valid ? (
            <>
              <b className="text-accent">
                {reward.pages}쪽 더 읽었어요{reward.completes ? " · 완독!" : unit === "percent" ? ` · ${toPage}쪽까지` : ""}
              </b>
              <p className="font-semibold leading-[1.8]">
                +{reward.exp} EXP&ensp;+{reward.gold} G{statGain > 0 && <>&ensp;{info.stat} +{statGain}</>}
              </p>
              {reward.fastDays !== null && <p className="text-[13px] text-muted">평소보다 {Math.max(1, reward.fastDays)}일 빠른 완독 보너스가 들어 있어요</p>}
            </>
          ) : typed ? (
            <p className="text-muted">
              {unit === "page"
                ? `${Math.min(book.read_pages + 1, total)}쪽부터 ${total}쪽 사이로 적어 주세요`
                : `${Math.floor((book.read_pages / total) * 100)}%보다 크고 100% 이하로 적어 주세요`}
            </p>
          ) : (
            <p className="text-muted">{unit === "page" ? "마지막으로 읽은 쪽을 입력해 주세요" : "지금 읽고 있는 위치를 %로 입력해 주세요"}</p>
          )}
        </div>

        <div className="border-t border-line py-2">
          <label className="flex min-h-[52px] items-center justify-between gap-2.5 text-sm font-semibold">
            완독 목표일
            <input
              type="date"
              value={targetDate}
              min={today}
              disabled={saving}
              onChange={(e) => setTargetDate(e.target.value)}
              className="bq-input !w-[164px] font-normal"
            />
          </label>
          {targetDate && left > 0 && <p className="pb-1 text-[13px] text-muted">{targetText(targetDate, left, today)}</p>}
        </div>

        {error && <p role="alert" className="mb-2 text-danger">{error}</p>}
        <button type="submit" disabled={!valid || saving} className="bq-btn mt-2 w-full">
          {saving ? "저장하고 있어요…" : valid ? `${reward.pages}쪽 기록하${reward.completes ? "고 완독하기" : "기"}` : "기록하기"}
        </button>
      </form>
    </Sheet>
  );
}
