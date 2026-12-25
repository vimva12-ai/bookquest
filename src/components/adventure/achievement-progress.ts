// 이 파일이 하는 일: 업적 27개의 진행 상태 계산 — 업적 화면과 모험 화면의 "12 / 27"이 같은 값을 쓰게 한 곳에 둔다
import { ACHIEVEMENTS, isAchieved, type AchievementDef, type AchievementStats } from "@/lib/game/achievements";

export interface AchievementProgress {
  def: AchievementDef;
  progress: number;
  total: number;
  done: boolean;
  /** 독서 기록을 전부 받기 전이라 달성 여부를 아직 모른다 (연속 독서) — 미달성으로 단정하지 않는다.
      일부 기록만으로도 이미 달성이면 달성은 확실하므로 done이다 */
  pending: boolean;
}

/** logsComplete: false면 독서 기록을 아직 전부 받지 못했다 — needsAllLogs 업적의 진행도가 실제보다 적을 수 있다 */
export function achievementProgress(stats: AchievementStats, logsComplete: boolean): AchievementProgress[] {
  return ACHIEVEMENTS.map((def) => {
    const done = isAchieved(def, stats);
    return {
      def,
      progress: def.getProgress(stats),
      total: def.total ?? 1,
      done,
      pending: !done && !logsComplete && def.needsAllLogs === true,
    };
  });
}
