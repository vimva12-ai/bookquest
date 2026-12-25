// 이 파일이 하는 일: 캐릭터 설정 창 — 성별, 장비 표시(전체·부위별), 칭호 고르기 입구
"use client";

import { PixelCharacter } from "@/components/character/PixelCharacter";
import { useCharacterLook } from "@/components/character/useCharacterLook";
import { Icon } from "@/components/ui/Icon";
import { RowButton, Segment, Sheet } from "@/components/ui/kit";
import { EQUIPMENT_SLOTS } from "@/lib/game/stats";
import type { UserEquipment } from "@/types/database";

export function LookSheet({
  equipment,
  titleName,
  onOpenTitles,
  onClose,
}: {
  equipment: UserEquipment;
  titleName: string;
  onOpenTitles: () => void;
  onClose: () => void;
}) {
  const look = useCharacterLook();
  const worn = EQUIPMENT_SLOTS.filter((s) => equipment[s.id]);

  return (
    <Sheet title="캐릭터 설정" onClose={onClose}>
      <div className="flex items-center gap-4 pb-5">
        <span className="flex-none border-b-2 border-line bg-wash p-2">
          <PixelCharacter equipment={look.visibleEquipment(equipment)} gender={look.gender} showGear={look.showGear} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[14px] font-semibold">모습</p>
          <Segment
            label="모습"
            value={look.gender}
            onChange={look.setGender}
            options={[
              { id: "male", label: "남성" },
              { id: "female", label: "여성" },
            ]}
          />
          <p className="mb-1 mt-3 text-[14px] font-semibold">장비</p>
          <Segment
            label="장비 표시"
            value={look.showGear ? "on" : "off"}
            onChange={(v) => look.setShowGear(v === "on")}
            options={[
              { id: "on", label: "보이기" },
              { id: "off", label: "숨기기" },
            ]}
          />
        </div>
      </div>

      {look.showGear && worn.length > 0 && (
        <div className="border-t border-line py-4">
          <p className="mb-2 text-[13px] text-muted">부위를 누르면 그 장비만 숨기거나 다시 보일 수 있어요</p>
          <div className="grid grid-cols-3 gap-2">
            {worn.map((s) => {
              const shown = !look.hiddenSlots.has(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={shown}
                  aria-label={`${s.label} 보이기`}
                  onClick={() => look.toggleSlot(s.id)}
                  className={`bq-sm ${shown ? "bq-soft" : "bq-outline text-muted"}`}
                >
                  <Icon name={shown ? "eye" : "close"} size={16} className={shown ? "text-accent" : ""} />
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="border-t border-line">
        <RowButton title="칭호 고르기" sub={titleName} icon="adventure" onClick={onOpenTitles} />
      </div>
    </Sheet>
  );
}
