// 이 파일이 하는 일: 픽셀 캐릭터 + 장착 장비 그리기 (움직임 없음)
//
// 레이어는 public/assets/sprites/character/ 에 있다. 기본 몸(base_male/base_female)과
// 장비({slot}_{tier}, 남녀 공용)가 모두 같은 72×112 캔버스에 같은 몸 틀 기준으로 그려져 있어서
// 위치 계산 없이 inset 0으로 겹치기만 하면 된다.
import type { UserEquipment } from "@/types/database";

export type CharacterGender = "male" | "female";

interface Props {
  equipment: Partial<UserEquipment>;
  gender?: CharacterGender;
  scale?: 1 | 2 | 3; // 도트가 고르게 보이도록 정수배만
  showGear?: boolean; // false면 장비 없이 기본 모습만
  className?: string;
}

// 레이어 원본 크기
const CANVAS_W = 72;
const CANVAS_H = 112;
const DIR = "/assets/sprites/character";

// 그리는 순서 (아래 → 위). 망토는 몸 뒤, 무기는 맨 위(손가락이 손잡이를 감싸도록 손 부분이 비어 있음)
const LAYERS = ["cloak", "base", "boots", "armor", "helmet", "shield", "weapon"] as const;

export function PixelCharacter({ equipment, gender = "male", scale = 1, showGear = true, className = "" }: Props) {
  return (
    <span
      role="img"
      aria-label={gender === "female" ? "여자 캐릭터" : "남자 캐릭터"}
      className={`relative block flex-none ${className}`}
      style={{ width: CANVAS_W * scale, height: CANVAS_H * scale }}
    >
      {LAYERS.map((layer) => {
        const tier = layer === "base" || !showGear ? null : equipment[layer];
        if (layer !== "base" && !tier) return null;
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={layer}
            src={layer === "base" ? `${DIR}/base_${gender}.png` : `${DIR}/${layer}_${tier}.png`}
            alt=""
            className="absolute inset-0 h-full w-full max-w-none"
            style={{ imageRendering: "pixelated" }}
            draggable={false}
          />
        );
      })}
    </span>
  );
}
