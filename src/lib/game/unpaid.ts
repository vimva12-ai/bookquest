// 이 파일이 하는 일: 끝나지 않은 저장을 이 기기(localStorage)에 적어 둔다 — 인터넷이 끊기거나 새로고침해도 이어서 마무리하게
// - 독서 기록(PendingLog): 보내기 전에 적고, 책 위치까지 저장된 것을 확인하면 지운다
// - 경험치·골드(Unpaid): 줄 것을 먼저 적고, 준 것을 확인하면 지운다. 구매는 골드를 빼기 전에 "돌려줄 것"으로 적는다
// 마무리는 AppShell의 settleLog·settleItems가 한다. 저장을 보내기 "전에" 적어야 답을 못 받아도 이미 됐는지 대조할 수 있다
import type { ReadingReward } from "@/lib/reading/progress";
import type { EquipmentSlot, EquipmentTier, Genre } from "@/types/database";

export interface Money {
  exp: number;
  gold: number;
}

export interface Unpaid extends Money {
  id: string;
  /** 이걸 주려고 저장을 보낸 값들 — 지금 DB 값이 이 가운데 하나면 이미 준 것이다 (두 번 주지 않게) */
  tried: Money[];
  /** 구매를 되돌리는 골드일 때: 이 장비(또는 더 높은 등급)가 저장돼 있으면 산 것이므로 돌려주지 않는다 */
  unless?: { slot: EquipmentSlot; tier: EquipmentTier };
  /** 골드가 실제로 빠졌는지 아직 모를 때: 빼려고 보낸 값들. 지금 DB 값이 이 가운데 하나가 아니면 빠지지 않은 것이다 */
  taken?: Money[];
  refund?: boolean; // 돌려주는 골드 (알림 문구용)
}

export interface PendingLog {
  id: string; // reading_logs.id
  bookId: string;
  genre: Genre; // 기록할 때의 분야 — 그사이 책의 분야를 바꿨으면 이어서 하지 않고 새로 기록한다
  from: number; // 기록하기 전에 읽은 쪽
  to: number;
  date: string; // 기록한 날짜 (이 기기 기준)
  reward: ReadingReward;
  landed?: boolean; // 책 위치까지 저장됐는지 확실히 알 때
}

const itemsKey = (userId: string) => `bq-unpaid:${userId}`;
const logKey = (userId: string) => `bq-pending-log:${userId}`;

// localStorage를 못 쓰면(사생활 보호 모드·공간 부족) 이 창이 떠 있는 동안만이라도 기억한다
const memory = new Map<string, string>();

function load(key: string): unknown {
  try {
    return JSON.parse(memory.get(key) ?? window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  const raw = value === null ? null : JSON.stringify(value);
  memory.delete(key);
  try {
    if (raw === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, raw);
  } catch {
    if (raw !== null) memory.set(key, raw);
  }
}

export function readUnpaid(userId: string): Unpaid[] {
  const list = load(itemsKey(userId));
  if (!Array.isArray(list)) return [];
  return (list as Partial<Unpaid>[]).filter(
    (x): x is Unpaid => typeof x?.id === "string" && Number.isFinite(x.exp) && Number.isFinite(x.gold) && Array.isArray(x.tried)
  );
}

const writeUnpaid = (userId: string, list: Unpaid[]) => save(itemsKey(userId), list.length > 0 ? list : null);

/** 적어 두고 그 id를 돌려준다 */
export function addUnpaid(userId: string, item: Omit<Unpaid, "id">): string {
  const id = crypto.randomUUID();
  writeUnpaid(userId, [...readUnpaid(userId), { ...item, id }]);
  return id;
}

export function updateUnpaid(userId: string, id: string, change: Partial<Unpaid>) {
  writeUnpaid(userId, readUnpaid(userId).map((x) => (x.id === id ? { ...x, ...change } : x)));
}

export function removeUnpaid(userId: string, id: string) {
  writeUnpaid(userId, readUnpaid(userId).filter((x) => x.id !== id));
}

export function readPendingLog(userId: string): PendingLog | null {
  const log = load(logKey(userId)) as PendingLog | null;
  return log && typeof log.id === "string" && typeof log.bookId === "string" && Number.isFinite(log.to) && log.reward ? log : null;
}

export const writePendingLog = (userId: string, log: PendingLog | null) => save(logKey(userId), log);
