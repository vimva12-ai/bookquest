// 이 파일이 하는 일: 통계 탭의 "나의 독서 습관"(유형·습관 요약·요일 패턴·독서법 팁)과 "추천 도서" 카드
// 분석은 src/lib/reading/insights.ts에서 하고, 여기서는 보여 주기만 한다.
"use client";

import { useState } from "react";
import { GENRE_INFO } from "@/lib/game/stats";
import { DOW_MON_FIRST } from "@/lib/reading/periods";
import { pickBooks, type ReadingInsights } from "@/lib/reading/insights";

// StatsTab과 같은 카드 스타일
const CARD = "bg-white dark:bg-[#242B24] rounded-2xl p-4 border border-gray-100 dark:border-gray-800";
const TITLE = "font-bold text-gray-800 dark:text-gray-100 text-sm";
const ACCENT = "text-[#3D5A3E] dark:text-[#8FCB8B]";
const WEEKDAY_BAR_PX = 40;

// ─── 요일별 평균 미니 막대 (한 가지 색, 가장 많이 읽는 요일만 진하게 + 값 표시) ─
function WeekdayPattern({ avg, best }: { avg: number[]; best: number }) {
  const max = Math.max(...avg);
  return (
    <div className="mt-4">
      <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-1.5">요일별 하루 평균 · 최근 12주</p>
      <div className="flex items-end gap-1.5 h-14">
        {avg.map((v, i) => (
          <div
            key={DOW_MON_FIRST[i]}
            className="flex-1 flex flex-col items-center justify-end h-full"
            title={`${DOW_MON_FIRST[i]}요일 평균 ${v}p`}
          >
            {i === best && (
              <span className="text-[10px] font-semibold tabular-nums text-gray-700 dark:text-gray-200 mb-0.5">{v}p</span>
            )}
            {v > 0 ? (
              <div
                className="w-full max-w-[22px] rounded-t-[4px]"
                style={{
                  height: Math.max((v / max) * WEEKDAY_BAR_PX, 3),
                  backgroundColor: "var(--chart-bar)",
                  opacity: i === best ? 1 : 0.4,
                }}
              />
            ) : (
              <div className="w-full max-w-[22px] h-[2px] rounded-full bg-[#E6E1D9] dark:bg-white/10" />
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-1.5 mt-1">
        {DOW_MON_FIRST.map((d, i) => (
          <span
            key={d}
            className={`flex-1 text-center text-[10px] ${
              i === best ? `font-semibold ${ACCENT}` : "text-gray-500 dark:text-gray-400"
            }`}
          >
            {d}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── 나의 독서 습관 ────────────────────────────────────────
export function HabitCard({ insights }: { insights: ReadingInsights }) {
  const { type, facts, tips, methodBook, weekdayAvg, bestWeekday } = insights;
  return (
    <div className={CARD}>
      <h3 className={TITLE}>🧭 나의 독서 습관</h3>

      {/* 독서 유형 */}
      <div className="flex items-center gap-3 mt-3 p-3 rounded-xl bg-[#EEF3EE] dark:bg-[#3D5A3E]/20">
        <span className="text-3xl leading-none" aria-hidden="true">{type.emoji}</span>
        <div className="min-w-0">
          <p className={`text-[11px] font-semibold ${ACCENT}`}>독서 유형</p>
          <p className="font-bold text-gray-800 dark:text-gray-100">{type.name}</p>
          <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">{type.desc}</p>
        </div>
      </div>

      {/* 습관 요약 */}
      {facts.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {facts.map((f) => (
            <li key={f} className="flex gap-2 text-[13px] leading-snug text-gray-700 dark:text-gray-200">
              <span className="text-[#5B8C5A] dark:text-[#6BA368] shrink-0" aria-hidden="true">•</span>
              {f}
            </li>
          ))}
        </ul>
      )}

      {bestWeekday !== null && <WeekdayPattern avg={weekdayAvg} best={bestWeekday} />}

      {/* 추천 독서법 */}
      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-white/10">
        <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2.5">💡 이렇게 읽어 보세요</p>
        <ul className="flex flex-col gap-3">
          {tips.map((t) => (
            <li key={t.title} className="flex gap-2.5">
              <span className="text-base leading-5 shrink-0" aria-hidden="true">{t.icon}</span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-gray-800 dark:text-gray-100">{t.title}</p>
                <p className="text-xs leading-relaxed text-gray-600 dark:text-gray-300 mt-0.5">{t.body}</p>
              </div>
            </li>
          ))}
        </ul>
        {methodBook && (
          <div className="mt-3 flex gap-2.5 px-3 py-2.5 rounded-xl bg-[#F7F5F1] dark:bg-white/5">
            <span className="text-base leading-5 shrink-0" aria-hidden="true">📖</span>
            <div className="min-w-0 text-xs">
              <p className="text-gray-500 dark:text-gray-400">독서법 책 한 권</p>
              <p className="text-gray-800 dark:text-gray-100">
                <span className="font-semibold">『{methodBook.title}』</span> {methodBook.author}
              </p>
              <p className="text-gray-600 dark:text-gray-300 mt-0.5">{methodBook.note}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 추천 도서 ───────────────────────────────────────────
export function BookPicksCard({ insights }: { insights: ReadingInsights }) {
  const [rotation, setRotation] = useState(0);
  const picks = pickBooks(insights, rotation);
  if (picks.length === 0) return null;

  return (
    <div className={CARD}>
      <div className="flex items-center justify-between mb-3">
        <h3 className={TITLE}>📚 이런 책은 어때요?</h3>
        <button
          type="button"
          onClick={() => setRotation((r) => r + 1)}
          className={`text-[11px] font-medium ${ACCENT} hover:underline`}
        >
          다른 책 보기 ↻
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {picks.map((p) => (
          <li key={p.title} className="flex items-start gap-3 p-3 rounded-xl bg-[#F7F5F1] dark:bg-white/5">
            <span className="text-xl leading-6 shrink-0" aria-hidden="true">{GENRE_INFO[p.genre].icon}</span>
            <div className="min-w-0 flex-1">
              <p className={`text-[10px] font-semibold ${ACCENT}`}>{p.reason}</p>
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{p.title}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{p.author}</p>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">{p.note}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-2.5">서재에 이미 있는 책은 빼고 추천해요</p>
    </div>
  );
}
