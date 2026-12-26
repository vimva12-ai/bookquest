// 이 파일이 하는 일: 쓰던 메모 지키기 — 새 메모 입력 내용을 계정·책별로 localStorage에 임시 저장하고 다시 열면 이어 쓴다
// - 키에 계정 id가 들어가므로 같은 브라우저에서 다른 계정으로 로그인해도 남의 초안이 보이지 않는다
// - 메모의 id는 쓰기 시작할 때 정해 함께 남긴다. 답을 못 받아 다시 누르거나 같은 초안을 두 탭에서 저장해도 메모는 하나다 (send)
// - 저장에 성공하면 "저장을 시작할 때의 글"만 지운다. 저장하는 사이 더 쓴 글은 남는다
// - 같은 책을 탭 두 개로 열어 둘 다 쓰면, 나중에 쓰기 시작한 탭은 다른 칸(:2, :3…)에 따로 남긴다. 서로의 초안을 덮거나 지우지 않는다
// - localStorage가 막혀 있어도(사생활 보호 모드 등) 임시 저장만 못 할 뿐 쓰기는 그대로 된다
"use client";

import { useEffect, useRef, useState } from "react";
import type { PositionUnit } from "@/lib/memo-position";
import { insertNote, signOf, type NewNote, type NoteSave } from "@/lib/note-save";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export interface MemoDraft {
  content: string;
  position: string; // 위치 칸에 적은 글자
  unit: PositionUnit | null; // 직접 고른 단위 (null이면 그 책에서 쓰던 단위)
  isPublic: boolean;
  photos: string[]; // 붙인 사진의 Storage 경로 (고르면 바로 올라간다)
  id: string | null; // 저장될 메모의 id (빈 입력창이면 null)
  tried: string[]; // 이 id로 저장을 눌러 보낸 내용들 (signOf) — 답을 못 받은 저장이 들어갔는지 알아보려고
}

const EMPTY: MemoDraft = { content: "", position: "", unit: null, isPublic: false, photos: [], id: null, tried: [] };

/** 책 없이 쓰는 메모의 임시 저장 칸 이름 (책 메모는 책 id) */
export const NO_BOOK_SLOT = "none";
/** 다른 앱에서 공유로 받은 글의 칸 — 쓰던 메모와 섞이지 않게 따로 둔다 */
export const SHARED_SLOT = "shared";

/** send의 split일 때 보여 줄 말 */
export const SPLIT_NOTICE = "먼저 저장된 메모를 다른 기기에서 고쳤어요. 그 메모는 두고 새 메모로 남겼어요";

const draftKey = (userId: string, slot: string) => `bq-memo-draft:${userId}:${slot}`;
const isBlank = (d: MemoDraft) => !d.content.trim() && !d.position.trim() && d.photos.length === 0;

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
      photos: Array.isArray(d.photos) ? d.photos.filter((x) => typeof x === "string") : [],
      id: typeof d.id === "string" ? d.id : null,
      tried: Array.isArray(d.tried) ? d.tried.filter((x) => typeof x === "string") : [],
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

const slotKeys = (userId: string, slot: string) => {
  const first = draftKey(userId, slot);
  return [first, ...[2, 3, 4, 5].map((n) => `${first}:${n}`)];
};

/** 쓰던 글이 남아 있는지 */
export const hasDraft = (userId: string, slot: string) => slotKeys(userId, slot).some((k) => readDraft(k) !== null);

/** 창을 열기 전에 임시 저장 칸에 글을 넣는다 (공유로 받은 글). 그 칸에 쓰던 글이 있으면 그 뒤에 이어 붙인다 */
export function addToDraft(userId: string, slot: string, text: string): boolean {
  const slots = slotKeys(userId, slot);
  const key = slots.find((k) => readDraft(k)) ?? slots[0];
  const before = readDraft(key) ?? EMPTY;
  if (before.content.trimEnd().endsWith(text)) return true; // 같은 글을 두 번 공유했다
  const content = [before.content.trimEnd(), text].filter(Boolean).join("\n\n");
  return writeDraft(key, JSON.stringify({ ...before, content, id: before.id ?? crypto.randomUUID() }));
}

