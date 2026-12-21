// 이 파일이 하는 일: 서재 탭 상단 퀘스트 패널 — 일일/주간/월간 탭 전환
"use client";

import { useState } from "react";
import type { Quest, QuestSet } from "@/lib/game/quests";

type QuestTab = "daily" | "weekly" | "monthly";

// 퀘스트 한 줄 — 카드 대신 목록 행으로 (서재 첫 화면에서 책이 더 많이 보이게)
function QuestRow({ quest }: { quest: Quest }) {
  const percent = quest.total > 0 ? Math.min((quest.progress / quest.total) * 100, 100) : 0;
  const done = quest.completed || percent >= 100;

  return (
    <li className="py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm leading-none">{done ? "✅" : quest.icon}</span>
          <span
            className={`text-[13px] font-medium truncate ${
              done ? "text-[#3D5A3E] dark:text-[#6BA368] line-through opacity-70" : "text-gray-700 dark:text-gray-200"
            }`}
          >
            {quest.title}
          </span>
        </div>
        <span className={`text-xs font-bold flex-shrink-0 ${done ? "text-gray-400 dark:text-gray-500" : "text-amber-600 dark:text-amber-400"}`}>
          +{quest.reward}G
        </span>
      </div>
      <div className="flex items-center gap-2 mt-1.5 pl-6">
        <div className="flex-1 h-1.5 bg-white/80 dark:bg-white/10 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${done ? "bg-[#5B8C5A]" : "bg-[#4A7A8A]"}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <span className="text-[11px] text-gray-500 dark:text-gray-400 whitespace-nowrap tabular-nums">
          {done ? "완료" : `${quest.progress}/${quest.total}`}
        </span>
      </div>
    </li>
  );
}

interface Props {
  quests: QuestSet;
}

export function QuestPanel({ quests }: Props) {
  const [tab, setTab] = useState<QuestTab>("daily");
  const [open, setOpen] = useState(true);

  const TAB_LABELS: Record<QuestTab, string> = {
    daily: "일일",
    weekly: "주간",
    monthly: "월간",
  };

  const TAB_COLORS: Record<QuestTab, string> = {
    daily: "#5B8C5A",
    weekly: "#4A7A8A",
    monthly: "#8B6F47",
  };

  const currentQuests = quests[tab];
  const doneCount = (list: Quest[]) =>
    list.filter((q) => q.completed || (q.total > 0 && q.progress >= q.total)).length;
  const dailyDone = doneCount(quests.daily);

  return (
    <div className="bg-gradient-to-br from-[#EEF3EE] to-[#E8EDE8] dark:from-[#1F2A1F] dark:to-[#1A231A] rounded-2xl border border-[#D4E4D4] dark:border-[#3D5A3E]/30 overflow-hidden">
      {/* 헤더 — 접어도 오늘 퀘스트 진행이 보이게 */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5"
      >
        <div className="flex items-center gap-2">
          <span className="text-base">📋</span>
          <span className="font-bold text-[#2D3A2E] dark:text-[#6BA368] text-sm">오늘의 퀘스트</span>
          <span className="text-xs font-semibold px-1.5 py-0.5 rounded-md bg-white/70 dark:bg-white/10 text-[#3D5A3E] dark:text-[#6BA368] tabular-nums">
            {dailyDone}/{quests.daily.length}
          </span>
        </div>
        <span className="text-gray-500 dark:text-gray-400 text-xs">{open ? "접기 ▲" : "펼치기 ▼"}</span>
      </button>

      {open && (
        <div className="px-4 pb-2">
          {/* 탭 */}
          <div className="flex gap-1.5 mb-1">
            {(["daily", "weekly", "monthly"] as QuestTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === t
                    ? "text-white"
                    : "bg-[#E8EDE8] dark:bg-[#2A342A] text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#D8E8D8] dark:hover:bg-[#2A3A2A]"
                }`}
                style={tab === t ? { backgroundColor: TAB_COLORS[t] } : {}}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>

          {/* 퀘스트 목록 */}
          {currentQuests.length === 0 ? (
            <p className="text-xs text-gray-500 text-center py-3">퀘스트 없음</p>
          ) : (
            <ul className="divide-y divide-[#D4E4D4]/80 dark:divide-[#3D5A3E]/30">
              {currentQuests.map((q) => (
                <QuestRow key={q.id} quest={q} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
