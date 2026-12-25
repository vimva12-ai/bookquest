// 이 파일이 하는 일: 모험 화면 — 캐릭터와 레벨·EXP·능력치, 다음 보상 하나, 착용 장비, 업적, 퀘스트
"use client";

import { useState } from "react";
import { achievementProgress } from "@/components/adventure/achievement-progress";
import { cheapestNextGear, GearIcon, num } from "@/components/adventure/gear";
import { GuideSheet } from "@/components/adventure/GuideSheet";
import { LookSheet } from "@/components/adventure/LookSheet";
import { QuestList } from "@/components/adventure/QuestList";
import { TitleSheet } from "@/components/adventure/TitleSheet";
import { PixelCharacter } from "@/components/character/PixelCharacter";
import { useCharacterLook } from "@/components/character/useCharacterLook";
import { Icon } from "@/components/ui/Icon";
import { MoreLink, RowButton, ScreenHeader, SectionHead, Track } from "@/components/ui/kit";
import type { AchievementStats } from "@/lib/game/achievements";
import { getExpProgress, getExpToNextLevel } from "@/lib/game/exp";
import type { QuestSet } from "@/lib/game/quests";
import { EQUIPMENT_SLOTS, EQUIPMENT_TIERS, GENRE_INFO } from "@/lib/game/stats";
import { ALL_TITLES } from "@/lib/game/titles";
import type { CharacterData, EquipmentSlot, Genre } from "@/types/database";

interface Props {
  data: CharacterData;
  quests: QuestSet;
  achievements: AchievementStats;
  /** false면 독서 기록을 아직 전부 받지 못했다 — 업적 수가 실제보다 적을 수 있다 */
  logsComplete: boolean;
  today: string;
  onTitleChange: (titleId: string) => void;
  onOpenShop: (slot?: EquipmentSlot) => void;
  onOpenAchievements: () => void;
}

const GENRES = Object.entries(GENRE_INFO) as [Genre, (typeof GENRE_INFO)[Genre]][];

