// 이 파일이 하는 일: 로컬 시간대 기반 날짜 문자열 유틸리티
// UTC가 아닌 로컬 시간대로 "YYYY-MM-DD" 문자열을 반환한다.
// ⚠️ CRITICAL: new Date().toISOString().slice(0, 10) 사용 금지
// UTC 기준이라 KST 자정~오전 9시 사이에 어제 날짜가 반환됨 → 항상 toLocalDateStr()을 사용할 것

export function toLocalDateStr(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// "YYYY-MM-DD" → 그 날짜의 로컬 자정 Date
// (new Date("YYYY-MM-DD")는 UTC 자정으로 읽혀서 시간대에 따라 하루 어긋나므로 쓰지 않는다)
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// 그 날짜가 속한 주의 월요일 (YYYY-MM-DD). 이 앱의 한 주는 월요일~일요일이다
export function weekStartOf(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const dayOfWeek = d.getDay(); // 0=일 ~ 6=토
  d.setDate(d.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
  return toLocalDateStr(d);
}

// 두 날짜 문자열 사이의 날 수 (b - a). 글자만으로 계산해서 서버와 브라우저의 시간대가 달라도 결과가 같다
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

// 서버(Cloudflare Workers)는 UTC로 돌아서 한국 시간 자정~오전 9시에는 서버의 "오늘"이 어제다.
// 서버에서 첫 화면을 그릴 때는 이 시간대의 오늘을 쓴다 (이 앱 사용자는 한국에 있다).
export const DEFAULT_TIME_ZONE = "Asia/Seoul";

// 날짜 형식기는 만드는 데 시간이 걸려서 시간대별로 하나만 만들어 다시 쓴다
// (서버가 첫 화면을 그릴 때 완독한 책 수만큼 불린다 — 무료 요금제의 요청당 CPU 시간을 아끼려고)
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

// 주어진 시간대의 오늘(YYYY-MM-DD). 시간대 이름이나 날짜가 잘못됐으면 null
export function todayInTimeZone(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): string | null {
  try {
    let formatter = dateFormatters.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
      dateFormatters.set(timeZone, formatter);
    }
    const parts = formatter.formatToParts(now);
    const get = (type: string) => parts.find((x) => x.type === type)?.value;
    const y = get("year"), m = get("month"), d = get("day");
    return y && m && d ? `${y}-${m}-${d}` : null;
  } catch {
    return null;
  }
}

// 시각(UTC ISO 문자열 등) → 사용자의 날짜(YYYY-MM-DD).
// 브라우저에서는 브라우저 시간대로, 서버(UTC)에서는 기본 시간대(한국)로 바꾼다 — 서버가 그린 첫 화면과 브라우저가 같은 날짜를 보게
export function localDateOfInstant(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (typeof window === "undefined") return todayInTimeZone(DEFAULT_TIME_ZONE, d) ?? toLocalDateStr(d);
  return toLocalDateStr(d);
}
