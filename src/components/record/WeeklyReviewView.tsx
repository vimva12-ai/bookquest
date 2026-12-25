// 이 파일이 하는 일: 주간 회고 — 한 주(월~일) 쪽수·요일 막대·숫자 요약·기분 흐름 + AI가 쓴 회고 (만들기 버튼을 눌렀을 때만 AI를 부른다)
// - 숫자 요약은 화면에서 바로 계산 (AI·비용 없음, buildWeekFacts)
// - AI 회고는 /api/review/weekly가 만들어 weekly_reviews에 저장 → 다시 볼 때는 DB에서 읽기만 한다
// - 같은 주 다시 만들기는 30분 뒤부터, 하루 6번까지 (서버가 확인).
// - "일기 본문도 보내기"는 계정 설정(users.journal_ai)이라 다른 기기에도 똑같이 적용된다. 끄면 기분·숫자만 보낸다.
//   무엇을 보내는지 먼저 알고 누르도록 만들기 버튼보다 위에 둔다
"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { toLocalDateStr } from "@/lib/date";
import { addDaysStr, moodInfo, noteDate, parseLocalDate, weekLabel, weekStartOf } from "@/lib/journal";
import { DOW_MON_FIRST } from "@/lib/reading/periods";
import { buildWeekFacts, hasEnoughForReview, weekDates } from "@/lib/record/weekly";
import { StepNav } from "@/components/record/DateNav";
import { MiniBars } from "@/components/record/MiniBars";
import { MoodFace } from "@/components/record/MoodFace";
import { StatRow } from "@/components/record/StatRow";
import { SectionHead } from "@/components/ui/kit";
import type { Book, ReadingLog, ReadingNote, WeeklyReview } from "@/types/database";

const COOLDOWN_MS = 30 * 60_000;

/** 같은 주를 다시 만들 수 있을 때까지 남은 분 (0이면 지금 가능). 버튼을 누를 때만 부른다 */
function cooldownLeftMin(updatedAt: string): number {
  const left = COOLDOWN_MS - (Date.now() - Date.parse(updatedAt));
  return left > 0 ? Math.ceil(left / 60_000) : 0;
}

interface Props {
  userId: string;
  today: string;
  notes: ReadingNote[];
  logs: ReadingLog[];
  books: Book[];
  bookTitleById: Map<string, string>;
  journalAi: boolean; // 일기 본문을 AI에 보낼지 (계정 설정)
  journalAiSaving: boolean; // 설정 저장 중이면 체크박스를 잠근다
  onChangeJournalAi: (on: boolean) => void;
  onOpenDay: (date: string) => void;
}