export function AdventureTab({ data, quests, achievements, logsComplete, onTitleChange, onOpenShop, onOpenAchievements }: Props) {
  const { profile, stats, equipment, titles } = data;
  const { level, exp, gold } = profile;
  const look = useCharacterLook();
  const [sheet, setSheet] = useState<"look" | "titles" | "guide" | null>(null);
  const closeSheet = () => setSheet(null);

  const expToNext = getExpToNextLevel(level);
  const expProgress = getExpProgress(exp, level);
  const expInLevel = Math.round(expProgress * expToNext);

  const unlockedIds = new Set(["apprentice", ...titles.map((t) => t.title_id)]);
  const title = ALL_TITLES.find((t) => t.id === profile.selected_title_id) ?? ALL_TITLES[0];

  // 다음 보상은 하나만 — 1쪽에 EXP와 골드가 똑같이 1씩 쌓이므로 남은 숫자가 작은 쪽이 더 가까운 보상이다
  const expLeft = Math.max(0, expToNext - expInLevel);
  const gear = cheapestNextGear(equipment);
  const goldLeft = gear ? Math.max(0, gear.price - gold) : Infinity;

  const badges = achievementProgress(achievements, logsComplete);
  const badgesPending = badges.filter((b) => b.pending).length;

  return (
    <div>
      <ScreenHeader title="모험">
        <button
          type="button"
          onClick={() => onOpenShop()}
          aria-label={`골드 ${num(gold)}, 상점 열기`}
          className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-1 font-semibold text-gold active:opacity-65"
        >
          <Icon name="coin" size={18} />
          {num(gold)} G
        </button>
        <button type="button" onClick={() => setSheet("look")} aria-label="캐릭터 설정" className="bq-icon -mr-2.5">
          <Icon name="settings" />
        </button>
      </ScreenHeader>

      {/* ── 캐릭터와 성장 수치 ── */}
      <section className="flex items-center gap-3 pb-3 pt-2 min-[376px]:gap-5">
        <div className="grid w-36 flex-none min-[376px]:w-[152px] place-items-center border-b-2 border-line bg-wash py-3.5">
          <PixelCharacter equipment={look.visibleEquipment(equipment)} gender={look.gender} showGear={look.showGear} scale={2} />
        </div>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setSheet("titles")}
            aria-label={`칭호 ${title.name}, 바꾸기`}
            className="flex min-h-11 max-w-full items-center gap-1.5 text-left font-semibold leading-[1.3] text-accent active:opacity-65"
          >
            <Icon name="adventure" size={18} />
            <span className="min-w-0">{title.name}</span>
            <Icon name="right" size={14} />
          </button>
          <h2 className="line-clamp-2 text-[20px] leading-[1.35] min-[376px]:text-[22px]">{profile.nickname}</h2>

          <div className="mb-1.5 mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
            <b className="text-[17px]">Lv. {level}</b>
            <span className="text-[13px] text-muted">{num(expInLevel)} / {num(expToNext)} EXP</span>
          </div>
          <Track percent={expProgress * 100} />

          <div className="mt-2 grid grid-cols-2 gap-x-3.5">
            {GENRES.map(([key, info]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSheet("guide")}
                aria-label={`${info.stat} ${num(stats[key])}, 성장 가이드 보기`}
                className="flex min-h-11 items-center justify-between gap-1 border-b border-hair text-[14px] text-muted active:opacity-65"
              >
                {info.stat}
                <b className="text-[20px] text-ink">{num(stats[key])}</b>
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="flex min-h-[62px] items-center justify-between gap-3">
        <button type="button" onClick={() => setSheet("guide")} className="bq-link flex-none">
          <Icon name="spark" size={18} />
          성장 가이드
        </button>
        {gear && goldLeft <= expLeft ? (
          <button
            type="button"
            onClick={() => onOpenShop(gear.slot)}
            className="flex min-h-11 min-w-0 items-center gap-1 text-right text-[13px] text-muted active:opacity-65"
          >
            <span className="min-w-0">
              {goldLeft > 0 ? `${gear.name}까지 ${num(goldLeft)} G` : `${gear.name}, 지금 살 수 있어요`}
            </span>
            <Icon name="right" size={14} />
          </button>
        ) : (
          <span className="min-w-0 text-right text-[13px] text-muted">다음 레벨까지 {num(expLeft)} EXP</span>
        )}
      </div>

      {/* ── 착용 장비 ── */}
      <section className="border-t-2 border-ink pb-4">
        <SectionHead title="착용 장비">
          <MoreLink onClick={() => onOpenShop()}>상점</MoreLink>
        </SectionHead>
        <div className="grid grid-cols-3 gap-x-2">
          {EQUIPMENT_SLOTS.map((slot) => {
            const tier = equipment[slot.id];
            const hidden = !!tier && (!look.showGear || look.hiddenSlots.has(slot.id));
            const tierName = EQUIPMENT_TIERS.find((t) => t.id === tier)?.label ?? "없음";
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => onOpenShop(slot.id)}
                aria-label={`${slot.label} ${tierName}${hidden ? ", 숨김" : ""}, 상점에서 보기`}
                className="flex min-h-[68px] min-w-0 items-center gap-2 text-left active:opacity-65"
              >
                <GearIcon slot={slot.id} tier={hidden ? null : tier} />
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold">{slot.label}</span>
                  <span className="block truncate text-[13px] text-muted">{hidden ? "숨김" : tierName}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── 업적 ── */}
      <section className="border-t border-line">
        <RowButton
          icon="trophy"
          title="업적"
          sub={badgesPending > 0 ? `${badgesPending}개는 기록을 불러와 확인하는 중이에요` : undefined}
          onClick={onOpenAchievements}
          end={
            <span className="flex flex-none items-center gap-1 font-semibold text-accent">
              {badges.filter((b) => b.done).length} / {badges.length}
              <Icon name="right" size={16} />
            </span>
          }
        />
      </section>

      {/* ── 퀘스트 ── */}
      <section className="border-t border-line">
        <SectionHead title="퀘스트" />
        <QuestList quests={quests} />
      </section>

      {sheet === "look" && (
        <LookSheet equipment={equipment} titleName={title.name} onOpenTitles={() => setSheet("titles")} onClose={closeSheet} />
      )}
      {sheet === "titles" && (
        <TitleSheet unlockedIds={unlockedIds} selectedId={title.id} onSelect={onTitleChange} onClose={closeSheet} />
      )}
      {sheet === "guide" && <GuideSheet stats={stats} exp={exp} onClose={closeSheet} />}
    </div>
  );
}
