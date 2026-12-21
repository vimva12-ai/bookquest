// 이 파일이 하는 일: 픽셀 캐릭터 + 장착 장비 렌더링
//
// 레이어는 public/assets/sprites/character/ 에 있다. 기본 몸(base_male/base_female)과
// 장비({slot}_{tier}, 남녀 공용)가 모두 같은 72×72 캔버스에 같은 몸 틀 기준으로 그려져 있어서
// 위치 계산 없이 inset 0으로 겹치기만 하면 된다.
// 그림을 고치거나 등급을 추가하면 `python3 scripts/build-character-sprites.py`로 다시 만든다.
import type { UserEquipment } from "@/types/database";

export type CharacterGender = "male" | "female";

interface Props {
  equipment: Partial<UserEquipment>;
  size?: number; // 기본 144px
  gender?: CharacterGender;
}

// 레이어 원본 크기. 72의 정수배(72·144)로 그려야 도트가 고르게 보인다
const CANVAS_PX = 72;
const DIR = "/assets/sprites/character";

// 그리는 순서 (아래 → 위). 망토는 몸 뒤, 무기는 맨 위(손가락이 손잡이를 감싸도록 손 부분이 비어 있음)
const LAYERS = ["cloak", "base", "boots", "armor", "helmet", "shield", "weapon"] as const;

export function PixelCharacter({ equipment, size = CANVAS_PX * 2, gender = "male" }: Props) {
  // 정수배 확대면 도트를 그대로, 아니면(드묾) 부드럽게
  const imageRendering = size % CANVAS_PX === 0 ? "pixelated" : "auto";

  return (
    <div style={{ width: size, height: size, position: "relative" }} aria-label="캐릭터">
      {LAYERS.map((layer) => {
        const tier = layer === "base" ? null : equipment[layer];
        if (layer !== "base" && !tier) return null;
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={layer}
            src={layer === "base" ? `${DIR}/base_${gender}.png` : `${DIR}/${layer}_${tier}.png`}
            alt={layer === "base" ? (gender === "female" ? "여자 캐릭터" : "남자 캐릭터") : ""}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering }}
            draggable={false}
          />
        );
      })}
    </div>
  );
}
