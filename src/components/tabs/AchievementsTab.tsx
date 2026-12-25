// 이 파일이 하는 일: 업적 화면 — 달성률, 진행 중(달성에 가까운 순)과 달성한 업적 목록
// 보상 문구(achievement.reward)는 보여 주지 않는다: 실제로 지급되지 않는다
"use client";

import { useState } from "react";
import { achievementProgress, type AchievementProgress } from "@/components/adventure/achievement-progress";
import { num } from "@/components/adventure/gear";
import { Icon } from "@/components/ui/Icon";
import { Empty, ScreenHeader, SectionHead, Tabs, Track } from "@/components/ui/kit";
import type { AchievementStats } from "@/lib/game/achievements";

interface Props {
  stats: AchievementStats;
  /** false면 독서 기록을 아직 전부 받지 못했다 — 연속 독서 업적(needsAllLogs)의 진행도가 실제보다 적을 수 있다 */
  logsComplete: boolean;
  onBack: () => void;
}

type Filter = "all" | "ongoing" | "done";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "ongoing", label: "진행 중" },
  { id: "done", label: "달성" },
];

function Row({ item: { def, progress, total, done, pending } }: { item: AchievementProgress }) {
  return (
    <li className="bq-item">
      <Icon name={done ? "trophy" : "target"} size={24} className={done ? "text-accent" : "text-muted"} />
      <div className="min-w-0 flex-1">
        <h3 className="text-[17px] leading-[1.4]">{def.title}</h3>
        <p className="mt-0.5 text-[13px] text-muted">{def.desc}</p>
        {pending && <p className="mt-0.5 text-[13px] text-muted">독서 기록을 불러오는 중이에요…</p>}
      </div>
      {done ? (
        <Icon name="check" size={18} />
      ) : (
        !pending && (
          // 거의 다 온 것(80% 이상)만 강조색
          <span className={`flex-none whitespace-nowrap text-[15px] font-semibold ${progress / total >= 0.8 ? "text-accent" : ""}`}>
            {num(progress)} / {num(total)}
          </span>
        )
      )}
    </li>
  );
}

export function AchievementsTab({ stats, logsComplete, onBack }: Props) {
  const [filter, setFilter] = useState<Filter>("all");

  const items = achievementProgress(stats, logsComplete);
  const done = items.filter((i) => i.done);
  // 달성에 가까운 순. 아직 확인 중인 것은 진행도를 모르므로 맨 뒤
  const rank = (i: AchievementProgress) => (i.pending ? -1 : i.progress / i.total);
  const ongoing = items.filter((i) => !i.done).sort((a, b) => rank(b) - rank(a));
  const pendingCount = ongoing.filter((i) => i.pending).length;
  const percent = Math.round((done.length / items.length) * 100);

  return (
    <div>
      <ScreenHeader title="업적" onBack={onBack} />

      <div className="mb-4 mt-2 flex items-center justify-between gap-3">
        <p className="bq-big">
          {percent}
          <i>%</i>
        </p>
        <p className="text-right">
          <span className="flex items-center justify-end gap-2 font-semibold text-accent">
            <Icon name="trophy" />
            {done.length} / {items.length} 달성
          </span>
          {pendingCount > 0 && <span className="text-[13px] text-muted">확인 중 {pendingCount}</span>}
        </p>
      </div>
      <Track percent={(done.length / items.length) * 100} />

      <Tabs label="업적 보기" options={FILTERS} value={filter} onChange={setFilter} className="mb-2 mt-6" />

      {filter !== "done" && (ongoing.length > 0 || filter === "ongoing") && (
        <section>
          <SectionHead title="진행 중" count={ongoing.length} />
          {ongoing.length > 0 ? (
            <ul>{ongoing.map((i) => <Row key={i.def.id} item={i} />)}</ul>
          ) : (
            <Empty>모든 업적을 달성했어요</Empty>
          )}
          {/* 통계의 "지금까지 기록한 쪽수"와 다른 까닭 */}
          {ongoing.some((i) => i.def.id.startsWith("pages_")) && (
            <p className="py-3 text-[13px] text-muted">누적 쪽수는 책을 앱에 넣기 전에 읽은 쪽까지 더해서 세요</p>
          )}
        </section>
      )}
      {filter !== "ongoing" && (done.length > 0 || filter === "done") && (
        <section className={filter === "all" && ongoing.length > 0 ? "mt-4 border-t border-line" : ""}>
          <SectionHead title="달성한 업적" count={done.length} />
          {done.length > 0 ? (
            <ul>{done.map((i) => <Row key={i.def.id} item={i} />)}</ul>
          ) : (
            <Empty>아직 달성한 업적이 없어요. 책을 읽고 기록하면 하나씩 채워져요</Empty>
          )}
        </section>
      )}
    </div>
  );
}
