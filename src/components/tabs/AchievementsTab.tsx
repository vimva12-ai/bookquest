// 이 파일이 하는 일: 업적 탭 — 27개 업적 카드, 달성/미달성, 진행도 바
"use client";

import { ACHIEVEMENTS, isAchieved, type AchievementStats } from "@/lib/game/achievements";

interface Props {
  stats: AchievementStats;
  /** false면 독서 기록을 아직 전부 받지 못했다 — 연속 독서 업적(needsAllLogs)의 진행도가 실제보다 적을 수 있다 */
  logsComplete: boolean;
}

export function AchievementsTab({ stats, logsComplete }: Props) {
  const total = ACHIEVEMENTS.length;
  const doneCount = ACHIEVEMENTS.filter((a) => isAchieved(a, stats)).length;
  // 독서 기록을 전부 받기 전이라 달성 여부를 아직 모르는 업적 수 (연속 독서) — 그동안 달성 개수는 실제보다 적을 수 있다
  const pendingCount = logsComplete ? 0 : ACHIEVEMENTS.filter((a) => a.needsAllLogs && !isAchieved(a, stats)).length;

  return (
    <div className="flex flex-col gap-4">
      {/* 달성 요약 */}
      <div className="bg-white dark:bg-[#242B24] rounded-2xl p-4 border border-gray-100 dark:border-gray-800 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-gray-800 dark:text-gray-100 text-sm">🏆 업적</h3>
          <span className="text-sm font-bold text-[#3D5A3E] dark:text-[#6BA368]">
            {doneCount} / {total}
            {pendingCount > 0 && (
              <span className="ml-1 text-[10px] font-normal text-gray-400 dark:text-gray-500">(확인 중 {pendingCount})</span>
            )}
          </span>
        </div>
        {/* 전체 진행 바 */}
        <div className="h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#5B8C5A] rounded-full transition-all duration-700"
            style={{ width: `${(doneCount / total) * 100}%` }}
          />
        </div>
      </div>

      {/* 업적 카드 목록 */}
      <div className="flex flex-col gap-3">
        {ACHIEVEMENTS.map((achievement) => {
          const done = isAchieved(achievement, stats);
          const progress = achievement.getProgress(stats);
          const total = achievement.total ?? 1;
          const percent = Math.min((progress / total) * 100, 100);
          // 기록을 전부 받기 전에는 연속 독서 업적을 "미달성"으로 단정하지 않는다
          // (일부 기록만으로도 이미 달성이면 달성은 확실하므로 그대로 보여 준다)
          const pending = !done && !logsComplete && achievement.needsAllLogs === true;

          return (
            <div
              key={achievement.id}
              className={`rounded-2xl p-4 border transition-all ${
                done
                  ? "bg-gradient-to-r from-[#EEF4EE] to-[#EBF3EB] dark:from-[#3D5A3E]/20 dark:to-[#2D4A2E]/20 border-[#9ABA9A] dark:border-[#3D5A3E]/30"
                  : "bg-white dark:bg-[#242B24] border-gray-100 dark:border-gray-800"
              }`}
            >
              <div className="flex items-start gap-3">
                {/* 아이콘 */}
                <div
                  className={`text-2xl w-10 h-10 flex items-center justify-center rounded-xl flex-shrink-0 ${
                    done
                      ? "bg-[#D8EED8] dark:bg-[#3D5A3E]/30"
                      : "bg-gray-100 dark:bg-gray-800 opacity-60"
                  }`}
                >
                  {achievement.icon}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <h4 className={`font-semibold text-sm ${done ? "text-[#3D5A3E] dark:text-[#6BA368]" : "text-gray-700 dark:text-gray-300"}`}>
                      {achievement.title}
                      {done && <span className="ml-1 text-xs">✓</span>}
                    </h4>
                    {/* 보상 */}
                    <span className="text-xs text-amber-500 font-medium ml-2 flex-shrink-0">
                      {achievement.reward}
                    </span>
                  </div>

                  <p className="text-xs text-gray-400 dark:text-gray-500 mb-2">
                    {achievement.desc}
                  </p>

                  {/* 진행도 바 (미달성 시) */}
                  {pending && (
                    <p className="text-[10px] text-gray-400 dark:text-gray-500">독서 기록을 불러오는 중이에요…</p>
                  )}
                  {!done && !pending && (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#7AAA7A] dark:bg-[#5B8C5A] rounded-full transition-all"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 whitespace-nowrap">
                        {progress.toLocaleString()} / {total.toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
