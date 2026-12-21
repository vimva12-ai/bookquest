// 이 파일이 하는 일: 커넥터로 받은 제목·본문·태그를 Book Quest 메모 본문 하나로 합치고, 시각을 한국 시간으로 보여 준다
// 앱 메모(reading_notes)에는 본문(content) 칸만 있으므로 제목은 첫 줄, 태그는 마지막 줄 #태그로 넣는다.
// (사용자 결정 2026-12-21: DB에 칸을 추가하지 않고 본문에 합친다)

/** mcp_add_memo DB 함수의 본문 최대 길이와 같다 */
export const MAX_MEMO_LENGTH = 5000;
export const MAX_TITLE_LENGTH = 100;
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;

/**
 * 글자 수 (DB의 length()와 같은 기준).
 * JS의 .length는 이모지를 2로 세서 DB보다 엄격해지므로 코드 포인트로 센다.
 */
export function charLength(text: string): number {
  return Array.from(text).length;
}

/** "#독서 기록" → "독서_기록" (앞의 #는 빼고, 띄어쓰기는 _로 바꿔 태그 하나로 유지) */
export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").trim().replace(/\s+/g, "_");
}

/**
 * 제목
 * 본문
 *
 * #태그1 #태그2
 */
export function composeMemo(text: string, title?: string, tags?: string[]): string {
  const body = text.trim();
  const head = title?.replace(/\s+/g, " ").trim(); // 제목은 반드시 한 줄 (줄바꿈은 띄어쓰기로)
  const tagLine = [...new Set((tags ?? []).map(normalizeTag).filter(Boolean))].map((t) => `#${t}`).join(" ");

  let memo = head ? `${head}\n${body}` : body;
  if (tagLine) memo += `\n\n${tagLine}`;
  return memo;
}

/** ISO 시각 → "2026-12-21 11:40 (KST)" */
export function formatKst(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} (KST)`;
}
