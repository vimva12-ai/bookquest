// 이 파일이 하는 일: 장비 상점 — 부위 탭, 착용 미리보기, 등급 목록, 구매 (사는 곳은 미리보기 아래 버튼 하나뿐)
"use client";

import { useRef, useState } from "react";
import { GearIcon, num, slotLabel } from "@/components/adventure/gear";
import { EquipmentIcon } from "@/components/character/EquipmentIcon";
import { PixelCharacter } from "@/components/character/PixelCharacter";
import { useCharacterLook } from "@/components/character/useCharacterLook";
import { Icon } from "@/components/ui/Icon";
import { ScreenHeader, Sheet, Tabs } from "@/components/ui/kit";
import { EQUIPMENT_SLOTS, EQUIPMENT_TIERS, tierIndex } from "@/lib/game/stats";
import type { EquipmentSlot, EquipmentTier, UserEquipment } from "@/types/database";

interface Props {
  gold: number;
  equipment: UserEquipment;
  initialSlot?: EquipmentSlot; // 처음 열 때 고를 부위
  onBack: () => void;
  onPurchase: (slot: EquipmentSlot, tier: EquipmentTier, price: number) => Promise<boolean>; // 저장까지 되면 true
}

const LAST = EQUIPMENT_TIERS.length - 1;

export function ShopTab({ gold, equipment, initialSlot = "helmet", onBack, onPurchase }: Props) {
  const { gender } = useCharacterLook();
  const [slot, setSlot] = useState<EquipmentSlot>(initialSlot);
  const [picked, setPicked] = useState<number | null>(null); // null = 아직 안 골랐다 → 다음에 살 수 있는 등급을 보여 준다
  const [buying, setBuying] = useState(false);
  const buyingRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [bought, setBought] = useState<{ slot: EquipmentSlot; tier: EquipmentTier; name: string } | null>(null);

  const owned = tierIndex(equipment[slot]);
  const next = owned + 1; // 등급은 순서대로만 살 수 있다
  const index = picked ?? Math.min(next, LAST);
  const tier = EQUIPMENT_TIERS[index];
  const name = `${tier.label} ${slotLabel(slot)}`;
  const shortBy = tier.price - gold;
  const canBuy = index === next && shortBy <= 0;

  const detail =
    index === owned
      ? "착용 중이에요"
      : index < owned
        ? "이미 보유한 등급이에요"
        : index > next
          ? `${EQUIPMENT_TIERS[index - 1].label} 등급을 먼저 사면 열려요`
          : shortBy > 0
            ? null // 모자란 골드는 버튼에 적는다
            : "구매하면 바로 착용해요";

  const buttonText = buying
    ? "구매하는 중이에요"
    : canBuy
      ? `${num(tier.price)} G로 구매하고 착용하기`
      : owned === LAST
        ? "최고 등급을 달성했어요"
        : index === next
          ? `${num(shortBy)} G가 더 필요해요`
          : index > next
            ? "아직 잠겨 있어요"
            : index === owned
              ? "착용 중"
              : "보유 중";

  // 구매를 기다리는 동안에는 다른 장비로 넘어가지 않는다 — 결과 안내가 엉뚱한 장비 옆에 뜨지 않게
  function chooseSlot(id: EquipmentSlot) {
    if (buying) return;
    setSlot(id);
    setPicked(null);
    setFailed(false);
  }

  function chooseTier(i: number) {
    if (buying) return;
    setPicked(i);
    setFailed(false);
  }

  async function buy() {
    if (!canBuy || buyingRef.current) return; // ref로 막는다 — 화면이 다시 그려지기 전에 또 눌려도 한 번만 산다
    buyingRef.current = true;
    setBuying(true);
    setFailed(false);
    const ok = await onPurchase(slot, tier.id, tier.price).catch(() => false);
    buyingRef.current = false;
    setBuying(false);
    if (ok) {
      setBought({ slot, tier: tier.id, name });
      setPicked(null);
    } else {
      setFailed(true);
    }
  }

  return (
    <div>
      <ScreenHeader title="장비 상점" onBack={onBack}>
        <span aria-label={`보유 골드 ${num(gold)}`} className="flex items-center gap-1 whitespace-nowrap font-semibold text-gold">
          <Icon name="coin" size={18} />
          {num(gold)} G
        </span>
      </ScreenHeader>

      <Tabs label="장비 부위" options={EQUIPMENT_SLOTS} value={slot} onChange={chooseSlot} />

      {/* ── 미리보기: 지금 장비에서 고른 부위만 바꿔 입혀 본다 ── */}
      <div className="flex items-center gap-3.5 px-1 py-5 min-[376px]:gap-5 min-[376px]:px-2">
        <PixelCharacter equipment={{ ...equipment, [slot]: tier.id }} gender={gender} />
        <EquipmentIcon slotId={slot} tier={tier.id} size={64} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[20px] leading-[1.35]">{name}</h2>
          <p className="mt-1 text-[18px] font-semibold text-gold">{num(tier.price)} G</p>
          {detail && <p className="mt-1 text-[13px] text-muted">{detail}</p>}
        </div>
      </div>

      <button type="button" onClick={buy} disabled={!canBuy || buying} className="bq-btn w-full">
        {buttonText}
      </button>
      {failed && (
        <p role="alert" className="mt-2 text-center text-[14px] text-danger">
          구매하지 못했어요. 잠시 뒤 다시 눌러 주세요
        </p>
      )}

      {/* ── 등급 목록 ── */}
      <div role="group" aria-label={`${slotLabel(slot)} 등급`} className="mt-5 border-t-2 border-ink">
        {EQUIPMENT_TIERS.map((t, i) => {
          const chosen = i === index;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={chosen}
              onClick={() => chooseTier(i)}
              className={`flex min-h-16 w-full items-center gap-3 border-b border-hair px-2 py-2 text-left ${
                chosen ? "bg-wash text-accent ring-2 ring-inset ring-accent" : ""
              }`}
            >
              <GearIcon slot={slot} tier={t.id} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t.label}</span>
                <span className="block text-[13px] text-muted">{t.desc}</span>
              </span>
              <span className="flex-none text-[13px] text-muted">
                {i === owned ? (
                  "착용 중"
                ) : i < owned ? (
                  "보유"
                ) : i === next ? (
                  "다음 등급"
                ) : (
                  <>
                    <Icon name="lock" size={16} />
                    <span className="sr-only">잠김</span>
                  </>
                )}
              </span>
              <b className="w-[70px] flex-none text-right">{num(t.price)} G</b>
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-[13px] text-muted">장비는 등급 순서대로 살 수 있고, 사면 바로 착용해요.</p>

      {bought && (
        <Sheet title="새 장비를 착용했어요" onClose={() => setBought(null)}>
          <div className="flex flex-col items-center text-center">
            <div className="grid w-full place-items-center border-b-2 border-line bg-wash py-5">
              <PixelCharacter equipment={{ ...equipment, [bought.slot]: bought.tier }} gender={gender} scale={2} />
            </div>
            <p className="mt-4 text-[20px] font-semibold">{bought.name}</p>
            <p className="mt-1 text-[13px] text-muted">남은 골드 {num(gold)} G</p>
          </div>
          <button type="button" onClick={() => setBought(null)} className="bq-btn mt-5 w-full">
            확인
          </button>
        </Sheet>
      )}
    </div>
  );
}
