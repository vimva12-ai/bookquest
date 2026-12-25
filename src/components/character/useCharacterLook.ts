// 이 파일이 하는 일: 캐릭터 겉모습 설정(성별, 장비 표시)을 이 기기에 저장하고, 쓰는 화면 모두에 함께 반영한다 (DB에는 저장하지 않음)
"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { EquipmentSlot, UserEquipment } from "@/types/database";
import type { CharacterGender } from "./PixelCharacter";

const GENDER_KEY = "bq-character-gender";
const GEAR_KEY = "bq-character-gear"; // "off"면 장비를 모두 숨긴다
const HIDDEN_KEY = "bq-hidden-slots"; // 숨긴 부위 목록 (JSON 배열)

const listeners = new Set<() => void>();
const memory = new Map<string, string>(); // 저장이 막힌 브라우저에서도 이번 동안은 바뀌게

function read(key: string): string | null {
  const kept = memory.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
  listeners.forEach((notify) => notify());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange); // 다른 창에서 바꾼 경우
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

// 서버와 첫 화면은 기본값(null)으로 그리고, 화면을 이어받은 직후 저장값으로 바뀐다 — 서버 그림과 어긋나지 않게
function useStored(key: string): string | null {
  return useSyncExternalStore(subscribe, () => read(key), () => null);
}

function parseSlots(raw: string | null): ReadonlySet<EquipmentSlot> {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? (list as EquipmentSlot[]) : []);
  } catch {
    return new Set();
  }
}

const setGender = (gender: CharacterGender) => write(GENDER_KEY, gender);
const setShowGear = (show: boolean) => write(GEAR_KEY, show ? "on" : "off");

function toggleSlot(slot: EquipmentSlot) {
  const next = new Set(parseSlots(read(HIDDEN_KEY)));
  if (!next.delete(slot)) next.add(slot);
  write(HIDDEN_KEY, JSON.stringify([...next]));
}

export interface CharacterLook {
  gender: CharacterGender;
  setGender: (gender: CharacterGender) => void;
  /** 장비 전체를 보일지 */
  showGear: boolean;
  setShowGear: (show: boolean) => void;
  /** 하나씩 숨긴 부위 */
  hiddenSlots: ReadonlySet<EquipmentSlot>;
  toggleSlot: (slot: EquipmentSlot) => void;
  /** 숨긴 부위를 뺀 장비 — 내 캐릭터를 보여 줄 때 PixelCharacter에 넘긴다 (상점 미리보기는 숨기지 않는다) */
  visibleEquipment: (equipment: UserEquipment) => Partial<UserEquipment>;
}

export function useCharacterLook(): CharacterLook {
  const gender = useStored(GENDER_KEY) === "female" ? "female" : "male";
  const showGear = useStored(GEAR_KEY) !== "off";
  const hiddenRaw = useStored(HIDDEN_KEY);

  return useMemo(() => {
    const hiddenSlots = parseSlots(hiddenRaw);
    return {
      gender,
      setGender,
      showGear,
      setShowGear,
      hiddenSlots,
      toggleSlot,
      visibleEquipment: (equipment) => {
        const visible: Partial<UserEquipment> = { ...equipment };
        hiddenSlots.forEach((slot) => delete visible[slot]);
        return visible;
      },
    };
  }, [gender, showGear, hiddenRaw]);
}
