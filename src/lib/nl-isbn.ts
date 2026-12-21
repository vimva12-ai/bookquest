// 이 파일이 하는 일: 국립중앙도서관 ISBN 서지정보 Open API로 도서 페이지 수 조회 — 서버 전용 (NL_CERT_KEY 사용)
//
// 카카오 책 검색은 페이지 수를 주지 않으므로, 책 선택 시 /api/books/page-info 에서 이 함수로 보완한다.
// 키가 없거나, 승인 전이거나, PAGE 값이 비었거나, 오류·타임아웃이면 null (호출부는 커뮤니티 값/직접 입력으로 폴백).
// 이용약관상 결과를 보여주는 화면에 "국립중앙도서관 OpenAPI" 출처를 표시해야 한다 (AddBookForm 힌트에 표시).
// API 명세: https://www.nl.go.kr/NL/contents/N31101030500.do (출력 항목 PAGE = 페이지)

const NL_SEOJI_URL = "https://www.nl.go.kr/seoji/SearchApi.do";
// 검색 응답이 0.5~5초로 들쭉날쭉하다 (2026-12 측정, 한국에서 직접 호출). 책 추가 화면은 이 값을
// 기다리지 않고 따로 받으므로 넉넉히 기다린다. 4초일 때는 운영에서 자주 시간 초과(null)로 끝났다.
const TIMEOUT_MS = 8000;

type NlDoc = Record<string, unknown>;

export async function fetchNlPageCount(isbn: string): Promise<number | null> {
  const certKey = process.env.NL_CERT_KEY;
  if (!certKey) return null;

  const isbn13 = toIsbn13(isbn);
  if (!isbn13) return null;

  const params = new URLSearchParams({
    cert_key: certKey,
    result_style: "json",
    page_no: "1",
    page_size: "10",
    isbn: isbn13,
  });

  try {
    const res = await fetch(`${NL_SEOJI_URL}?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const data: unknown = await res.json();
    const docs = findDocs(data);
    // isbn 파라미터는 우절단 검색이므로 정확히 일치하는 레코드를 우선한다
    const doc = docs.find((d) => String(d.EA_ISBN ?? "").replace(/\D/g, "") === isbn13) ?? docs[0];
    return doc ? parseNlPage(doc.PAGE) : null;
  } catch {
    return null;
  }
}

// 응답의 결과 배열(docs 등)을 찾는다. 오류 응답({ RESULT: "ERROR", ERR_CODE })이면 빈 배열.
function findDocs(data: unknown): NlDoc[] {
  if (!data || typeof data !== "object") return [];
  if ((data as NlDoc).RESULT === "ERROR") return [];
  for (const value of Object.values(data as NlDoc)) {
    if (Array.isArray(value) && value.some((v) => v && typeof v === "object")) {
      return value.filter((v): v is NlDoc => !!v && typeof v === "object");
    }
  }
  return [];
}

// PAGE 값 예: "320 p.", "320p", "320 pp.", "xii, 320 p.", "320쪽", "320" → 320. 없거나 숫자가 없으면 null.
export function parseNlPage(raw: unknown): number | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;

  const withUnit = [...text.matchAll(/(?<!\d)(\d{1,4})\s*(?:(?:pages?|pp?)(?![a-z])|쪽|페이지|면)/gi)].map((m) => Number(m[1]));
  const candidates = withUnit.length > 0 ? withUnit : /^\d{1,4}$/.test(text) ? [Number(text)] : [];
  const pages = candidates.length > 0 ? Math.max(...candidates) : NaN;
  return Number.isInteger(pages) && pages > 0 && pages <= 9999 ? pages : null;
}

// ISBN-10이면 978 접두어로 ISBN-13 변환. 형식이 맞지 않으면 null.
function toIsbn13(isbn: string): string | null {
  const cleaned = isbn.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (/^\d{13}$/.test(cleaned)) return cleaned;
  if (!/^\d{9}[\dX]$/.test(cleaned)) return null;

  const core = `978${cleaned.slice(0, 9)}`;
  const sum = [...core].reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return core + ((10 - (sum % 10)) % 10);
}
