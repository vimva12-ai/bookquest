// 이 파일이 하는 일: 통계의 [책] — 완독 권수·평균 완독일, 장르 분포(전체/선택 기간), 추천 도서, 월별 완독 목록
"use client";

import { useState } from "react";
import { BookPicksSection } from "@/components/tabs/ReadingInsights";
import { Icon } from "@/components/ui/Icon";
import { Cover, Empty, SectionHead, Segment, Track } from "@/components/ui/kit";
import { toLocalDateStr } from "@/lib/date";
import { GENRE_INFO } from "@/lib/game/stats";
import type { ReadingInsights } from "@/lib/reading/insights";
import { inRange, type PeriodView } from "@/lib/reading/periods";
import type { Book, Genre, ReadingLog } from "@/types/database";

type GenreScope = "all" | "period";

const DAY_MS = 86_400_000;

interface Props {
  books: Book[];
  logs: ReadingLog[];
  view: PeriodView; // 독서량에서 보고 있는 기간 (장르 분포의 "선택 기간")
  insights: ReadingInsights;
  onOpenBook?: (bookId: string) => void;
  onAddBook?: () => void;
}

export function StatsBooks({ books, logs, view, insights, onOpenBook, onAddBook }: Props) {
  const completed = books.filter((b) => b.status === "complete");
  // 평균 완독 기간 (추가일 → 완독일)
  const dated = completed.filter((b) => b.completed_at && b.created_at);
  const avgDays =
    dated.length > 0
      ? Math.round(
          dated.reduce((sum, b) => sum + (new Date(b.completed_at!).getTime() - new Date(b.created_at).getTime()) / DAY_MS, 0) /
            dated.length
        )
      : null;

  return (
    <div>
      <section className="pb-5">
        <p className="text-[14px] text-muted">지금까지 완독</p>
        <div className="flex items-end justify-between gap-3">
          <p className="bq-big">
            {completed.length}
            <i>권</i>
          </p>
          <p className="flex-none pb-2 text-right text-[13px] text-muted">
            한 권에 평균
            <span className="block text-[17px] font-semibold text-ink">{avgDays !== null ? `${avgDays}일` : "–"}</span>
          </p>
        </div>
      </section>

      <GenreShare logs={logs} view={view} />
      <BookPicksSection insights={insights} />
      <CompletedByMonth books={completed} onOpenBook={onOpenBook} onAddBook={books.length === 0 ? onAddBook : undefined} />
    </div>
  );
}

// ─── 장르 분포 (많이 읽은 순) ─────────────────────────────
function GenreShare({ logs, view }: { logs: ReadingLog[]; view: PeriodView }) {
  const [scope, setScope] = useState<GenreScope>("all");
  const inScope = scope === "all" ? logs : logs.filter((l) => inRange(l.date, view.chartRange));
  const rows = (Object.entries(GENRE_INFO) as Array<[Genre, (typeof GENRE_INFO)[Genre]]>)
    .map(([key, info]) => ({
      key,
      label: info.label,
      stat: info.stat,
      color: info.color,
      pages: inScope.filter((l) => l.genre === key).reduce((s, l) => s + l.pages_read, 0),
    }))
    .filter((g) => g.pages > 0)
    .sort((a, b) => b.pages - a.pages);
  const total = rows.reduce((s, g) => s + g.pages, 0);

  return (
    <section className="border-t-2 border-ink pb-5">
      <SectionHead title="장르 분포" />
      <Segment
        options={[
          { id: "all", label: "전체" },
          { id: "period", label: "선택 기간" },
        ]}
        value={scope}
        onChange={setScope}
        label="장르 분포 범위"
      />
      <p className="mt-3 text-[14px] text-muted">
        {scope === "all" ? "지금까지" : `독서량에서 고른 기간 · ${view.chartLabel}`}
        {total > 0 && ` · ${total.toLocaleString()}쪽`}
      </p>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-muted">{scope === "all" ? "아직 기록이 없어요" : "이 기간엔 기록이 없어요"}</p>
      ) : (
        <ul className="mt-1">
          {rows.map((g) => {
            const percent = Math.round((g.pages / total) * 100);
            return (
              <li key={g.key} className="border-b border-hair py-3 last:border-b-0">
                <div className="flex items-baseline justify-between gap-2.5">
                  <span className="min-w-0">
                    <span className="font-semibold">{g.label}</span>
                    <span className="ml-1.5 text-[13px] text-muted">{g.stat}</span>
                  </span>
                  <span className="flex-none text-[14px] text-muted">
                    <span className="text-[15px] font-semibold text-ink">{percent}%</span> · {g.pages.toLocaleString()}쪽
                  </span>
                </div>
                <Track percent={percent} color={g.color} className="mt-2" />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ─── 월별 완독 목록 (완독 시각을 로컬 날짜로 바꿔 월을 구한다) ─
function CompletedByMonth({ books, onOpenBook, onAddBook }: {
  books: Book[]; onOpenBook?: (bookId: string) => void; onAddBook?: () => void;
}) {
  const byMonth = new Map<string, Book[]>();
  for (const b of books) {
    if (!b.completed_at) continue;
    const month = toLocalDateStr(new Date(b.completed_at)).slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), b]);
  }
  const months = [...byMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, list]) => ({
      month,
      label: `${month.slice(0, 4)}년 ${parseInt(month.slice(5))}월`,
      books: [...list].sort((a, b) => b.completed_at!.localeCompare(a.completed_at!)),
    }));
  // 처음에는 가장 최근 달이 펼쳐져 있다 (undefined = 아직 안 눌렀음, null = 모두 접음)
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const openMonth = picked === undefined ? months[0]?.month : picked;

  return (
    <section className="border-t border-line">
      <SectionHead title="월별 완독" />
      {months.length === 0 ? (
        <Empty action={onAddBook ? "서재 열기" : undefined} onAction={onAddBook}>
          다 읽은 책이 생기면 달마다 모아 보여 드릴게요.
        </Empty>
      ) : (
        months.map((group) => {
          const open = openMonth === group.month;
          return (
            <div key={group.month} className="border-t border-hair">
              <button
                type="button"
                onClick={() => setPicked(open ? null : group.month)}
                aria-expanded={open}
                className="flex min-h-[52px] w-full items-center justify-between gap-2.5 text-left"
              >
                <span className="font-semibold">{group.label}</span>
                <span className="flex flex-none items-center gap-2 text-[14px] text-muted">
                  {group.books.length}권
                  <Icon name="down" size={16} className={open ? "rotate-180" : ""} />
                </span>
              </button>
              {open && (
                <ul className="pb-2">
                  {group.books.map((book) => (
                    <li key={book.id} className="border-t border-hair">
                      <CompletedRow book={book} onClick={onOpenBook ? () => onOpenBook(book.id) : undefined} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}

function CompletedRow({ book, onClick }: { book: Book; onClick?: () => void }) {
  const done = new Date(book.completed_at!);
  const body = (
    <>
      <Cover url={book.cover_url} width={34} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-semibold">{book.title}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">
          {[book.author, GENRE_INFO[book.genre].label, `${book.total_pages.toLocaleString()}쪽`].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="flex-none text-[13px] text-muted">
        {done.getMonth() + 1}월 {done.getDate()}일
      </span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="bq-item">
      {body}
    </button>
  ) : (
    <div className="bq-item">{body}</div>
  );
}
