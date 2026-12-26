// 이 파일이 하는 일: 다른 앱에서 "공유"로 보낸 글을 메모 입력창까지 옮기기
// 휴대폰 공유 → POST /share (src/app/share/route.ts) → 이 기기에 잠깐 적어 두고 첫 화면으로 → AppShell이 꺼내 빠른 메모 창을 연다
// 저장은 하지 않는다: 입력창(임시 저장)에 넣어 둘 뿐이고, 사용자가 읽어 보고 직접 저장한다
// 로그인이 풀려 있었으면 로그인한 뒤 첫 화면에서 이어진다

export const SHARED_KEY = "bq-shared";
export const SHARED_USER_KEY = "bq-last-user";
export const SHARED_TAB_KEY = "bq-shared-ids"; // sessionStorage — 이 탭에서 받은 글의 id들
export const SHARED_MAX_CHARS = 20_000;
const KEEP_MS = 24 * 60 * 60 * 1000; // 하루가 지난 것은 버린다 (잊고 있던 글이 갑자기 뜨지 않게)

/** 제목·본문·주소를 한 글로 합친다. 앱마다 넣는 칸이 달라서 같은 글이 두 번 들어가지 않게 거른다 */
export function joinShared(parts: { title?: string; text?: string; url?: string }): string {
  const text = (parts.text ?? "").trim();
  const out = [text];
  const title = (parts.title ?? "").trim();
  const url = (parts.url ?? "").trim();
  if (title && !text.includes(title)) out.unshift(title);
  if (url && !text.includes(url)) out.push(url);
  const all = out.filter(Boolean).join("\n").replace(/\r\n?/g, "\n"); // 폼으로 온 글은 줄바꿈이 \r\n이다
  return all.length > SHARED_MAX_CHARS ? `${all.slice(0, SHARED_MAX_CHARS)}\n\n(글이 길어서 앞부분만 가져왔어요)` : all;
}

interface Shared {
  text: string;
  at: number;
  to?: string | null; // 공유받을 때 이 브라우저를 쓰던 계정 (한 번도 로그인한 적이 없으면 null)
  id?: string;
}

/** 이 브라우저를 쓰는 계정을 적어 둔다 — /share는 로그인을 보지 않으므로, 받은 글이 누구 것인지 이것으로 안다 */
export function rememberUser(userId: string) {
  try {
    window.localStorage.setItem(SHARED_USER_KEY, userId);
  } catch {
    // 적지 못하면 공유받은 글을 다음에 로그인한 사람이 받는다
  }
}

/**
 * 적어 둔 공유 글들을 옮긴다 (로그인하기 전에 여러 번 공유했으면 여러 개). put이 true를 돌려준 것만 지우고, 옮긴 수와 못 옮긴 수를 돌려준다.
 * 다른 계정이 받은 글은 건드리지 않고 그 계정으로 로그인할 때까지 둔다. 하루 지난 것은 버린다.
 * 단, 이 탭에서 받아 그대로 로그인까지 온 글은 지금 로그인한 사람 것이다 (앞사람의 로그인이 풀려 있던 기기에서 공유한 경우)
 */
export function moveShared(userId: string, put: (text: string) => boolean, now = Date.now()): { moved: number; failed: number } {
  const count = { moved: 0, failed: 0 };
  try {
    const raw = window.localStorage.getItem(SHARED_KEY);
    if (!raw) return count;
    const list = (JSON.parse(raw) as Partial<Shared>[]).filter(
      (s) => typeof s?.text === "string" && s.text.trim() && typeof s.at === "number" && Math.abs(now - s.at) < KEEP_MS
    ) as Shared[];
    const here = (window.sessionStorage.getItem(SHARED_TAB_KEY) ?? "").split(",");
    const rest = list.filter((s) => {
      if (s.to && s.to !== userId && !(s.id && here.includes(s.id))) return true;
      if (put(s.text)) {
        count.moved++;
        return false;
      }
      count.failed++;
      s.to = userId; // 이제 주인이 정해졌다 — 같은 탭에서 다른 사람이 로그인해도 넘어가지 않게
      return true;
    });
    if (rest.length > 0) window.localStorage.setItem(SHARED_KEY, JSON.stringify(rest));
    else window.localStorage.removeItem(SHARED_KEY);
    window.sessionStorage.removeItem(SHARED_TAB_KEY);
  } catch {
    // 읽을 수 없는 값이면 다음 공유 때 새로 쓴다
  }
  return count;
}
