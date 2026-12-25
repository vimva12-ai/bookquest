// 이 파일이 하는 일: 퀘스트 목록 — 일일/주간/월간 탭과 진행도 (오늘 화면과 모험 화면이 같이 쓴다)
// 보상 금액은 보여 주지 않는다: quest.reward는 실제로 지급되지 않는다
"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Tabs } from "@/components/ui/kit";
import type { Quest, QuestSet } from "@/lib/game/quests";
import { num } from "./gear";

type QuestPeriod = keyof QuestSet;

const PERIODS: { id: QuestPeriod; label: string }[] = [
  { id: "daily", label: "일일" },
  { id: "weekly", label: "주간" },
  { id: "monthly", label: "월간" },
];

const isDone = (q: Quest) => q.completed || (q.total > 0 && q.progress >= q.total);

export function QuestList({ quests }: { quests: QuestSet }) {
  const [period, setPeriod] = useState<QuestPeriod>("daily");
  const list = quests[period];

  return (
    <div>
      <Tabs
        label="퀘스트 기간"
        value={period}
        onChange={setPeriod}
        options={PERIODS.map(({ id, label }) => ({
          id,
          label: `${label} ${quests[id].filter(isDone).length}/${quests[id].length}`,
        }))}
      />
      {list.length === 0 ? (
        <p className="py-6 text-center text-muted">지금은 퀘스트가 없어요</p>
      ) : (
        <ul>
          {list.map((q) => {
            const done = isDone(q);
            return (
              <li key={q.id} className="bq-item">
                <Icon name={done ? "check" : "target"} size={20} className={done ? "text-accent" : "text-muted"} />
                <span className="min-w-0 flex-1 font-semibold">{q.title}</span>
                <span className="flex-none whitespace-nowrap text-[13px] text-muted">
                  {done ? "달성" : `${num(q.progress)} / ${num(q.total)}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
