// 이 파일이 하는 일: 책 메모의 위치(쪽수 또는 퍼센트) 표시·입력값 읽기
// 전자책은 쪽수가 없거나 기기마다 달라서 "37%"처럼 적을 수 있다. 한 메모에는 둘 중 하나만 (DB CHECK reading_notes_percent_check)

export type PositionUnit = "page" | "percent";

export interface MemoPosition {
  page: number | null;
  percent: number | null;
}

const MAX_PAGE = 99999; // 커넥터 DB 함수와 같은 범위

/** 화면 표시: "p.98" / "37%" / 위치가 없으면 null. 0%도 위치다 (percent 칸이 없는 DB에서는 undefined) */
export function positionLabel(note: { page: number | null; percent?: number | null }): string | null {
  if (note.page) return `p.${note.page}`;
  if (note.percent !== null && note.percent !== undefined) return `${note.percent}%`;
  return null;
}

/** 수정 창에 채워 넣을 값 */
export function positionInputOf(note: { page: number | null; percent?: number | null }): { unit: PositionUnit | null; text: string } {
  if (note.page) return { unit: "page", text: String(note.page) };
  if (note.percent !== null && note.percent !== undefined) return { unit: "percent", text: String(note.percent) };
  return { unit: null, text: "" };
}

/**
 * 입력값 → 저장할 값. 비어 있으면 위치 없음, 숫자가 이상하면 사용자에게 보여 줄 문장(error)을 돌려준다.
 * "37%"처럼 %까지 적었으면 단위가 "쪽"이어도 퍼센트로 본다 (붙여 넣었을 때 37쪽으로 바뀌지 않게)
 */
export function parsePosition(pickedUnit: PositionUnit, text: string): MemoPosition | { error: string } {
  const raw = text.trim();
  const unit = raw.endsWith("%") ? "percent" : pickedUnit;
  const t = raw.replace(/%$/, "").trim();
  if (!raw) return { page: null, percent: null }; // "%"만 남긴 것은 비운 것이 아니라 잘못 적은 것으로 본다
  const n = /^\d{1,5}$/.test(t) ? Number(t) : NaN;
  if (unit === "percent") {
    return n >= 0 && n <= 100 ? { page: null, percent: n } : { error: "퍼센트는 0~100 사이의 숫자로, 소수점 없이 적어 주세요" };
  }
  return n >= 1 && n <= MAX_PAGE ? { page: n, percent: null } : { error: "쪽수는 1 이상의 숫자로 적어 주세요" };
}

/** 처음 보여 줄 단위: 이 책에서 가장 최근에 위치를 적은 메모와 같은 단위 (전자책이면 매번 %로 바꾸지 않게). 없으면 쪽 */
export function usualUnit(notes: { page: number | null; percent?: number | null; created_at: string }[]): PositionUnit {
  let latest: { unit: PositionUnit; at: string } | null = null;
  for (const n of notes) {
    const { unit } = positionInputOf(n);
    if (unit && (!latest || n.created_at > latest.at)) latest = { unit, at: n.created_at };
  }
  return latest?.unit ?? "page";
}
