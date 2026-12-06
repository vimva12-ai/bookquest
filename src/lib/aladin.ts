// 이 파일이 하는 일: 알라딘 Open API(ItemLookUp)로 ISBN의 공식 쪽수 조회 — 서버 전용 (ALADIN_TTB_KEY 사용)
//
// 카카오 책 검색은 페이지 수를 주지 않으므로, 책 선택 시 /api/books/page-info 에서 이 함수로 보완한다.
// 키가 없거나, 알라딘에 쪽수가 없거나, 네트워크 오류가 나면 null을 돌려준다 (호출부는 커뮤니티 값/직접 입력으로 폴백).

const ALADIN_LOOKUP_URL = "https://www.aladin.co.kr/ttb/api/ItemLookUp.aspx";
const TIMEOUT_MS = 4000;

interface AladinLookupResponse {
  item?: Array<{ subInfo?: { itemPage?: number | string } }>;
  errorCode?: number;
  errorMessage?: string;
}

export async function fetchAladinPageCount(isbn: string): Promise<number | null> {
  const ttbKey = process.env.ALADIN_TTB_KEY;
  if (!ttbKey) return null;

  const cleaned = isbn.replace(/[^0-9Xx]/g, "");
  if (cleaned.length !== 10 && cleaned.length !== 13) return null;

  const params = new URLSearchParams({
    ttbkey: ttbKey,
    itemIdType: cleaned.length === 13 ? "ISBN13" : "ISBN",
    ItemId: cleaned,
    output: "js",
    Version: "20131101",
  });

  try {
    const res = await fetch(`${ALADIN_LOOKUP_URL}?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const data = parseAladinJson(await res.text());
    if (!data || data.errorCode) return null;

    const pages = Number(data.item?.[0]?.subInfo?.itemPage);
    return Number.isInteger(pages) && pages > 0 && pages <= 9999 ? pages : null;
  } catch {
    return null;
  }
}

// 알라딘 output=js 응답은 가끔 JSON에 없는 \' 이스케이프나 끝 세미콜론을 포함한다.
function parseAladinJson(text: string): AladinLookupResponse | null {
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(text.replace(/\\'/g, "'").trim().replace(/;$/, ""));
    } catch {
      return null;
    }
  }
}
