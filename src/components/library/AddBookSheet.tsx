// 이 파일이 하는 일: 책 추가 창 — 카카오 검색으로 고르거나 직접 입력한다. 고르면 쪽수까지 자동으로 채운다
"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Cover, Empty, Segment, Sheet } from "@/components/ui/kit";
import { SheetFooter } from "@/components/notes/SheetFooter";
import { Field, GenrePicker } from "@/components/library/BookForms";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useBackEntries } from "@/lib/back-stack";
import { useSingleRun } from "@/lib/single-run";
import { targetText } from "@/lib/reading/progress";
import type { CommunityBookInfo, Genre } from "@/types/database";

interface KakaoBook {
  title: string;
  authors: string[];
  publisher: string;
  isbn: string;
  thumbnail: string;
  contents: string;
  datetime: string;
}

interface Props {
  userId: string;
  today: string;
  onClose: () => void;
  onAdded: (message: string) => void;
}

// 카카오 API: "8937460440 9788937460449" 형식 → 13자리
function extractIsbn13(isbn: string): string {
  const parts = isbn.trim().split(/\s+/);
  return parts.find((p) => p.length === 13) ?? parts[0] ?? "";
}

const digits = (text: string) => text.replace(/\D/g, "").slice(0, 5);

export function AddBookSheet({ userId, today, onClose, onAdded }: Props) {
  const [step, setStep] = useState<"search" | "form">("search");
  // 입력 화면에서 "뒤로"를 누르면 창을 닫지 않고 검색으로 돌아간다 (적던 내용은 남는다)
  useBackEntries(step === "form" ? 1 : 0, () => {
    if (saving) return false; // 저장하는 동안에는 입력 화면을 떠나지 않는다
    setStep("search");
  });

  // ── 검색 ──
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KakaoBook[] | null>(null); // null = 아직 검색 전
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0); // 더 새 검색이 시작된 뒤 늦게 온 결과 무시

  // 대기 중인 검색(입력 후 0.3초 대기 + 요청 중)을 모두 무효로 만든다
  function cancelPendingSearch() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    searchSeqRef.current++;
    setSearching(false);
  }
  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  function handleQueryChange(q: string) {
    setQuery(q);
    setSearchFailed(false);
    cancelPendingSearch();
    if (!q.trim()) {
      setResults(null);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(() => doSearch(q.trim()), 300);
  }

  async function doSearch(q: string) {
    const seq = ++searchSeqRef.current;
    setSearching(true);
    try {
      const res = await fetch(`/api/books/search?q=${encodeURIComponent(q)}&size=10`);
      if (!res.ok) throw new Error();
      const data: { documents?: KakaoBook[]; error?: string } = await res.json();
      if (data.error) throw new Error(data.error);
      if (seq !== searchSeqRef.current) return;
      setResults(data.documents ?? []);
    } catch {
      if (seq !== searchSeqRef.current) return;
      setSearchFailed(true);
      setResults([]);
    } finally {
      if (seq === searchSeqRef.current) setSearching(false);
    }
  }

  // ── 입력 ──
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [totalPages, setTotalPages] = useState("");
  const [priorPages, setPriorPages] = useState("");
  const [genre, setGenre] = useState<Genre>("wisdom");
  const [status, setStatus] = useState<"reading" | "wishlist">("reading");
  const [isbn, setIsbn] = useState("");
  const [publisher, setPublisher] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [saving, setSaving] = useState(false);
  const once = useSingleRun();
  const [error, setError] = useState("");

  // 쪽수 정보: 커뮤니티 기록 + 국립중앙도서관 공식 쪽수
  const [communityInfo, setCommunityInfo] = useState<CommunityBookInfo | null>(null);
  const [officialPages, setOfficialPages] = useState<number | null>(null);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [officialLoading, setOfficialLoading] = useState(false);
  const selectSeqRef = useRef(0); // 책을 빠르게 바꿔 고를 때 늦게 온 이전 응답 무시
  const pagesTouchedRef = useRef(false); // 사용자가 쪽수를 직접 정했으면 늦게 온 자동 값으로 덮어쓰지 않음

  async function handleSelectBook(book: KakaoBook) {
    setTitle(book.title);
    setAuthor(book.authors.join(", "));
    setPublisher(book.publisher ?? "");
    setCoverUrl(book.thumbnail ?? "");
    setDescription(book.contents ?? "");
    const isbn13 = extractIsbn13(book.isbn);
    setIsbn(isbn13);
    setError("");
    setStep("form");

    // 국립중앙도서관 쪽수 우선, 없으면 커뮤니티 다수결 값.
    // 두 값을 따로 요청한다 — 커뮤니티 값(빠름)은 바로 채우고, 국립중앙도서관 값(0.5~5초)은 오는 대로 채운다.
    // 그사이 사용자가 쪽수를 직접 고쳤으면(pagesTouchedRef) 늦게 온 값으로 덮어쓰지 않는다.
    const seq = ++selectSeqRef.current;
    pagesTouchedRef.current = false;
    setTotalPages(""); // 이전에 고른 책의 쪽수가 남지 않게 (못 찾으면 직접 입력)
    setPriorPages("");
    setCommunityInfo(null);
    setOfficialPages(null);
    if (!isbn13) {
      // 이전 책의 조회가 아직 오는 중이었어도 "찾는 중" 표시가 남지 않게
      setCommunityLoading(false);
      setOfficialLoading(false);
      return;
    }

    let gotOfficial = false;
    const url = (source: "community" | "nl") => `/api/books/page-info?isbn=${encodeURIComponent(isbn13)}&source=${source}`;
    type PageInfoResponse = { data: CommunityBookInfo | null; official_pages?: number | null };
    setCommunityLoading(true);
    setOfficialLoading(true);

    fetch(url("community"))
      .then((res) => res.json() as Promise<PageInfoResponse>)
      .then(({ data }) => {
        if (seq !== selectSeqRef.current) return;
        setCommunityInfo(data);
        // 국립중앙도서관 값이 먼저 왔으면 그쪽이 우선
        if (data?.total_pages && !gotOfficial && !pagesTouchedRef.current) setTotalPages(String(data.total_pages));
      })
      .catch(() => {})
      .finally(() => {
        if (seq === selectSeqRef.current) setCommunityLoading(false);
      });

    fetch(url("nl"))
      .then((res) => res.json() as Promise<PageInfoResponse>)
      .then(({ official_pages }) => {
        if (seq !== selectSeqRef.current || !official_pages) return;
        gotOfficial = true;
        setOfficialPages(official_pages);
        if (!pagesTouchedRef.current) setTotalPages(String(official_pages));
      })
      .catch(() => {}) // 시간 초과·오류 → 커뮤니티 값이나 직접 입력으로
      .finally(() => {
        if (seq === selectSeqRef.current) setOfficialLoading(false);
      });
  }

  // 검색으로 고른 책의 정보(표지·ISBN)가 직접 입력한 다른 책에 붙지 않게 모두 비우고 시작한다
  function startManual() {
    selectSeqRef.current++;
    pagesTouchedRef.current = false;
    setTitle(query.trim());
    setAuthor(""); setTotalPages(""); setPriorPages("");
    setIsbn(""); setPublisher(""); setCoverUrl(""); setDescription("");
    setCommunityInfo(null); setOfficialPages(null);
    setCommunityLoading(false); setOfficialLoading(false);
    setError("");
    setStep("form");
  }

  function pickPages(pages: number) {
    pagesTouchedRef.current = true;
    setTotalPages(String(pages));
  }

  const total = Number(totalPages) || 0;
  const prior = Math.min(Number(priorPages) || 0, Math.max(0, total - 1));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void once(save);
  }

  async function save() {
    // 쪽수가 비어 있으면 저장하지 않는다 (예전에는 1쪽으로 저장되고 커뮤니티에도 공유됐다)
    if (!title.trim() || total < 1) return;
    setSaving(true);
    setError("");
    const ok = await (async () => {
      const { error } = await getSupabaseBrowserClient().from("books").insert({
        user_id: userId,
        title: title.trim(),
        author: author.trim(),
        genre,
        total_pages: total,
        read_pages: status === "reading" ? prior : 0,
        status,
        isbn: isbn || null,
        publisher: publisher.trim() || null,
        cover_url: coverUrl || null,
        description: description || null,
        target_date: status === "reading" ? targetDate || null : null,
      });
      return !error;
    })().catch(() => false);
    if (!ok) {
      // 입력한 내용은 그대로 두고, 커뮤니티 공유도 하지 않는다
      setError("책을 넣지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
      setSaving(false);
      return;
    }
    // 커뮤니티 쪽수 정보에 기여 (ISBN이 있을 때만). 실패해도 책 추가와는 상관없다
    if (isbn) {
      fetch("/api/books/page-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isbn, title: title.trim(), pages: total }),
      }).catch(() => {});
    }
    onAdded(isbn ? "서재에 넣고 쪽수 정보를 나눴어요" : "서재에 넣었어요");
  }

  if (step === "search") {
    return (
      <Sheet title="책 추가" onClose={onClose} variant="full" closeOnOutside={false}>
        <label className="bq-search">
          <Icon name="search" size={20} />
          <input
            autoFocus
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder="제목이나 저자로 검색"
            aria-label="책 검색"
          />
        </label>
        <div aria-live="polite" className="pt-2">
          {searching && !results?.length && <p className="py-9 text-center text-muted">찾고 있어요…</p>}
          {!searching && searchFailed && <Empty>검색에 연결하지 못했어요. 직접 입력할 수 있어요.</Empty>}
          {!searching && !searchFailed && results?.length === 0 && <Empty>검색 결과가 없어요. 직접 입력해 보세요.</Empty>}
          {results?.map((book, i) => (
            <button key={`${book.isbn}-${i}`} type="button" onClick={() => handleSelectBook(book)} className="bq-item">
              <Cover url={book.thumbnail} />
              <span className="min-w-0 flex-1">
                <b className="line-clamp-2">{book.title}</b>
                <span className="mt-0.5 line-clamp-1 text-[13px] text-muted">
                  {[book.authors.join(", "), book.publisher].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Icon name="right" size={16} />
            </button>
          ))}
        </div>
        <button type="button" onClick={startManual} className="bq-outline mt-4 w-full">
          직접 입력하기
        </button>
      </Sheet>
    );
  }

  const candidates = [...(communityInfo?.page_entries ?? [])].sort((a, b) => b.count - a.count).slice(0, 3);
  const showCandidates = candidates.length > 1 || (candidates.length === 1 && candidates[0].pages !== total);

  return (
    <Sheet title="책 추가" onClose={onClose} variant="full" busy={saving} closeOnOutside={false}>
      <form onSubmit={handleSubmit}>
        <button type="button" onClick={() => setStep("search")} disabled={saving} className="bq-link">
          <Icon name="left" size={16} />
          다시 검색하기
        </button>
        {/* 저장하는 동안 폼 전체를 잠근다 */}
        <fieldset disabled={saving} className="min-w-0">
          {coverUrl && (
            <div className="mt-1 flex items-center gap-4">
              <Cover url={coverUrl} width={64} />
              <p className="min-w-0 text-[13px] text-muted">
                {publisher && <span className="block">{publisher}</span>}
                {isbn && <span className="block">ISBN {isbn}</span>}
              </p>
            </div>
          )}
          <Field label="책 제목">
            <input className="bq-input font-normal" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <Field label="저자" hint="(선택)">
            <input className="bq-input font-normal" value={author} onChange={(e) => setAuthor(e.target.value)} />
          </Field>
          {!isbn && (
            <Field label="출판사" hint="(선택)">
              <input className="bq-input font-normal" value={publisher} onChange={(e) => setPublisher(e.target.value)} />
            </Field>
          )}

          <Field label="전체 쪽수">
            <input
              className="bq-input font-normal"
              type="text"
              inputMode="numeric"
              value={totalPages}
              onChange={(e) => {
                pagesTouchedRef.current = true;
                setTotalPages(digits(e.target.value));
              }}
              required
            />
          </Field>
          <div className="text-[13px] text-muted" aria-live="polite">
            {(communityLoading || (officialLoading && !officialPages)) && (
              <p className="mt-1.5">쪽수를 찾고 있어요. 기다리지 않고 직접 적어도 돼요.</p>
            )}
            {officialPages && (
              <div className="mt-1 flex min-h-11 items-center justify-between gap-2.5">
                {/* 이용약관: 결과 노출 화면에 "국립중앙도서관 OpenAPI" 출처 표시 필수 */}
                <span>국립중앙도서관 기준 {officialPages}쪽 (출처: 국립중앙도서관 OpenAPI)</span>
                {total !== officialPages && (
                  <button type="button" onClick={() => pickPages(officialPages)} className="bq-link !text-accent flex-none">적용</button>
                )}
              </div>
            )}
            {candidates.length > 0 && (
              <div className="mt-1">
                <p>다른 독서가 {communityInfo?.contributor_count}명이 적은 쪽수</p>
                {showCandidates && (
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {candidates.map((c) => (
                      <button
                        key={c.pages}
                        type="button"
                        aria-pressed={total === c.pages}
                        onClick={() => pickPages(c.pages)}
                        className={`min-h-11 rounded border px-3 ${total === c.pages ? "border-accent text-accent" : "border-line"}`}
                      >
                        {c.pages}쪽 · {c.count}명
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {isbn && !communityLoading && !officialLoading && !communityInfo && !officialPages && (
              <p className="mt-1.5">쪽수를 찾지 못했어요. 책 맨 뒷장에서 확인해 주세요.</p>
            )}
          </div>

          <p className="mb-1.5 mt-4 text-sm font-semibold">장르와 능력치</p>
          <GenrePicker value={genre} onChange={setGenre} />

          <p className="mb-1.5 mt-4 text-sm font-semibold">상태</p>
          <Segment
            label="독서 상태"
            value={status}
            onChange={setStatus}
            options={[
              { id: "reading", label: "읽는 중" },
              { id: "wishlist", label: "읽을 책" },
            ]}
          />

          {status === "reading" && (
            <>
              <Field label="이미 읽은 쪽수" hint="(선택)">
                <input
                  className="bq-input font-normal"
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={priorPages}
                  onChange={(e) => setPriorPages(digits(e.target.value))}
                />
              </Field>
              {prior > 0 && <p className="mt-1.5 text-[13px] text-muted">앱에 넣기 전에 읽은 {prior}쪽은 경험치·골드에 들어가지 않아요.</p>}
              <Field label="완독 목표일" hint="(선택)">
                <input className="bq-input font-normal" type="date" value={targetDate} min={today} onChange={(e) => setTargetDate(e.target.value)} />
              </Field>
              {targetDate && total > 0 && <p className="mt-1.5 text-[13px] text-muted">{targetText(targetDate, total - prior, today)}</p>}
            </>
          )}
        </fieldset>
        <SheetFooter>
          {error && <p role="alert" className="mb-2 text-danger">{error}</p>}
          <button type="submit" disabled={saving || !title.trim() || total < 1} className="bq-btn w-full">
            {saving ? "넣고 있어요…" : "서재에 넣기"}
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}
