// 이 파일이 하는 일: 통계의 "나의 독서 습관"(유형·습관 요약·요일 패턴·독서법)과 "이런 책은 어때요?"(추천 도서)
// 분석은 src/lib/reading/insights.ts에서 하고, 여기서는 보여 주기만 한다.
"use client";

import { useState } from "react";
import { MiniBars } from "@/components/record/MiniBars";
import { Icon } from "@/components/ui/Icon";
import { SectionHead } from "@/components/ui/kit";
import { DOW_MON_FIRST } from "@/lib/reading/periods";
import { pickBooks, type ReadingInsights } from "@/lib/reading/insights";

// ─── 나의 독서 습관 ────────────────────────────────────────
export function HabitSection({ insights }: { insights: ReadingInsights }) {
  const { type, facts, tips, methodBook, weekdayAvg, bestWeekday } = insights;
  return (
    <>
      <section className="border-t-2 border-ink pb-5">
        <SectionHead title="나의 독서 습관" />
        <p className="text-[13px] text-muted">독서 유형</p>
        <h3 className="mt-0.5 text-[20px] text-accent">{type.name}</h3>
        <p className="mt-1 leading-[1.75]">{type.desc}</p>
        {facts.length > 0 && (
          <ul className="mt-4 border-t border-hair">
            {facts.map((f) => (
              <li key={f} className="border-b border-hair py-2.5 last:border-b-0">
                {f}
              </li>
            ))}
          </ul>
        )}
      </section>

      {bestWeekday !== null && (
        <section className="border-t border-line pb-5">
          <SectionHead title="요일별 독서량">
            <span className="flex-none text-[13px] text-muted">하루 평균 · 최근 12주</span>
          </SectionHead>
          <MiniBars
            bars={weekdayAvg.map((v, i) => ({
              key: DOW_MON_FIRST[i],
              label: DOW_MON_FIRST[i],
              value: v,
              ariaLabel: `${DOW_MON_FIRST[i]}요일 평균 ${v}쪽`,
              on: i === bestWeekday,
            }))}
          />
        </section>
      )}

      <section className="border-t border-line">
        <SectionHead title="이렇게 읽어 보세요" />
        <ul>
          {tips.map((t) => (
            <li key={t.title} className="border-b border-hair pb-4 pt-3 first:pt-0 last:border-b-0">
              <h3 className="text-[17px]">{t.title}</h3>
              <p className="mt-1 leading-[1.75] text-muted">{t.body}</p>
            </li>
          ))}
        </ul>
        {methodBook && (
          <div className="flex items-start gap-3 border-t border-line py-4">
            <Icon name="book" size={22} className="mt-0.5 text-accent" />
            <div className="min-w-0">
              <p className="text-[13px] text-muted">독서법 책 한 권</p>
              <p className="mt-0.5">
                <span className="font-semibold">『{methodBook.title}』</span> {methodBook.author}
              </p>
              <p className="mt-0.5 text-[14px] text-muted">{methodBook.note}</p>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

// ─── 추천 도서 ───────────────────────────────────────────
export function BookPicksSection({ insights }: { insights: ReadingInsights }) {
  const [rotation, setRotation] = useState(0);
  const picks = pickBooks(insights, rotation);
  if (picks.length === 0) return null;

  return (
    <section className="border-t border-line pb-5">
      <SectionHead title="이런 책은 어때요?">
        <button type="button" onClick={() => setRotation((r) => r + 1)} className="bq-link flex-none">
          <Icon name="reset" size={16} />
          다른 책 보기
        </button>
      </SectionHead>
      <ul>
        {picks.map((p) => (
          <li key={p.title} className="border-b border-hair py-3 first:pt-0">
            <p className="text-[13px] text-accent">{p.reason}</p>
            <p className="mt-0.5 text-[17px] font-semibold">
              {p.title} <span className="text-[14px] font-normal text-muted">{p.author}</span>
            </p>
            <p className="mt-0.5 text-[14px] text-muted">{p.note}</p>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-[13px] text-muted">서재에 이미 있는 책은 빼고 추천해요</p>
    </section>
  );
}
