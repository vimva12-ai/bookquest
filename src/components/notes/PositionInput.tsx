// 이 파일이 하는 일: 메모 위치 입력칸 — 숫자 + [쪽 | %] 단위 고르기 (메모 쓰기·수정, 외부 메모를 책으로 옮기기에서 같이 쓴다)
"use client";

import { Segment } from "@/components/ui/kit";
import type { PositionUnit } from "@/lib/memo-position";

interface Props {
  unit: PositionUnit;
  text: string;
  onUnitChange: (unit: PositionUnit) => void;
  onTextChange: (text: string) => void;
}

const UNITS: { id: PositionUnit; label: string }[] = [
  { id: "page", label: "쪽" },
  { id: "percent", label: "%" },
];

export function PositionInput({ unit, text, onUnitChange, onTextChange }: Props) {
  return (
    <div className="flex items-center gap-2">
      <input
        // type="number"는 글자가 섞이면 빈 값으로 바뀌어 위치가 말없이 사라지므로 text로 받고 저장할 때 확인한다 (parsePosition)
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        placeholder={unit === "page" ? "쪽수" : "예: 37"}
        aria-label={unit === "page" ? "쪽수 (선택)" : "퍼센트 (선택)"}
        maxLength={6}
        className="bq-input w-20"
      />
      <Segment options={UNITS} value={unit} onChange={onUnitChange} label="위치 단위" />
    </div>
  );
}
