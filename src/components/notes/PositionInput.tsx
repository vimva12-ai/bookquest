// 이 파일이 하는 일: 메모 위치 입력칸 — 숫자 + [쪽 | %] 단위 고르기 (메모 쓰기·수정, 외부 메모를 책으로 옮기기에서 같이 쓴다)
"use client";

import type { PositionUnit } from "@/lib/memo-position";

interface Props {
  unit: PositionUnit;
  text: string;
  onUnitChange: (unit: PositionUnit) => void;
  onTextChange: (text: string) => void;
}

const UNITS: { id: PositionUnit; label: string; name: string }[] = [
  { id: "page", label: "쪽", name: "쪽수로 적기" },
  { id: "percent", label: "%", name: "퍼센트로 적기 (전자책)" },
];

export function PositionInput({ unit, text, onUnitChange, onTextChange }: Props) {
  return (
    <div className="flex items-center min-h-9 rounded-lg bg-gray-50 dark:bg-[#1A1F1A] border border-gray-200 dark:border-gray-700 focus-within:ring-1 focus-within:ring-[#5B8C5A]">
      <input
        // type="number"는 글자가 섞이면 빈 값으로 바뀌어 위치가 말없이 사라지므로 text로 받고 저장할 때 확인한다 (parsePosition)
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        placeholder={unit === "page" ? "쪽수" : "예: 37"}
        aria-label={unit === "page" ? "쪽수 (선택)" : "퍼센트 (선택)"}
        maxLength={6}
        className="w-14 min-h-9 pl-2 text-sm bg-transparent focus:outline-none text-gray-700 dark:text-gray-200 placeholder:text-gray-500 dark:placeholder:text-gray-400"
      />
      <div role="group" aria-label="위치 단위" className="flex gap-0.5 pr-0.5">
        {UNITS.map((u) => (
          <button
            key={u.id}
            type="button"
            onClick={() => onUnitChange(u.id)}
            aria-pressed={unit === u.id}
            aria-label={u.name}
            className={`min-w-8 min-h-8 rounded-md text-xs font-medium transition-colors ${
              unit === u.id
                ? "bg-[#3D5A3E] text-white"
                : "text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10"
            }`}
          >
            {u.label}
          </button>
        ))}
      </div>
    </div>
  );
}