export function WeeklyReviewView({ userId, today, notes, logs, books, bookTitleById, journalAi, journalAiSaving, onChangeJournalAi, onOpenDay }: Props) {
  const thisWeek = weekStartOf(today);
  const [picked, setPicked] = useState<string | null>(null); // null = 이번 주
  const weekStart = picked && picked < thisWeek ? picked : thisWeek;
  const [reviews, setReviews] = useState<Map<string, WeeklyReview>>(() => new Map());
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 저장된 회고 전부 (주마다 1행이라 작다)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: err } = await getSupabaseBrowserClient().from("weekly_reviews").select("*").eq("user_id", userId);
      if (cancelled) return;
      if (err) {
        setLoadError(err.code === "42P01" || err.code === "PGRST205" ? "DB 업데이트가 필요해요 (supabase-migration-journal.sql)" : "");
        return;
      }
      setReviews(new Map(((data ?? []) as WeeklyReview[]).map((r) => [r.week_start, r])));
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // 가장 오래된 기록이 있는 주 (그보다 앞으로는 못 간다). 기록을 지워도 저장된 회고가 있는 주까지는 갈 수 있다
  const firstWeek = useMemo(() => {
    let first = today;
    for (const n of notes) first = noteDate(n) < first ? noteDate(n) : first;
    for (const l of logs) if (l.date && l.date < first) first = l.date;
    for (const w of reviews.keys()) if (w < first) first = w;
    return weekStartOf(first);
  }, [notes, logs, reviews, today]);

  const facts = useMemo(
    () =>
      buildWeekFacts({
        weekStart,
        journals: notes
          .filter((n) => n.source === "journal" && n.record_date)
          .map((n) => ({ record_date: n.record_date!, mood: n.mood ?? null, content: n.content, tags: n.tags })),
        memos: notes.filter((n) => n.source !== "journal"),
        logs,
        completed: books
          .filter((b) => b.status === "complete" && b.completed_at)
          .map((b) => ({ title: b.title, completed_at: b.completed_at! })),
        bookTitleById,
        localDate: (iso) => toLocalDateStr(new Date(iso)),
      }),
    [weekStart, notes, logs, books, bookTitleById]
  );

  const review = reviews.get(weekStart) ?? null;
  const enough = hasEnoughForReview(facts);
  const isCurrent = weekStart === thisWeek;
  const dates = weekDates(weekStart);
  const pagesOn = (d: string) => logs.reduce((sum, l) => (l.date === d && l.pages_read > 0 ? sum + l.pages_read : sum), 0);

  function move(delta: number) {
    const next = addDaysStr(weekStart, delta * 7);
    setPicked(next >= thisWeek ? null : next);
    setError("");
  }

  async function generate() {
    if (busy) return;
    const waitMin = review ? cooldownLeftMin(review.updated_at) : 0;
    if (waitMin > 0) {
      setError(`같은 주 회고는 ${waitMin}분 뒤에 다시 만들 수 있어요`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/review/weekly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          weekStart,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          includeJournal: journalAi,
        }),
      });
      const body = (await res.json().catch(() => null)) as { review?: WeeklyReview; error?: string } | null;
      if (!res.ok || !body?.review) {
        setError(body?.error ?? "회고를 만들지 못했어요. 잠시 뒤 다시 해 주세요");
        return;
      }
      const saved = body.review;
      setReviews((prev) => new Map(prev).set(saved.week_start, saved));
    } catch {
      setError("인터넷 연결을 확인해 주세요");
    } finally {
      setBusy(false);
    }
  }

  const name = isCurrent ? "이번 주" : weekStart === addDaysStr(thisWeek, -7) ? "지난주" : null;
  const range = weekLabel(weekStart, today);

  return (
    <div>
      {/* 주 이동 */}
      <div className="py-2.5">
        <StepNav
          prevLabel="이전 주"
          nextLabel="다음 주"
          onPrev={() => move(-1)}
          onNext={() => move(1)}
          prevDisabled={weekStart <= firstWeek}
          nextDisabled={isCurrent}
        >
          <p className="font-semibold">{name ?? range}</p>
          {name && (
            <p className="text-[13px] text-muted">
              {range}
              {isCurrent && " · 진행 중"}
            </p>
          )}
        </StepNav>
        {!isCurrent && (
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              setError("");
            }}
            className="bq-link mx-auto flex justify-center text-accent"
          >
            이번 주로 돌아가기
          </button>
        )}
      </div>

      {/* 쪽수 + 요일 막대 */}
      <section className="border-t-2 border-ink pt-5">
        <p className="text-[14px] text-muted">{isCurrent ? "이번 주에 읽었어요" : "이 주에 읽었어요"}</p>
        <p className="bq-big">
          {facts.pages.toLocaleString()}
          <i>쪽</i>
        </p>
        <div className="mt-4">
          <MiniBars
            height={76}
            bars={dates.map((d, i) => {
              const pages = pagesOn(d);
              return {
                key: d,
                label: DOW_MON_FIRST[i],
                value: pages,
                ariaLabel: `${DOW_MON_FIRST[i]}요일 ${pages}쪽, 그날 기록 보기`,
                on: d === today,
                future: d > today,
                onClick: () => onOpenDay(d),
              };
            })}
          />
        </div>
        <StatRow
          className="mt-5"
          items={[
            { label: "읽은 날", value: facts.readingDays, unit: "일" },
            { label: "완독", value: facts.completed.length, unit: "권" },
            { label: "일기", value: facts.journalDays, unit: "일" },
            { label: "메모", value: facts.memoCount, unit: "개" },
          ]}
        />
        {facts.books.length > 0 && (
          <p className="mt-3 leading-[1.75]">
            {facts.books.slice(0, 3).map((b) => `${b.title} ${b.pages.toLocaleString()}쪽`).join(" · ")}
            {facts.books.length > 3 && ` 외 ${facts.books.length - 3}권`}
          </p>
        )}
        {facts.completed.length > 0 && (
          <p className="mt-1 leading-[1.75]">완독 {facts.completed.map((t) => `「${t}」`).join(" ")}</p>
        )}
        {facts.topTags.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-3 text-[14px] leading-[1.75] text-accent">
            {facts.topTags.map((t) => (
              <span key={t}>#{t}</span>
            ))}
          </p>
        )}
      </section>

      {/* 기분 흐름 */}
      <section className="mt-6 border-t border-line pb-4">
        <SectionHead title="기분 흐름">
          {facts.moodAvg !== null && <span className="flex-none text-[14px] text-muted">평균 {facts.moodAvg} / 5</span>}
        </SectionHead>
        <div className="grid grid-cols-7">
          {dates.map((d, i) => {
            const mood = moodInfo(facts.moods[i]);
            return (
              <button
                key={d}
                type="button"
                disabled={d > today}
                onClick={() => onOpenDay(d)}
                aria-label={`${DOW_MON_FIRST[i]}요일 ${mood ? `기분 ${mood.label}` : "기분 없음"}, 그날 기록 보기`}
                className="flex min-h-[62px] flex-col items-center justify-center gap-1 text-[13px] text-muted disabled:opacity-35"
              >
                {mood ? (
                  <span className="text-ink">
                    <MoodFace mood={mood.value} size={28} />
                  </span>
                ) : (
                  <span aria-hidden="true" className="grid size-7 place-items-center">
                    <span className="h-px w-3 bg-bar" />
                  </span>
                )}
                <span className={d === today ? "font-semibold text-accent" : ""}>{DOW_MON_FIRST[i]}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* AI 회고 */}
      <section className="border-t-2 border-ink">
        <SectionHead title="AI 주간 회고">
          {review && (
            <span className="flex-none text-[13px] text-muted">
              {(() => {
                const d = new Date(review.updated_at);
                return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} 작성`;
              })()}
            </span>
          )}
        </SectionHead>

        {review ? (
          <div className="flex flex-col gap-4 text-[16px] leading-[1.75]">
            <p>{review.content.summary}</p>
            {review.content.highlights.length > 0 && (
              <ul className="border-t border-hair">
                {review.content.highlights.map((h, i) => (
                  <li key={i} className="flex gap-1 border-b border-hair py-1.5">
                    {h.date ? (
                      <button
                        type="button"
                        onClick={() => onOpenDay(h.date!)}
                        aria-label={`${h.date} 기록 보기`}
                        className="-ml-2 flex size-11 flex-none items-center justify-center text-[14px] font-semibold text-accent underline decoration-1 underline-offset-4"
                      >
                        {DOW_MON_FIRST[(parseLocalDate(h.date).getDay() + 6) % 7]}
                      </button>
                    ) : (
                      <span aria-hidden="true" className="-ml-2 grid size-11 flex-none place-items-center">
                        <span className="size-[7px] rounded-full border-2 border-bar" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1 py-2">{h.text}</span>
                  </li>
                ))}
              </ul>
            )}
            {review.content.moodTrend && (
              <div>
                <h3 className="text-[14px] text-muted">기분의 변화</h3>
                <p>{review.content.moodTrend}</p>
              </div>
            )}
            {review.content.suggestion && (
              <div>
                <h3 className="text-[14px] text-muted">다음 주 작은 제안</h3>
                <p>{review.content.suggestion}</p>
              </div>
            )}
            {review.content.keywords.length > 0 && (
              <p className="flex flex-wrap gap-x-3 text-[14px] text-muted">
                {review.content.keywords.map((k) => (
                  <span key={k}>{k}</span>
                ))}
              </p>
            )}
          </div>
        ) : (
          <p className="leading-[1.75] text-muted">
            {enough
              ? "이 주의 일기·메모·독서 기록을 읽고 AI가 짧은 회고를 써 줘요."
              : "일기나 메모, 독서 기록이 두 개 이상 쌓이면 회고를 만들 수 있어요."}
          </p>
        )}

        {loadError ? (
          <p className="mt-4 text-danger">{loadError}</p>
        ) : (
          <>
            <label className="mt-5 flex cursor-pointer items-start gap-3 border-y border-line py-4">
              <input
                type="checkbox"
                checked={journalAi}
                disabled={journalAiSaving}
                onChange={(e) => onChangeJournalAi(e.target.checked)}
                className="mt-0.5 size-5 flex-none"
              />
              <span className="min-w-0">
                <span className="block font-semibold">일기 본문도 AI에 보내기</span>
                <span className="mt-1 block text-[13px] leading-[1.65] text-muted">
                  일기 자동 태그에도 똑같이 적용돼요. 끄면 회고에 일기 본문은 빼고 기분만 보내며, 일기에 태그를 붙이지 않아요.
                  메모와 책 제목은 그대로 보내요. 내 계정의
                  모든 기기에 적용돼요.
                </span>
                <span className="mt-1 block text-[13px] leading-[1.65] text-muted">
                  기록은 Cloudflare AI로 보내져 회고·태그를 만드는 데만 쓰이고, AI 학습에는 쓰이지 않아요. 무료 한도 안에서만
                  동작해요.
                </span>
              </span>
            </label>

            {!review && !enough && isCurrent ? (
              <button type="button" onClick={() => onOpenDay(today)} className="bq-outline mt-4 w-full">
                오늘 일기 쓰기
              </button>
            ) : (
              <button
                type="button"
                onClick={generate}
                disabled={busy || !enough}
                className={`${review ? "bq-outline" : "bq-btn"} mt-4 w-full`}
              >
                {busy ? "회고를 쓰는 중이에요… (최대 1분)" : review ? "다시 만들기" : "회고 만들기"}
              </button>
            )}
            {error && (
              <p role="status" className="mt-2 text-[14px]">
                {error}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
