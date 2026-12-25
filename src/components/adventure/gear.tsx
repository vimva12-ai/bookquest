// 이 파일이 하는 일: 모험·상점 화면이 함께 쓰는 장비 계산(지금 등급, 다음 등급)과 등급 색 줄이 있는 장비 아이콘
import { EquipmentIcon } from "@/components/character/EquipmentIcon";
import { EQUIPMENT_SLOTS, EQUIPMENT_TIERS, TIER_COLOR, tierIndex } from "@/lib/game/stats";
import type { EquipmentSlot, EquipmentTier, UserEquipment } from "@/types/database";

/** 숫자 표기. 형식을 고정한다 — 브라우저 언어에 맡기면 서버가 그린 글자(1,234)와 달라질 수 있다 (예: 독일어 1.234) */
export const num = (n: number) => n.toLocaleString("en-US");

export const slotLabel = (slot: EquipmentSlot) => EQUIPMENT_SLOTS.find((s) => s.id === slot)?.label ?? "";

/** 부위마다 "다음에 살 수 있는 등급" 가운데 가장 싼 것. 모두 최고 등급이면 null */
export function cheapestNextGear(equipment: UserEquipment) {
  let best: { slot: EquipmentSlot; name: string; price: number } | null = null;
  for (const { id, label } of EQUIPMENT_SLOTS) {
    const tier = EQUIPMENT_TIERS[tierIndex(equipment[id]) + 1];
    if (tier && (!best || tier.price < best.price)) best = { slot: id, name: `${tier.label} ${label}`, price: tier.price };
  }
  return best;
}

/** 장비 아이콘 + 아래 등급 색 줄 */
export function GearIcon({ slot, tier }: { slot: EquipmentSlot; tier: EquipmentTier | null }) {
  return (
    <span className="block flex-none border-b-[3px] pb-1" style={{ borderColor: tier ? TIER_COLOR[tier] : "var(--hair)" }}>
      <EquipmentIcon slotId={slot} tier={tier} />
    </span>
  );
}