/** slot = 책 id 또는 NO_BOOK_SLOT. 창이 떠 있는 동안 바뀌지 않아야 한다 (부르는 쪽이 key로 새로 그린다) */
export function useMemoDraft(userId: string, slot: string) {
  const [slots] = useState(() => slotKeys(userId, slot));
  const [startKey] = useState(() => slots.find((k) => readDraft(k)) ?? slots[0]);
  const key = useRef(startKey); // 이 탭이 쓰는 칸
  const [initial] = useState(() => readDraft(startKey));
  const [draft, setDraft] = useState<MemoDraft>(initial ?? EMPTY);
  const [kept, setKept] = useState(true); // 마지막 임시 저장이 됐는지
  const [initialRaw] = useState(() => readRaw(startKey));
  const stored = useRef(initialRaw); // 이 탭이 마지막으로 읽거나 쓴 임시 저장. 지금 값과 다르면 다른 탭이 쓴 것이다
  const latest = useRef<MemoDraft>(initial ?? EMPTY); // 저장 요청이 끝났을 때 "지금 입력창에 있는 값"을 보려고

  function update(patch: Partial<MemoDraft> | ((now: MemoDraft) => Partial<MemoDraft>), typing = true) {
    const next = { ...latest.current, ...(typeof patch === "function" ? patch(latest.current) : patch) };
    const now = readRaw(key.current);
    const taken = now !== stored.current; // 다른 탭이 이 초안을 고쳤거나 저장했다
    if (isBlank(next)) Object.assign(next, { id: null, tried: [] });
    else if (!next.id || (taken && typing)) Object.assign(next, { id: crypto.randomUUID(), tried: [] }); // 갈라졌으면 다른 메모다
    latest.current = next;
    setDraft(next);
    if (taken && now !== null) {
      // 다른 탭에서 쓰던 초안은 그대로 두고, 이 탭의 글은 다른 칸에 남긴다
      if (!typing) return;
      key.current = slots.find((k) => readRaw(k) === null) ?? key.current;
    }
    const raw = isBlank(next) ? null : JSON.stringify(next);
    stored.current = raw;
    setKept(writeDraft(key.current, raw));
  }

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /** 올라간 사진을 붙인다. 창을 닫은 뒤에 올라간 사진은 버린다 — 그사이 같은 칸에 쓴 다른 메모에 붙지 않게 */
  function addPhoto(path: string) {
    if (mounted.current) update((now) => ({ photos: [...now.photos, path] }));
  }

  /** 저장한 것만 비운다 — 저장하는 사이 더 쓴 글, 그사이 바꾼 위치·공개 설정(다음 메모 것), 그사이 붙인 사진은 남긴다 */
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
      photos: now.photos.filter((x) => !sent.photos.includes(x)),
      id: null,
      tried: [],
    }), false);
  }

  /**
   * 쓰던 글을 저장하고, 됐으면 입력창에서 지운다. toRow = 초안을 DB에 넣을 줄로 바꾸는 함수.
   * split = 지난번에 저장된 메모를 그사이 다른 기기에서 고쳐서, 덮어쓰지 않고 새 메모로 넣었다
   */
  async function send(toRow: (sent: MemoDraft) => Omit<NewNote, "id">): Promise<{ result: NoteSave; split: boolean }> {
    // 다른 탭이 이 초안을 고쳤거나 저장했으면, 저장돼 있는 것이 내가 보낸 글이라고 믿지 않는다 (다르면 새 메모로 남긴다)
    const before = readRaw(key.current) === stored.current ? latest.current.tried : [];
    const row = toRow(latest.current);
    const mark = signOf(row);
    update((now) => ({ id: now.id ?? crypto.randomUUID(), tried: [...new Set([...before, mark])] }), false); // 보내기 전에 적어 둔다
    const sent = latest.current; // 저장을 시작할 때 입력창에 있던 것
    let result = await insertNote(getSupabaseBrowserClient(), { ...row, id: sent.id! }, before);
    const split = result.state === "conflict";
    if (result.state === "conflict") {
      const hidden = !result.theirs.is_public; // 먼저 저장된 메모가 "나만 보기"면 같은 글이 공개된 채 하나 더 생기지 않게 한다
      const id = crypto.randomUUID(); // 새 id도 먼저 남겨 둔다 (이번에도 답을 못 받으면 같은 id로 다시 보내게)
      update({ id, tried: [mark] }, false);
      result = await insertNote(getSupabaseBrowserClient(), { ...row, id, ...(hidden ? { is_public: false } : {}) });
    }
    if (result.state === "saved") clearSent(sent);
    return { result, split };
  }

  // 입력창 아래에 보여 줄 상태
  const status = isBlank(draft)
    ? null
    : initial && draft === initial
      ? "쓰던 메모를 이어서 불러왔어요"
      : kept
        ? "쓰는 중인 메모는 이 기기에 임시로 남아 있어요"
        : null;

  return { draft, update, addPhoto, send, status };
}
