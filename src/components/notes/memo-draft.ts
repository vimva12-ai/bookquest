// 이 파일이 하는 일: 쓰던 메모 지키기 — 새 메모 입력 내용을 계정·책별로 localStorage에 임시 저장하고 다시 열면 이어 쓴다
// - 키에 계정 id가 들어가므로 같은 브라우저에서 다른 계정으로 로그인해도 남의 초안이 보이지 않는다
// - 저장에 성공하면 "저장을 시작할 때의 글"만 지운다. 저장하는 사이 더 쓴 글은 남는다 (clearSent)
// - 같은 책을 탭 두 개로 열어 둘 다 쓰면, 나중에 쓰기 시작한 탭은 다른 칸(:2, :3…)에 따로 남긴다. 서로의 초안을 덮거나 지우지 않는다
// - localStorage가 막혀 있어도(사생활 보호 모드 등) 임시 저장만 못 할 뿐 쓰기는 그대로 된다
"use client";

import { useRef, useState } from "react";
import type { PositionUnit } from "@/lib/memo-position";

export interface MemoDraft {
  content: string;
  position: string; // 위치 칸에 적은 글자
  unit: PositionUnit | null; // 직접 고른 단위 (null이면 그 책에서 쓰던 단위)
  isPublic: boolean;
}

const EMPTY: MemoDraft = { content: "", position: "", unit: null, isPublic: false };

/** 책 없이 쓰는 메모의 임시 저장 칸 이름 (책 메모는 책 id) */
export const NO_BOOK_SLOT = "none";

const draftKey = (userId: string, slot: string) => `bq-memo-draft:${userId}:${slot}`;
const isBlank = (d: MemoDraft) => !d.content.trim() && !d.position.trim();

function readDraft(key: string): MemoDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<MemoDraft>;
    const draft: MemoDraft = {
      content: typeof d.content === "string" ? d.content : "",
      position: typeof d.position === "string" ? d.position : "",
      unit: d.unit === "page" || d.unit === "percent" ? d.unit : null,
      isPublic: d.isPublic === true,
    };
    return isBlank(draft) ? null : draft;
  } catch {
    return null;
  }
}

function readRaw(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 임시 저장이 됐으면 true */
function writeDraft(key: string, raw: string | null): boolean {
  try {
    if (raw === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, raw);
    return true;
  } catch {
    return false;
  }
}

/** slot = 책 id 또는 NO_BOOK_SLOT. 창이 떠 있는 동안 바뀌지 않아야 한다 (부르는 쪽이 key로 새로 그린다) */
export function useMemoDraft(userId: string, slot: string) {
  const first = draftKey(userId, slot);
  const [slots] = useState(() => [first, ...[2, 3, 4, 5].map((n) => `${first}:${n}`)]);
  const [startKey] = useState(() => slots.find((k) => readDraft(k)) ?? first);
  const key = useRef(startKey); // 이 탭이 쓰는 칸
  const [initial] = useState(() => readDraft(startKey));
  const [draft, setDraft] = useState<MemoDraft>(initial ?? EMPTY);
  const [kept, setKept] = useState(true); // 마지막 임시 저장이 됐는지
  const [initialRaw] = useState(() => readRaw(startKey));
  const stored = useRef(initialRaw); // 이 탭이 마지막으로 읽거나 쓴 임시 저장. 지금 값과 다르면 다른 탭이 쓴 것이다
  const latest = useRef<MemoDraft>(initial ?? EMPTY); // 저장 요청이 끝났을 때 "지금 입력창에 있는 값"을 보려고

  function update(patch: Partial<MemoDraft> | ((now: MemoDraft) => Partial<MemoDraft>), typing = true) {
    const next = { ...latest.current, ...(typeof patch === "function" ? patch(latest.current) : patch) };
    latest.current = next;
    setDraft(next);
    const now = readRaw(key.current);
    if (now !== null && now !== stored.current) {
      // 다른 탭에서 쓰던 초안이다 → 그대로 두고, 이 탭의 글은 다른 칸에 남긴다
      if (!typing) return;
      key.current = slots.find((k) => readRaw(k) === null) ?? key.current;
    }
    const raw = isBlank(next) ? null : JSON.stringify(next);
    stored.current = raw;
    setKept(writeDraft(key.current, raw));
  }

  /** 저장한 것만 비운다 — 저장하는 사이 더 쓴 글, 그사이 바꾼 위치·공개 설정(다음 메모 것)은 남긴다 */
  function clearSent(sent: MemoDraft) {
    update((now) => ({
      content:
        now.content === sent.content
          ? ""
          : now.content.startsWith(sent.content)
            ? now.content.slice(sent.content.length).replace(/^\s+/, "")
            : now.content,
      position: now.position === sent.position ? "" : now.position,
      isPublic: now.isPublic === sent.isPublic ? false : now.isPublic,
    }), false);
  }

  // 입력창 아래에 보여 줄 상태
  const status = isBlank(draft)
    ? null
    : initial && draft === initial
      ? "쓰던 메모를 이어서 불러왔어요"
      : kept
        ? "쓰는 중인 메모는 이 기기에 임시로 남아 있어요"
        : null;

  return { draft, update, clearSent, status };
}
