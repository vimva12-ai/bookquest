// 이 파일이 하는 일: 성장 가이드 창 — 능력치가 오르는 방법과 경험치·골드 보상 (숫자는 게임 로직 상수에서 그대로 가져온다)
"use client";

import { Sheet, Track } from "@/components/ui/kit";
import {
  EXP_BONUS_COMPLETE,
  EXP_PER_PAGE,
  GOLD_BONUS_COMPLETE,
  GOLD_BONUS_FAST_COMPLETE,
  GOLD_PER_PAGE,
  getExpRequiredForLevel,
} from "@/lib/game/exp";
import { GENRE_INFO, PAGES_PER_STAT } from "@/lib/game/stats";
import type { Genre, UserStats } from "@/types/database";
import { num } from "./gear";

const REWARDS = [
  ["1쪽 읽기", `+${EXP_PER_PAGE} EXP · +${GOLD_PER_PAGE} G`],
  ["완독", `+${EXP_BONUS_COMPLETE} EXP · +${GOLD_BONUS_COMPLETE} G 더`],
  ["내 평균보다 빠른 완독", `+${GOLD_BONUS_FAST_COMPLETE} G 더`],
] as const;

const PACE = 40; // 예시로 드는 하루 쪽수
const daysToLevel10 = Math.ceil(getExpRequiredForLevel(10) / (PACE * EXP_PER_PAGE));

export function GuideSheet({ stats, exp, onClose }: { stats: UserStats; exp: number; onClose: () => void }) {
  const genres = Object.entries(GENRE_INFO) as [Genre, (typeof GENRE_INFO)[Genre]][];
  // 막대 끝은 50, 그보다 높은 능력치가 있으면 그 값 — 네 막대를 서로 견줄 수 있게 기준을 같이 쓴다
  const barMax = Math.max(50, ...genres.map(([key]) => stats[key]));

  return (
    <Sheet title="성장 가이드" onClose={onClose}>
      <section className="border-t-2 border-ink pt-4">
        <h3 className="text-[17px]">능력치</h3>
        <p className="mt-1 text-[13px] text-muted">분야마다 {PAGES_PER_STAT}쪽을 읽을 때마다 1씩 올라요</p>
        <ul className="mt-2">
          {genres.map(([key, info]) => (
            <li key={key} className="border-b border-hair py-3 last:border-b-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <b>{info.stat}</b>
                  <span className="ml-2 text-[13px] text-muted">{info.label} · {info.sublabel}</span>
                </span>
                <b className="flex-none text-[17px]">{num(stats[key])}</b>
              </div>
              <Track percent={(stats[key] / barMax) * 100} color={info.color} className="mt-2" />
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-2 border-t border-line pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-[17px]">경험치와 골드</h3>
          <span className="text-[13px] text-muted">지금까지 모은 {num(exp)} EXP</span>
        </div>
        <dl className="mt-1">
          {REWARDS.map(([when, what]) => (
            <div key={when} className="flex min-h-12 items-center justify-between gap-3 border-b border-hair py-2 last:border-b-0">
              <dt className="min-w-0">{when}</dt>
              <dd className="flex-none font-semibold text-gold">{what}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 leading-[1.75] text-muted">
          하루 {PACE}쪽씩 읽으면 Lv. 10까지 {daysToLevel10}일쯤 걸려요. 모은 골드로 상점에서 장비를 사면 캐릭터 모습이 바뀌어요.
        </p>
      </section>
    </Sheet>
  );
}
