// 이 파일이 하는 일: 주간 회고 — 한 주(월~일) 숫자 요약 + AI가 쓴 회고 (만들기 버튼을 눌렀을 때만 AI를 부른다)
// - 숫자 요약은 화면에서 바로 계산 (AI·비용 없음, buildWeekFacts)
// - AI 회고는 /api/review/weekly가 만들어 weekly_reviews에 저장 → 다시 볼 때는 DB에서 읽기만 한다
// - 같은 주 다시 만들기는 30분 뒤부터, 하루 6번까지 (서버가 확인).
// - "일기 본문도 보내기"는 계정 설정(users.journal_ai)이라 다른 기기에도 똑같이 적용된다. 끄면 기분·숫자만 보낸다
"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { toLocalDateStr } from "@/lib/date";
import { addDaysStr, moodInfo, noteDate, parseLocalDate, weekLabel, weekStartOf } from "@/lib/journal";
import { buildWeekFacts, hasEnoughForReview, weekDates } from "@/lib/record/weekly";
import type { Book, ReadingLog, ReadingNote, WeeklyReview } from "@/types/database";

const COOLDOWN_MS = 30 * 60_000;
const DOW_MON_FIRST = ["월", "화", "수", "목", "금", "토", "일"];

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

  const navBtn =
    "w-10 h-10 rounded-full flex items-center justify-center text-lg text-gray-600 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent";
  const stat = (icon: string, value: string, label: string) => (
    <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#1A1F1A] px-3 py-2.5">
      <p className="text-[15px] font-bold text-gray-800 dark:text-gray-100">
        {icon} {value}
      </p>
      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{label}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* 주 이동 */}
      <div className="flex items-center justify-between bg-white dark:bg-[#242B24] rounded-2xl px-1.5 py-1.5 shadow-sm">
        <button onClick={() => move(-1)} disabled={weekStart <= firstWeek} className={navBtn} aria-label="지난주">
          ‹
        </button>
        <div className="text-center">
          <p className="text-[15px] font-bold text-gray-800 dark:text-gray-100">
            {isCurrent ? "이번 주" : weekStart === addDaysStr(thisWeek, -7) ? "지난주" : weekLabel(weekStart, today)}
          </p>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {weekLabel(weekStart, today)}
            {isCurrent && " · 진행 중"}
          </p>
        </div>
        <button onClick={() => move(1)} disabled={isCurrent} className={navBtn} aria-label="다음 주">
          ›
        </button>
      </div>

      {/* 숫자 요약 */}
      <section className="bg-white dark:bg-[#242B24] rounded-2xl p-4 shadow-sm">
        <h2 className="text-[14px] font-bold text-gray-800 dark:text-gray-100">📊 이 주의 기록</h2>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {stat("📖", `${facts.pages}쪽`, `${facts.readingDays}일 읽음`)}
          {stat("🎉", `${facts.completed.length}권`, "완독")}
          {stat("📔", `${facts.journalDays}일`, "일기 쓴 날")}
          {stat("📝", `${facts.memoCount}개`, "메모")}
        </div>

        <p className="mt-3.5 text-[12px] font-medium text-gray-600 dark:text-gray-300">
          기분 흐름{facts.moodAvg !== null && <span className="text-gray-500 dark:text-gray-400 font-normal"> · 평균 {facts.moodAvg}</span>}
        </p>
        <div className="mt-1.5 grid grid-cols-7 gap-1">
          {dates.map((d, i) => {
            const mood = moodInfo(facts.moods[i]);
            const future = d > today;
            return (
              <button
                key={d}
                disabled={future}
                onClick={() => onOpenDay(d)}
                className={`h-14 rounded-xl flex flex-col items-center justify-center gap-1 ${future ? "opacity-35" : "hover:bg-black/[0.04] dark:hover:bg-white/5"}`}
                style={mood ? { background: `${mood.color}2E` } : undefined}
                aria-label={`${DOW_MON_FIRST[i]}요일${mood ? ` 기분 ${mood.label}` : ""}`}
              >
                <span className="text-[17px] leading-none">{mood ? mood.emoji : <span className="text-gray-300 dark:text-gray-600">·</span>}</span>
                <span className={`text-[11px] ${d === today ? "font-bold text-[#3D5A3E] dark:text-[#6BA368]" : "text-gray-500 dark:text-gray-400"}`}>
                  {DOW_MON_FIRST[i]}
                </span>
              </button>
            );
          })}
        </div>

        {facts.books.length > 0 && (
          <p className="mt-3 text-[13px] text-gray-700 dark:text-gray-300">
            📚 {facts.books.slice(0, 3).map((b) => `${b.title} ${b.pages}쪽`).join(" · ")}
            {facts.books.length > 3 && ` 외 ${facts.books.length - 3}권`}
          </p>
        )}
        {facts.topTags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {facts.topTags.map((t) => (
              <span key={t} className="text-xs px-2.5 py-1 rounded-full bg-[#C4933F]/12 text-[#8A6420] dark:bg-[#C4933F]/20 dark:text-[#E0B868]">
                #{t}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* AI 회고 */}
      <section className="rounded-2xl p-4 bg-gradient-to-br from-[#EEF0FA] to-[#F7F3EA] dark:from-[#22263A] dark:to-[#1F2A22] border border-[#DCE0F2] dark:border-[#343B55]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-[#3E4C88] dark:text-[#C3CDF5]">✨ AI 주간 회고</h2>
          {review && (
            <span className="text-[11px] text-gray-500 dark:text-gray-400">
              {(() => {
                const d = new Date(review.updated_at);
                return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} 작성`;
              })()}
            </span>
          )}
        </div>

        {review ? (
          <div className="mt-2.5 flex flex-col gap-3">
            <p className="text-[15px] leading-7 text-gray-800 dark:text-gray-100">{review.content.summary}</p>
            {review.content.highlights.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {review.content.highlights.map((h, i) => (
                  <li key={i} className="flex gap-2 text-[14px] leading-6 text-gray-700 dark:text-gray-200">
                    <span className="flex-shrink-0 text-[#6B7BC0] dark:text-[#A9B8F0]">✦</span>
                    <span>
                      {h.date && (
                        <button
                          onClick={() => onOpenDay(h.date!)}
                          className="mr-1 text-xs font-medium text-[#4A5A9A] dark:text-[#B5C2F2] underline-offset-2 hover:underline"
                        >
                          {DOW_MON_FIRST[(parseLocalDate(h.date).getDay() + 6) % 7]}
                        </button>
                      )}
                      {h.text}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {review.content.moodTrend && (
              <p className="text-[13px] leading-6 text-gray-700 dark:text-gray-300">💭 {review.content.moodTrend}</p>
            )}
            {review.content.keywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {review.content.keywords.map((k) => (
                  <span key={k} className="text-xs px-2.5 py-1 rounded-full bg-white/70 dark:bg-white/10 text-[#3E4C88] dark:text-[#C3CDF5]">
                    {k}
                  </span>
                ))}
              </div>
            )}
            {review.content.suggestion && (
              <p className="rounded-xl bg-white/70 dark:bg-white/5 px-3 py-2.5 text-[13px] leading-6 text-gray-800 dark:text-gray-100">
                <span className="font-semibold">🌱 작은 제안</span>
                <span className="block">{review.content.suggestion}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2 text-[13px] leading-6 text-gray-600 dark:text-gray-300">
            {enough
              ? "이 주의 일기·메모·독서 기록을 읽고 AI가 짧은 회고를 써 줘요."
              : "이 주 기록이 아직 적어요. 일기나 메모, 독서 기록이 두 개 이상 쌓이면 만들 수 있어요."}
          </p>
        )}

        {loadError ? (
          <p className="mt-3 text-[13px] text-[#B85C4A] dark:text-[#E08A78]">{loadError}</p>
        ) : (
          <>
            <button
              onClick={generate}
              disabled={busy || !enough}
              className="mt-3 w-full min-h-11 rounded-xl text-[14px] font-semibold text-white bg-[#4A5A9A] hover:bg-[#3E4C88] dark:bg-[#5C6CB0] dark:hover:bg-[#6B7BC0] disabled:opacity-40"
            >
              {busy ? "회고를 쓰는 중이에요… (최대 1분)" : review ? "다시 만들기" : "✨ 회고 만들기"}
            </button>
            {error && <p className="mt-2 text-[13px] text-[#B85C4A] dark:text-[#E08A78]">{error}</p>}
            <label className="mt-3 flex items-start gap-2 text-[12px] leading-5 text-gray-600 dark:text-gray-400 cursor-pointer">
              <input
                type="checkbox"
                checked={journalAi}
                disabled={journalAiSaving}
                onChange={(e) => onChangeJournalAi(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#4A5A9A]"
              />
              <span>
                일기 본문도 AI에 보내기 (자동 태그 포함). 끄면 회고에는 기분과 숫자만 보내고 일기에 태그를 붙이지 않아요. 내 계정의
                모든 기기에 똑같이 적용돼요.
                <span className="block text-gray-500 dark:text-gray-500">
                  기록은 Cloudflare AI로 보내져 회고·태그를 만드는 데만 쓰이고, AI 학습에는 쓰이지 않아요. 무료 한도 안에서만 동작해요.
                </span>
              </span>
            </label>
          </>
        )}
      </section>
    </div>
  );
}
