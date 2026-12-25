// 이 파일이 하는 일: 기록 결과 화면 — 능력치가 오르거나 레벨 업·완독·새 칭호를 얻었을 때만 캐릭터와 함께 보여 준다
// (평소 기록은 AppShell의 짧은 알림으로 끝난다)
"use client";

import { PixelCharacter } from "@/components/character/PixelCharacter";
import { useCharacterLook } from "@/components/character/useCharacterLook";
import { Icon } from "@/components/ui/Icon";
import { Cover, Sheet } from "@/components/ui/kit";
import { GENRE_INFO } from "@/lib/game/stats";
import { ALL_TITLES } from "@/lib/game/titles";
import type { RecordedReading } from "@/lib/reading/progress";
import type { UserEquipment } from "@/types/database";

interface Props {
  result: RecordedReading;
  equipment: UserEquipment;
  onMemo: () => void;
  onClose: () => void;
}

export function RewardSheet({ result, equipment, onMemo, onClose }: Props) {
  const { book, reward, stat, level } = result;
  const look = useCharacterLook();
  const info = GENRE_INFO[book.genre];
  const titles = ALL_TITLES.filter((t) => result.newTitleIds.includes(t.id));

  return (
    <Sheet title="독서 기록" onClose={onClose} variant="full">
      <div className="pb-9 pt-5 text-center">
        <p className="flex items-center justify-center gap-2 font-semibold text-accent">
          <Icon name="check" size={20} />
          <span className="min-w-0">{book.title} {reward.pages}쪽을 기록했어요</span>
        </p>
        <div className="bq-appear mx-auto mb-6 mt-7 flex items-center justify-center gap-6 text-gold">
          <Icon name="spark" size={25} className="-translate-y-6 max-[359px]:hidden" />
          {reward.completes && <Cover url={book.cover_url} width={72} />}
          <PixelCharacter equipment={look.visibleEquipment(equipment)} gender={look.gender} showGear={look.showGear} scale={2} />
          <Icon name="spark" size={18} className="translate-y-5 max-[359px]:hidden" />
        </div>

        {reward.completes && (
          <>
            <h3 className="text-[26px] leading-[1.3] tracking-[-0.055em]">한 권을 완독했어요!</h3>
            {reward.fastDays !== null && <p className="mt-1 text-muted">평소보다 {Math.max(1, reward.fastDays)}일 빨랐어요</p>}
          </>
        )}
        {level.after > level.before && <h3 className="text-[26px] leading-[1.3] tracking-[-0.055em]">Lv. {level.after}로 올랐어요!</h3>}
        {stat && stat.after > stat.before && (
          <>
            <p className="mb-1 mt-3 text-[36px] font-semibold leading-tight tracking-[-0.05em]">
              {info.stat} {stat.before} <span className="text-accent">→ {stat.after}</span>
            </p>
            <p className="text-muted">{info.label} 분야를 읽어 {info.stat} 능력치가 올랐어요</p>
          </>
        )}
        {titles.map((t) => (
          <p key={t.id} className="mt-3">
            새 칭호 <b className="text-gold">{t.name}</b>
          </p>
        ))}
      </div>

      <dl className="border-t-2 border-ink">
        <div className="flex min-h-[72px] items-center justify-between gap-3 border-b border-hair py-3">
          <dt className="min-w-0">
            <b className="block">{book.title}</b>
            <span className="text-[13px] text-muted">{result.from} → {result.to}쪽</span>
          </dt>
          <dd className="flex-none font-semibold">+{reward.pages}쪽</dd>
        </div>
        <div className="flex min-h-[72px] items-center justify-between gap-3 py-3">
          <dt className="min-w-0">
            <b className="block">경험치와 골드</b>
            {!result.rewardSaved ? (
              <span className="text-[13px] text-muted">연결이 끊겨 아직 못 넣었어요. 연결되면 자동으로 넣어 드려요</span>
            ) : (
              reward.completes && <span className="text-[13px] text-muted">완독 보너스 포함</span>
            )}
          </dt>
          <dd className={`flex-none font-semibold ${result.rewardSaved ? "text-gold" : "text-muted"}`}>
            +{reward.exp} EXP&ensp;+{reward.gold} G
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex gap-2.5">
        <button type="button" onClick={onMemo} className="bq-outline flex-1">
          {reward.completes ? "완독 메모 쓰기" : "메모 쓰기"}
        </button>
        <button type="button" onClick={onClose} className="bq-btn flex-1">
          확인
        </button>
      </div>
    </Sheet>
  );
}
