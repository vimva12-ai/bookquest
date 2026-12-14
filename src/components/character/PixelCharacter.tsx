// 이 파일이 하는 일: 픽셀 캐릭터 + 장착 장비 렌더링
//
// 장비는 상점 아이콘을 그대로 얹지 않고, 캐릭터 윤곽에 맞춰 미리 만들어 둔 레이어를 겹친다.
// 레이어는 public/assets/sprites/fitted/{gender}/ 에 있고 모두 같은 정사각형 캔버스(144px)라서
// 위치 계산 없이 inset 0으로 겹치기만 하면 된다.
// 원본 아이콘을 바꾸거나 등급을 추가하면 `python3 scripts/build-fitted-sprites.py`로 다시 만든다.
import type { UserEquipment } from "@/types/database";

export type CharacterGender = "male" | "female";

interface Props {
  equipment: Partial<UserEquipment>;
  size?: number; // 기본 144px
  gender?: CharacterGender;
}

// 레이어 캔버스 원본 크기 — 이보다 작게 그릴 때는 부드럽게 축소해야 1px 윤곽선이 사라지지 않는다
const CANVAS_PX = 144;

// 그리는 순서 (아래 → 위). 망토는 몸 뒤, 무기는 맨 위(손가락이 손잡이를 감싸도록 손 부분이 비어 있음)
const LAYERS = ["cloak", "base", "boots", "armor", "helmet", "shield", "weapon"] as const;

export function PixelCharacter({ equipment, size = CANVAS_PX, gender = "male" }: Props) {
  const dir = `/assets/sprites/fitted/${gender}`;
  const imageRendering = size >= CANVAS_PX ? "pixelated" : "auto";

  return (
    <div style={{ width: size, height: size, position: "relative" }} aria-label="캐릭터">
      {LAYERS.map((layer) => {
        const tier = layer === "base" ? null : equipment[layer];
        if (layer !== "base" && !tier) return null;
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={layer}
            src={layer === "base" ? `${dir}/base.png` : `${dir}/${layer}_${tier}.png`}
            alt={layer === "base" ? (gender === "female" ? "여자 캐릭터" : "남자 캐릭터") : ""}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering }}
            draggable={false}
          />
        );
      })}
    </div>
  );
}
