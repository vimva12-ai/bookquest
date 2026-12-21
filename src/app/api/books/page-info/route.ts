// 이 파일이 하는 일: 페이지 정보 조회(GET: 커뮤니티 + 국립중앙도서관 공식 페이지 수) / 커뮤니티 기여(POST)
import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { fetchNlPageCount } from "@/lib/nl-isbn";

interface PageEntry {
  pages: number;
  count: number;
}

// 응답: { data: CommunityBookInfo | null, official_pages: number | null } — official_pages 출처는 국립중앙도서관
// ?source=community → 커뮤니티 값만 (빠름) / ?source=nl → 국립중앙도서관 값만 (느림, 수 초) / 없음 → 둘 다
// 국립중앙도서관 검색은 0.5~5초로 들쭉날쭉해서(2026-12 측정), 책 추가 화면은 두 요청을 따로 보내
// 커뮤니티 값을 먼저 채우고 도서관 값은 오는 대로 채운다.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const isbn = searchParams.get("isbn");
  const source = searchParams.get("source");

  if (!isbn) {
    return NextResponse.json({ data: null, official_pages: null });
  }

  const wantCommunity = source !== "nl";
  const wantOfficial = source !== "community";
  const [community, officialPages] = await Promise.all([
    wantCommunity
      ? getSupabaseServerClient().then((supabase) =>
          supabase.from("community_book_info").select("*").eq("isbn", isbn).maybeSingle()
        )
      : null,
    wantOfficial ? fetchNlPageCount(isbn) : null,
  ]);

  return NextResponse.json({
    data: community && !community.error ? community.data ?? null : null,
    official_pages: officialPages,
  });
}

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();

  // 인증 확인
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { isbn, title, pages } = body as { isbn: string; title: string; pages: number };

  if (!isbn || !pages || pages < 1 || pages > 9999) {
    return NextResponse.json({ error: "Invalid data" }, { status: 400 });
  }

  // 기존 레코드 조회
  const { data: existing } = await supabase
    .from("community_book_info")
    .select("*")
    .eq("isbn", isbn)
    .maybeSingle();

  if (!existing) {
    // 신규 생성
    await supabase.from("community_book_info").insert({
      isbn,
      title,
      total_pages: pages,
      page_entries: [{ pages, count: 1 }],
      contributor_count: 1,
    });
  } else {
    const entries: PageEntry[] = existing.page_entries ?? [];
    const existingEntry = entries.find((e) => e.pages === pages);

    let newEntries: PageEntry[];
    if (existingEntry) {
      // 기존 값의 count +1
      newEntries = entries.map((e) =>
        e.pages === pages ? { ...e, count: e.count + 1 } : e
      );
    } else {
      // 이상치 체크: 현재 total_pages 대비 ±50% 초과 시 추천에서 제외
      const current = existing.total_pages ?? pages;
      const isOutlier = Math.abs(pages - current) / current > 0.5;
      if (isOutlier) {
        newEntries = entries; // 이상치는 추가하지 않음
      } else {
        newEntries = [...entries, { pages, count: 1 }];
      }
    }

    // total_pages = 가장 많이 입력된 값 (다수결)
    const newTotalPages =
      newEntries.length > 0
        ? newEntries.reduce((best, e) => (e.count > best.count ? e : best), newEntries[0]).pages
        : pages;

    await supabase
      .from("community_book_info")
      .update({
        total_pages: newTotalPages,
        page_entries: newEntries,
        contributor_count: (existing.contributor_count ?? 1) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("isbn", isbn);
  }

  return NextResponse.json({ success: true });
}
