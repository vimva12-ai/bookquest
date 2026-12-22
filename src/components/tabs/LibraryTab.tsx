// 이 파일이 하는 일: 서재 탭 — 책 목록 조회·추가(카카오 검색)·페이지 기록·완독 처리
"use client";

import { useState, useRef, useEffect } from "react";
import type { Book, Genre, CommunityBookInfo, ReadingLog, ReadingNote } from "@/types/database";
import { GENRE_INFO } from "@/lib/game/stats";
import { daysBetween, toLocalDateStr } from "@/lib/date";
import { plainNoteText } from "@/lib/wikilinks";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  EXP_PER_PAGE,
  EXP_BONUS_COMPLETE,
  GOLD_PER_PAGE,
  GOLD_BONUS_COMPLETE,
  GOLD_BONUS_FAST_COMPLETE,
} from "@/lib/game/exp";
import { MemoModal } from "@/components/tabs/MemoModal";
import { positionLabel } from "@/lib/memo-position";

// ─── 카카오 API 응답 타입 ────────────────────────────────
interface KakaoBook {
  title: string;
  authors: string[];
  publisher: string;
  isbn: string;
  thumbnail: string;
  contents: string;
  datetime: string;
}

// ─── 책 추가 폼 데이터 타입 ──────────────────────────────
interface BookFormData {
  title: string;
  author: string;
  total_pages: number;
  prior_pages: number;
  genre: Genre;
  isbn: string | null;
  publisher: string | null;
  cover_url: string | null;
  description: string | null;
  target_date: string | null;
}

// ─── 장르 선택 버튼 ─────────────────────────────────────
function GenreChip({
  genre,
  selected,
  onClick,
}: {
  genre: Genre;
  selected: boolean;
  onClick: () => void;
}) {
  const info = GENRE_INFO[genre];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
        selected
          ? "border-transparent text-white"
          : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800"
      }`}
      style={selected ? { backgroundColor: info.color } : {}}
    >
      <span>{info.icon}</span>
      <span>{info.label}</span>
      <span className="opacity-70">({info.stat})</span>
    </button>
  );
}

// ─── 책 삭제 확인 모달 ──────────────────────────────────
function DeleteConfirmModal({
  book,
  memoCount,
  onClose,
  onConfirm,
}: {
  book: Book;
  memoCount: number;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    await onConfirm();
    setDeleting(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#242B24] rounded-2xl p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-bold text-gray-800 dark:text-gray-100 mb-1">📚 책 삭제</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-1 truncate">
          &ldquo;{book.title}&rdquo;을(를) 서재에서 삭제할까요?
        </p>
        <p className="text-xs text-[#5B8C5A] dark:text-[#6BA368] mb-1">
          읽은 페이지 기록과 EXP·골드·스탯은 그대로 유지됩니다.
        </p>
        {/* reading_notes.book_id는 ON DELETE CASCADE. 화면이 열린 뒤 커넥터로 들어온 메모는 개수에 없을 수 있어 0개여도 알린다 */}
        <p className="text-xs text-[#B85C4A] dark:text-[#E08A78] mb-5">
          이 책의 메모{memoCount > 0 ? ` ${memoCount}개` : ""}도 함께 지워지고, 되돌릴 수 없어요.
        </p>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            취소
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="flex-1 py-2.5 bg-[#B85C4A] hover:bg-[#A04030] disabled:opacity-40 text-white rounded-xl text-sm font-medium transition-colors"
          >
            {deleting ? "삭제 중..." : "삭제"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── 책 정보 수정 모달 ──────────────────────────────────
function EditBookModal({
  book,
  onClose,
  onSave,
}: {
  book: Book;
  onClose: () => void;
  onSave: (updates: Partial<Book>) => Promise<void>;
}) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [genre, setGenre] = useState<Genre>(book.genre);
  const [totalPages, setTotalPages] = useState(book.total_pages);
  const [publisher, setPublisher] = useState(book.publisher ?? "");
  const [status, setStatus] = useState<Book["status"]>(book.status);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!title.trim()) return;
    setSaving(true);
    const updates: Partial<Book> = {
      title: title.trim(),
      author: author.trim(),
      genre,
      total_pages: Math.max(book.read_pages, totalPages),
      publisher: publisher.trim() || null,
      status,
    };
    // 완독으로 변경 시 completed_at 설정
    if (status === "complete" && book.status !== "complete") {
      updates.completed_at = new Date().toISOString();
    }
    // 완독 해제 시 completed_at 제거
    if (status !== "complete" && book.status === "complete") {
      updates.completed_at = null;
    }
    await onSave(updates);
    setSaving(false);
  }

  const STATUS_LABELS: Record<Book["status"], string> = {
    reading: "읽는 중",
    complete: "완독",
    wishlist: "읽을 책",
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#242B24] rounded-2xl p-6 shadow-xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-bold text-gray-800 dark:text-gray-100 mb-1">📝 책 정보 수정</h2>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-5 truncate">
          {book.title}
        </p>

        <div className="space-y-3">
          {/* 제목 */}
          <div>
            <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1.5">
              책 제목 *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
            />
          </div>

          {/* 저자 */}
          <div>
            <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1.5">
              저자
            </label>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
            />
          </div>

          {/* 출판사 */}
          <div>
            <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1.5">
              출판사
            </label>
            <input
              type="text"
              value={publisher}
              onChange={(e) => setPublisher(e.target.value)}
              className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
            />
          </div>

          {/* 전체 페이지 */}
          <div>
            <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-1.5">
              전체 페이지
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={Math.max(1, book.read_pages)}
                value={totalPages || ""}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setTotalPages(Number(e.target.value))}
                className="flex-1 border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
              />
              <span className="text-sm text-gray-400">페이지</span>
            </div>
            {book.read_pages > 0 && (
              <p className="text-xs text-gray-400 dark:text-gray-600 mt-1 pl-1">
                현재 {book.read_pages}p 읽음 — 전체 페이지는 이보다 작을 수 없어요
              </p>
            )}
          </div>

          {/* 장르 */}
          <div>
            <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-2">
              장르
            </label>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(GENRE_INFO) as Genre[]).map((g) => (
                <GenreChip
                  key={g}
                  genre={g}
                  selected={genre === g}
                  onClick={() => setGenre(g)}
                />
              ))}
            </div>
          </div>

          {/* 독서 상태 */}
          <div>
            <label className="text-xs font-medium text-gray-600 dark:text-gray-400 block mb-2">
              독서 상태
            </label>
            <div className="flex gap-2">
              {(["reading", "wishlist", "complete"] as Book["status"][]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={`flex-1 py-2 rounded-xl text-xs font-medium border transition-colors ${
                    status === s
                      ? "bg-[#3D5A3E] text-white border-[#3D5A3E]"
                      : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
                  }`}
                >
                  {STATUS_LABELS[s]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            취소
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !title.trim()}
            className="flex-1 py-2.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white rounded-xl text-sm font-medium transition-colors"
          >
            {saving ? "저장 중..." : "저장"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── 목표 날짜 → 하루 목표 페이지 계산 ──────────────────
// today: 오늘(로컬 YYYY-MM-DD). 날짜 글자끼리 계산해서 서버(UTC)에서 그릴 때와 브라우저에서 그릴 때 결과가 같다
function calcDailyTarget(book: Book, today: string): { pagesPerDay: number; daysLeft: number } | null {
  if (!book.target_date || book.status === "complete") return null;
  const remaining = book.total_pages - book.read_pages;
  if (remaining <= 0) return null;
  const daysLeft = daysBetween(today, book.target_date); // target_date는 DATE 칸이라 "YYYY-MM-DD" 그대로다
  // daysLeft: 0 = 오늘 마감, >0 = N일 남음, <0 = 초과
  // 목표일 당일도 읽는 날로 포함하므로 (daysLeft + 1)일로 나눔
  return { pagesPerDay: daysLeft >= 0 ? Math.ceil(remaining / (daysLeft + 1)) : -1, daysLeft };
}

// ─── 책 카드 ────────────────────────────────────────────
function BookCard({
  book,
  todayPagesRead,
  onRecordPage,
  onDeleteBook,
  onMemo,
  onSetTargetDate,
  onEditBook,
  memoCount,
  latestMemo,
  today,
}: {
  book: Book;
  todayPagesRead: number;
  today: string;
  memoCount: number;
  latestMemo?: ReadingNote;
  onRecordPage: (book: Book) => void;
  onDeleteBook: (book: Book) => void;
  onMemo: (book: Book) => void;
  onSetTargetDate: (book: Book) => void;
  onEditBook: (book: Book) => void;
}) {
  const info = GENRE_INFO[book.genre];
  const progress = book.total_pages > 0 ? (book.read_pages / book.total_pages) * 100 : 0;
  const isComplete = book.status === "complete";
  const dailyTarget = calcDailyTarget(book, today);

  // 오늘 목표 문구 (목표일이 있을 때만)
  const targetText = !dailyTarget
    ? null
    : dailyTarget.daysLeft < 0
    ? `⚠️ 목표일 초과 — 하루 ${dailyTarget.pagesPerDay < 0 ? "??" : dailyTarget.pagesPerDay}p`
    : dailyTarget.daysLeft === 0
    ? todayPagesRead >= dailyTarget.pagesPerDay
      ? `✅ 오늘 마감 · 목표 달성! (${todayPagesRead}/${dailyTarget.pagesPerDay}p)`
      : `📅 오늘 마감 · 하루 ${dailyTarget.pagesPerDay}p`
    : todayPagesRead >= dailyTarget.pagesPerDay
    ? `✅ 오늘 목표 달성! (${todayPagesRead}/${dailyTarget.pagesPerDay}p)`
    : todayPagesRead > 0
    ? `🎯 ${dailyTarget.daysLeft}일 남음 · 하루 ${dailyTarget.pagesPerDay}p (오늘 ${todayPagesRead}p 완료)`
    : `🎯 ${dailyTarget.daysLeft}일 남음 · 하루 ${dailyTarget.pagesPerDay}p`;
  const targetColor = !dailyTarget
    ? ""
    : dailyTarget.daysLeft < 0
    ? "text-red-500 dark:text-red-400"
    : todayPagesRead >= dailyTarget.pagesPerDay
    ? "text-[#3D5A3E] dark:text-[#6BA368]"
    : dailyTarget.daysLeft <= 3
    ? "text-amber-600 dark:text-amber-400"
    : "text-[#5B8C5A] dark:text-[#6BA368]";

  return (
    <div
      className={`bg-white dark:bg-[#242B24] rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-gray-800 transition-all ${
        isComplete ? "opacity-60" : ""
      }`}
    >
      {/* 윗줄: 표지 · 제목/저자/장르 · 기록 버튼 */}
      <div className="flex items-start gap-3">
        {book.cover_url ? (
          <img
            src={book.cover_url}
            alt={book.title}
            className="w-10 h-14 object-cover rounded-lg flex-shrink-0"
          />
        ) : (
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-xl flex-shrink-0"
            style={{ backgroundColor: info.color + "20" }}
          >
            {info.icon}
          </div>
        )}

        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-gray-800 dark:text-gray-100 text-[15px] leading-snug truncate">
            {book.title}
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
            {book.author}
            {book.publisher && <span className="ml-1 opacity-80">· {book.publisher}</span>}
          </p>
          <span
            className="inline-block text-[10px] px-2 py-0.5 rounded-full font-medium text-white mt-1.5"
            style={{ backgroundColor: info.color }}
          >
            {info.label} · {info.stat}
          </span>
        </div>

        {!isComplete && book.status === "reading" && (
          <button
            onClick={() => onRecordPage(book)}
            className="flex-shrink-0 px-3.5 py-2 bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white text-xs font-semibold rounded-xl transition-colors"
          >
            기록
          </button>
        )}
        {isComplete && (
          <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400 font-medium">완독 ✓</span>
        )}
      </div>

      {/* 진행 바 — 카드 폭 전체 */}
      <div className="flex items-center gap-2 mt-3">
        <div className="flex-1 h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${progress}%`, backgroundColor: isComplete ? "#9E9E9E" : info.color }}
          />
        </div>
        <span className="text-[11px] text-gray-500 dark:text-gray-400 whitespace-nowrap tabular-nums">
          {book.read_pages} / {book.total_pages}p · {Math.round(progress)}%
        </span>
      </div>
      {targetText && <p className={`text-[11px] mt-1 font-medium ${targetColor}`}>{targetText}</p>}

      {/* 메모 영역 — 메모 개수 + 최근 메모 한 줄. 누르면 메모 창 (예전엔 작은 "메모" 글자뿐이었다) */}
      <button
        onClick={() => onMemo(book)}
        className="mt-3 w-full min-h-11 text-left rounded-xl bg-[#3D5A3E]/[0.06] dark:bg-[#6BA368]/10 hover:bg-[#3D5A3E]/10 dark:hover:bg-[#6BA368]/15 px-3 py-2 transition-colors"
      >
        {memoCount > 0 && latestMemo ? (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#3D5A3E] dark:text-[#6BA368]">📝 메모 {memoCount}개</span>
              <span className="text-xs text-[#5B8C5A] dark:text-[#6BA368]">열기 ›</span>
            </span>
            <span className="block text-[13px] leading-5 text-gray-600 dark:text-gray-300 truncate mt-0.5">
              {positionLabel(latestMemo) ? <span className="text-gray-500 dark:text-gray-400">{positionLabel(latestMemo)} · </span> : null}
              {plainNoteText(latestMemo.content)}
            </span>
          </>
        ) : (
          <span className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#3D5A3E] dark:text-[#6BA368]">＋ 첫 메모 남기기</span>
            <span className="text-xs text-gray-500 dark:text-gray-400">기억하고 싶은 문장·생각</span>
          </span>
        )}
      </button>

      {/* 아랫줄: 목표일 · 수정 · 삭제 */}
      <div className="flex items-center justify-between mt-1.5 -mb-1">
        {!isComplete ? (
          <button
            onClick={() => onSetTargetDate(book)}
            className={`text-xs py-1.5 transition-colors ${
              book.target_date
                ? "text-[#5B8C5A] dark:text-[#6BA368] hover:text-[#3D5A3E]"
                : "text-gray-500 dark:text-gray-400 hover:text-[#5B8C5A] dark:hover:text-[#6BA368]"
            }`}
          >
            {book.target_date ? `📅 목표일 ${book.target_date.slice(5).replace("-", "/")}` : "📅 목표일 정하기"}
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3">
          <button
            onClick={() => onEditBook(book)}
            className="text-xs py-1.5 text-gray-500 dark:text-gray-400 hover:text-[#5B8C5A] dark:hover:text-[#6BA368] transition-colors"
          >
            수정
          </button>
          <button
            onClick={() => onDeleteBook(book)}
            className="text-xs py-1.5 text-[#B85C4A]/80 dark:text-[#C97060]/80 hover:text-[#B85C4A] dark:hover:text-[#C97060] transition-colors"
          >
            삭제
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── 목표일 설정 모달 ───────────────────────────────────
function TargetDateModal({
  book,
  onClose,
  onSave,
}: {
  book: Book;
  onClose: () => void;
  onSave: (targetDate: string | null) => Promise<void>;
}) {
  const [targetDate, setTargetDate] = useState(book.target_date ?? "");
  const [saving, setSaving] = useState(false);

  const todayMs = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  const targetMs = targetDate ? (() => { const d = new Date(targetDate); d.setHours(0, 0, 0, 0); return d.getTime(); })() : null;
  const daysLeft = targetMs !== null ? Math.ceil((targetMs - todayMs) / (1000 * 60 * 60 * 24)) : null;
  const remaining = book.total_pages - book.read_pages;
  const pagesPerDay = (daysLeft !== null && daysLeft >= 0 && remaining > 0)
    ? Math.ceil(remaining / (daysLeft + 1))
    : null;

  async function handleSave() {
    setSaving(true);
    await onSave(targetDate || null);
    setSaving(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#242B24] rounded-2xl p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-bold text-gray-800 dark:text-gray-100 mb-1">완독 목표일</h2>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-5 truncate">📖 {book.title}</p>

        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          남은 페이지{" "}
          <span className="font-bold text-[#3D5A3E] dark:text-[#6BA368]">
            {Math.max(0, remaining)}p
          </span>
          {" "}· 전체 {book.total_pages}p
        </p>

        <label className="block mb-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-1.5">
            목표 완독일
          </span>
          <input
            type="date"
            value={targetDate}
            min={toLocalDateStr()}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
          />
        </label>

        {targetDate && daysLeft !== null && (
          <p className={`text-sm mb-5 font-medium ${
            daysLeft < 0
              ? "text-red-500 dark:text-red-400"
              : daysLeft === 0
              ? "text-amber-500 dark:text-amber-400"
              : daysLeft <= 3
              ? "text-amber-500 dark:text-amber-400"
              : "text-[#5B8C5A] dark:text-[#6BA368]"
          }`}>
            {daysLeft < 0
              ? "⚠️ 이미 지난 날짜예요"
              : daysLeft === 0
              ? pagesPerDay !== null
                ? `📅 오늘 마감 · 하루 ${pagesPerDay}p씩 읽으면 완독!`
                : `📅 오늘 마감`
              : pagesPerDay !== null
              ? `🎯 ${daysLeft}일 남음 · 하루 ${pagesPerDay}p씩 읽으면 완독!`
              : `🎯 ${daysLeft}일 남음`}
          </p>
        )}
        {!targetDate && <div className="mb-5" />}

        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            취소
          </button>
          {book.target_date && (
            <button
              onClick={async () => { setSaving(true); await onSave(null); setSaving(false); }}
              disabled={saving}
              className="px-4 py-2.5 border border-red-200 dark:border-red-800 text-red-500 dark:text-red-400 rounded-xl text-sm hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-40"
            >
              삭제
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={saving || !targetDate}
            className="flex-1 py-2.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white rounded-xl text-sm font-medium transition-colors"
          >
            {saving ? "저장 중..." : "저장"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── 페이지 기록 모달 ───────────────────────────────────
function RecordPageModal({
  book,
  onClose,
  onSave,
}: {
  book: Book;
  onClose: () => void;
  onSave: (toPage: number, targetDate: string | null) => Promise<void>;
}) {
  // 입력 방식: 페이지 번호 또는 전체 대비 % (예: 25% → 전체 200p 중 50p까지 읽음)
  const [inputMode, setInputMode] = useState<"page" | "percent">("page");
  const [pageInput, setPageInput] = useState(0);
  const [percentInput, setPercentInput] = useState("");
  const [targetDate, setTargetDate] = useState(book.target_date ?? "");
  const [saving, setSaving] = useState(false);

  const canUsePercent = book.total_pages > 0;
  const currentPercent = canUsePercent ? Math.round((book.read_pages / book.total_pages) * 100) : 0;

  // % 입력 → 페이지 환산 (소수점 반올림). 차이(새로 읽은 페이지)는 아래 newPages에서 계산된다.
  function percentToPage(pctStr: string): number {
    const pct = Number(pctStr);
    if (pctStr === "" || !Number.isFinite(pct) || !canUsePercent) return 0;
    return Math.round((book.total_pages * Math.min(Math.max(pct, 0), 100)) / 100);
  }

  const toPage = inputMode === "page" ? pageInput : percentToPage(percentInput);

  function switchMode(next: "page" | "percent") {
    if (next === inputMode) return;
    if (next === "percent") {
      setPercentInput(
        pageInput > 0 && canUsePercent
          ? String(Math.round((pageInput / book.total_pages) * 1000) / 10)
          : ""
      );
    } else {
      setPageInput(toPage);
    }
    setInputMode(next);
  }

  const newPages = Math.max(0, toPage - book.read_pages);
  const willComplete = toPage >= book.total_pages;
  const expGain = newPages * EXP_PER_PAGE + (willComplete ? EXP_BONUS_COMPLETE : 0);
  const goldGain = newPages * GOLD_PER_PAGE + (willComplete ? GOLD_BONUS_COMPLETE : 0);

  // 목표 날짜 기준 하루 페이지 계산 (현재 입력값 기준)
  const remainingAfter = Math.max(0, book.total_pages - Math.min(toPage || book.read_pages, book.total_pages));
  const todayMs = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  const targetMs = targetDate ? (() => { const d = new Date(targetDate); d.setHours(0, 0, 0, 0); return d.getTime(); })() : null;
  const daysLeft = targetMs !== null ? Math.ceil((targetMs - todayMs) / (1000 * 60 * 60 * 24)) : null;
  const pagesPerDay = (daysLeft !== null && daysLeft >= 0 && remainingAfter > 0)
    ? Math.ceil(remainingAfter / (daysLeft + 1))
    : null;

  async function handleSave() {
    if (newPages <= 0) return;
    setSaving(true);
    await onSave(Math.min(toPage, book.total_pages), targetDate || null);
    setSaving(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#242B24] rounded-2xl p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-bold text-gray-800 dark:text-gray-100 mb-1">페이지 기록</h2>
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-5 truncate">
          📖 {book.title}
        </p>

        {/* 현재 위치 표시 */}
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
          현재 <span className="font-bold text-[#3D5A3E] dark:text-[#6BA368]">{book.read_pages}p</span>
          {canUsePercent && <span className="text-gray-400"> ({currentPercent}%)</span>}{" "}
          · 전체 {book.total_pages}p
        </p>

        {/* 여기까지 읽었어요 */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              여기까지 읽었어요
            </span>
            {canUsePercent && (
              <div className="flex rounded-full border border-gray-200 dark:border-gray-700 p-0.5 text-[11px] font-medium">
                {(["page", "percent"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => switchMode(mode)}
                    className={`px-2.5 py-0.5 rounded-full transition-colors ${
                      inputMode === mode
                        ? "bg-[#3D5A3E] text-white"
                        : "text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
                    }`}
                  >
                    {mode === "page" ? "페이지" : "%"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {inputMode === "page" ? (
              <input
                type="number"
                min={book.read_pages + 1}
                max={book.total_pages}
                value={pageInput || ""}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPageInput(Number(e.target.value))}
                className="flex-1 border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
              />
            ) : (
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="any"
                value={percentInput}
                placeholder={`${currentPercent}`}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPercentInput(e.target.value)}
                className="flex-1 border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
              />
            )}
            <span className="text-sm text-gray-400">{inputMode === "page" ? "페이지" : "%"}</span>
          </div>
          {inputMode === "percent" && percentInput !== "" && (
            <p
              className={`text-xs mt-1.5 pl-1 font-medium ${
                newPages > 0 ? "text-[#5B8C5A] dark:text-[#6BA368]" : "text-gray-400 dark:text-gray-500"
              }`}
            >
              {newPages > 0
                ? `→ ${Math.min(toPage, book.total_pages)}페이지까지 (+${newPages}p)`
                : `→ ${toPage}페이지 · 현재(${book.read_pages}p)보다 앞서야 기록할 수 있어요`}
            </p>
          )}
        </div>

        {/* 완독 목표 날짜 */}
        <label className="block mb-4">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-1.5">
            완독 목표일 <span className="text-xs font-normal text-gray-400">(선택)</span>
          </span>
          <input
            type="date"
            value={targetDate}
            min={toLocalDateStr()}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
          />
          {targetDate && daysLeft !== null && (
            <p className={`text-xs mt-1.5 pl-1 font-medium ${
              daysLeft < 0
                ? "text-red-500 dark:text-red-400"
                : daysLeft <= 3
                ? "text-amber-500 dark:text-amber-400"
                : "text-[#5B8C5A] dark:text-[#6BA368]"
            }`}>
              {daysLeft < 0
                ? "⚠️ 이미 지난 날짜예요"
                : daysLeft === 0
                ? pagesPerDay !== null
                  ? `📅 오늘 마감 · 하루 ${pagesPerDay}p씩 읽으면 완독!`
                  : `📅 오늘 마감`
                : pagesPerDay !== null
                ? `🎯 ${daysLeft}일 남음 · 하루 ${pagesPerDay}p씩 읽으면 완독!`
                : `🎯 ${daysLeft}일 남음`}
            </p>
          )}
        </label>

        {/* 미리보기 */}
        {newPages > 0 && (
          <div className="bg-gradient-to-r from-[#EEF3EE] to-[#EEF0E8] dark:from-[#3D5A3E]/20 dark:to-[#3A2E1A]/20 rounded-xl p-3 mb-5 border border-[#D4E4D4] dark:border-[#3D5A3E]/30">
            <p className="text-xs text-gray-600 dark:text-gray-400 font-medium mb-1">
              📊 {newPages}페이지 읽었습니다!
            </p>
            <div className="flex gap-3">
              <span className="text-xs text-[#3D5A3E] dark:text-[#6BA368] font-bold">
                +{expGain} EXP
              </span>
              <span className="text-xs text-amber-600 dark:text-amber-400 font-bold">
                +{goldGain} Gold
              </span>
              {willComplete && (
                <span className="text-xs text-green-600 dark:text-green-400 font-bold">
                  🎉 완독!
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            취소
          </button>
          <button
            onClick={handleSave}
            disabled={newPages <= 0 || saving}
            className="flex-1 py-2.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white rounded-xl text-sm font-medium transition-colors"
          >
            {saving ? "저장 중..." : "기록하기"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── 커뮤니티 힌트 렌더 ─────────────────────────────────
function renderCommunityHint(info: CommunityBookInfo): string {
  const entries = info.page_entries ?? [];
  const sorted = [...entries].sort((a, b) => b.count - a.count);
  const n = info.contributor_count;

  if (sorted.length === 0) return `📚 ${n}명이 이 책을 기록했어요`;

  if (sorted.length === 1 || (sorted[1] && sorted[0].count > sorted[1].count)) {
    return `📚 다른 독서가 ${n}명이 이 책을 ${sorted[0].pages}p로 기록했어요`;
  }

  return `📚 ${sorted
    .slice(0, 3)
    .map((e) => `${e.pages}p (${e.count}명)`)
    .join(" / ")}`;
}

// ─── ISBN13 추출 ─────────────────────────────────────────
function extractIsbn13(isbnStr: string): string {
  // 카카오 API: "8937460440 9788937460449" 형식
  const parts = isbnStr.trim().split(/\s+/);
  return parts.find((p) => p.length === 13) ?? parts[0] ?? "";
}

// ─── 책 추가 폼 (카카오 검색 + 직접 입력) ────────────────
function AddBookForm({ onAdd, externalOpen, onExternalOpened }: {
  onAdd: (book: BookFormData) => Promise<boolean>; // 저장에 성공하면 true (실패하면 입력을 그대로 둔다)
  externalOpen?: boolean;
  onExternalOpened?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  // 외부에서 열기 요청
  useEffect(() => {
    if (externalOpen) {
      setOpen(true);
      onExternalOpened?.();
      // 폼이 필터 줄 바로 아래에 있으므로, 화면 밖에 있을 때만 살짝 맞춘다
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 100);
    }
  }, [externalOpen, onExternalOpened]);

  // 검색 상태
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KakaoBook[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0); // 취소했거나 더 새 검색이 시작된 뒤 늦게 온 검색 결과 무시

  // 대기 중인 검색(입력 후 0.3초 대기 + 요청 중)을 모두 무효로 만든다
  function cancelPendingSearch() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    searchSeqRef.current++;
    setIsSearching(false);
  }

  // 서재 탭을 떠날 때 남은 검색 대기 타이머 정리
  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  // 폼 필드
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [totalPages, setTotalPages] = useState(0);
  const [priorPages, setPriorPages] = useState(0);
  const [genre, setGenre] = useState<Genre>("wisdom");
  const [isbn, setIsbn] = useState("");
  const [publisher, setPublisher] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");

  // 페이지 정보: 커뮤니티 기록 + 국립중앙도서관 공식 페이지 수
  const [communityInfo, setCommunityInfo] = useState<CommunityBookInfo | null>(null);
  const [officialPages, setOfficialPages] = useState<number | null>(null);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [officialLoading, setOfficialLoading] = useState(false);
  const selectSeqRef = useRef(0); // 책을 빠르게 바꿔 고를 때 늦게 온 이전 응답 무시
  const pagesTouchedRef = useRef(false); // 사용자가 쪽수를 직접 정했으면 늦게 온 자동 값으로 덮어쓰지 않음

  const [saving, setSaving] = useState(false);

  function handleQueryChange(q: string) {
    setQuery(q);
    setSearchFailed(false);
    cancelPendingSearch();
    if (q.trim().length < 1) {
      setResults([]);
      setShowDropdown(false);
      return;
    }
    debounceRef.current = setTimeout(() => doSearch(q), 300);
  }

  async function doSearch(q: string) {
    const seq = ++searchSeqRef.current;
    setIsSearching(true);
    try {
      const res = await fetch(`/api/books/search?q=${encodeURIComponent(q)}&size=10`);
      if (!res.ok) throw new Error();
      const data: { documents?: KakaoBook[]; error?: string } = await res.json();
      if (data.error) throw new Error(data.error);
      if (seq !== searchSeqRef.current) return;
      setResults(data.documents ?? []);
      setShowDropdown(true);
    } catch {
      if (seq !== searchSeqRef.current) return;
      setSearchFailed(true);
      setResults([]);
      setShowDropdown(true);
    } finally {
      if (seq === searchSeqRef.current) setIsSearching(false);
    }
  }

  async function handleSelectBook(book: KakaoBook) {
    setTitle(book.title);
    setAuthor(book.authors.join(", "));
    setPublisher(book.publisher ?? "");
    setCoverUrl(book.thumbnail ?? "");
    setDescription(book.contents ?? "");

    const isbn13 = extractIsbn13(book.isbn);
    setIsbn(isbn13);
    cancelPendingSearch(); // 고른 뒤에 이전 검색 결과가 와서 목록이 다시 열리지 않게
    setShowDropdown(false);

    // 페이지 정보 조회: 국립중앙도서관 페이지 수 우선, 없으면 커뮤니티 다수결 값
    // 두 값을 따로 요청한다 — 커뮤니티 값(빠름)은 바로 채우고, 국립중앙도서관 값(0.5~5초)은 오는 대로 채운다.
    // 그사이 사용자가 쪽수를 직접 고쳤으면(pagesTouchedRef) 늦게 온 값으로 덮어쓰지 않는다.
    const seq = ++selectSeqRef.current;
    pagesTouchedRef.current = false;
    setTotalPages(0); // 이전에 고른 책의 쪽수가 남지 않게 (못 찾으면 직접 입력)
    setPriorPages(0);
    setCommunityInfo(null);
    setOfficialPages(null);
    if (!isbn13) {
      // 이전 책의 조회가 아직 오는 중이었어도 "불러오는 중" 표시가 남지 않게
      setCommunityLoading(false);
      setOfficialLoading(false);
      return;
    }

    let gotOfficial = false;
    const url = (source: "community" | "nl") =>
      `/api/books/page-info?isbn=${encodeURIComponent(isbn13)}&source=${source}`;
    type PageInfoResponse = { data: CommunityBookInfo | null; official_pages?: number | null };

    setCommunityLoading(true);
    setOfficialLoading(true);

    const communityTask = fetch(url("community"))
      .then((res) => res.json() as Promise<PageInfoResponse>)
      .then(({ data }) => {
        if (seq !== selectSeqRef.current) return;
        setCommunityInfo(data);
        // 국립중앙도서관 값이 먼저 왔으면 그쪽이 우선
        if (data?.total_pages && !gotOfficial && !pagesTouchedRef.current) setTotalPages(data.total_pages);
      })
      .catch(() => {
        if (seq === selectSeqRef.current) setCommunityInfo(null);
      })
      .finally(() => {
        if (seq === selectSeqRef.current) setCommunityLoading(false);
      });

    const officialTask = fetch(url("nl"))
      .then((res) => res.json() as Promise<PageInfoResponse>)
      .then(({ official_pages }) => {
        if (seq !== selectSeqRef.current || !official_pages) return;
        gotOfficial = true;
        setOfficialPages(official_pages);
        if (!pagesTouchedRef.current) setTotalPages(official_pages);
      })
      .catch(() => {
        // 시간 초과·오류 → 커뮤니티 값이나 직접 입력으로
      })
      .finally(() => {
        if (seq === selectSeqRef.current) setOfficialLoading(false);
      });

    await Promise.all([communityTask, officialTask]);
  }

  function handleClearSearch() {
    cancelPendingSearch();
    setQuery("");
    setResults([]);
    setShowDropdown(false);
    setSearchFailed(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // 쪽수가 비어 있으면 저장하지 않는다 (예전에는 1쪽으로 저장되고 커뮤니티에도 공유됐다)
    if (!title.trim() || saving || !(totalPages >= 1)) return;
    setSaving(true);
    try {
      const ok = await onAdd({
        title: title.trim(),
        author: author.trim(),
        total_pages: totalPages,
        prior_pages: Math.min(Math.max(0, priorPages), totalPages - 1),
        genre,
        isbn: isbn || null,
        publisher: publisher || null,
        cover_url: coverUrl || null,
        description: description || null,
        target_date: targetDate || null,
      });
      if (ok) resetForm();
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    setTitle(""); setAuthor(""); setTotalPages(0); setPriorPages(0); setGenre("wisdom");
    setIsbn(""); setPublisher(""); setCoverUrl(""); setDescription(""); setTargetDate("");
    setCommunityInfo(null); setOfficialPages(null); setQuery(""); setResults([]);
    setShowDropdown(false); setSearchFailed(false);
    setCommunityLoading(false); setOfficialLoading(false);
    selectSeqRef.current++; // 아직 오는 중인 쪽수 응답은 무시
    pagesTouchedRef.current = false;
    cancelPendingSearch();
    setOpen(false);
  }

  // 닫혀 있을 때는 아무것도 그리지 않는다 — 서재 맨 위 필터 줄의 "+ 추가" 버튼으로 연다
  if (!open) return null;

  return (
    <form
      ref={formRef as React.Ref<HTMLFormElement>}
      onSubmit={handleSubmit}
      className="bg-white dark:bg-[#242B24] rounded-2xl p-4 shadow-sm border border-[#D4E4D4] dark:border-[#3D5A3E]/30"
    >
      {/* 저장하는 동안 폼 전체를 잠근다 — 그사이 고친 내용이 저장 완료 후 초기화로 지워지지 않게 */}
      <fieldset disabled={saving} className="min-w-0">
      <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">새 책 추가</h3>

      {/* ── 검색 바 ── */}
      <div className="relative mb-1">
        <div className="flex items-center gap-2 border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 focus-within:ring-2 focus-within:ring-[#5B8C5A]">
          <span className="text-gray-400 text-sm">🔍</span>
          <input
            type="text"
            placeholder="책 제목으로 검색..."
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onFocus={() => results.length > 0 && setShowDropdown(true)}
            onBlur={() => setTimeout(() => setShowDropdown(false), 150)}
            className="flex-1 bg-transparent text-sm text-gray-800 dark:text-gray-100 placeholder-gray-300 dark:placeholder-gray-600 focus:outline-none"
          />
          {isSearching && (
            <span className="text-xs text-gray-400 whitespace-nowrap">검색 중...</span>
          )}
          {query && !isSearching && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="text-gray-300 dark:text-gray-600 hover:text-gray-500 text-xs"
            >
              ✕
            </button>
          )}
        </div>

        {/* 검색 결과 드롭다운 */}
        {showDropdown && (
          <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-white dark:bg-[#242B24] border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg max-h-60 overflow-y-auto">
            {results.length > 0 ? (
              results.map((book, i) => (
                <button
                  key={i}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectBook(book)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-800 text-left border-b last:border-b-0 border-gray-100 dark:border-gray-700 transition-colors"
                >
                  {book.thumbnail ? (
                    <img
                      src={book.thumbnail}
                      alt=""
                      className="w-8 h-12 object-cover rounded flex-shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-12 bg-gray-100 dark:bg-gray-700 rounded flex items-center justify-center flex-shrink-0 text-sm">
                      📖
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                      {book.title}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 truncate">
                      {book.authors.join(", ")} · {book.publisher}
                    </p>
                  </div>
                </button>
              ))
            ) : searchFailed ? (
              <div className="px-3 py-3 text-xs text-gray-400 text-center">
                검색에 실패했어요. 직접 입력할 수 있어요
              </div>
            ) : (
              <div className="px-3 py-3 text-xs text-gray-400 text-center">
                검색 결과가 없어요. 직접 입력해주세요
              </div>
            )}
          </div>
        )}
      </div>

      {/* 직접 입력 안내 */}
      <p className="text-xs text-gray-400 dark:text-gray-600 mb-3">
        검색 후 선택하거나{" "}
        <button
          type="button"
          onClick={handleClearSearch}
          className="text-[#3D5A3E] dark:text-[#6BA368] underline"
        >
          직접 입력하기
        </button>
      </p>

      <div className="space-y-3">
        {/* 선택된 책 표지 미리보기 */}
        {coverUrl && (
          <div className="flex items-center gap-3 p-2 bg-gray-50 dark:bg-gray-800 rounded-xl">
            <img src={coverUrl} alt={title} className="w-10 h-14 object-cover rounded" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-gray-700 dark:text-gray-300 truncate">{title}</p>
              {publisher && (
                <p className="text-[10px] text-gray-400 dark:text-gray-500">{publisher}</p>
              )}
              {isbn && (
                <p className="text-[10px] text-gray-400 dark:text-gray-500">ISBN {isbn}</p>
              )}
            </div>
          </div>
        )}

        {/* 제목 */}
        <input
          type="text"
          placeholder="책 제목 *"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 placeholder-gray-300 dark:placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
        />

        {/* 저자 */}
        <input
          type="text"
          placeholder="저자"
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 placeholder-gray-300 dark:placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
        />

        {/* 전체 페이지 + 커뮤니티 힌트 */}
        <div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              placeholder="전체 페이지"
              min={1}
              required
              value={totalPages || ""}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                pagesTouchedRef.current = true;
                setTotalPages(Number(e.target.value));
              }}
              className="flex-1 border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
            />
            <span className="text-sm text-gray-400">페이지</span>
          </div>

          {/* 페이지 정보 힌트 (국립중앙도서관 + 커뮤니티) */}
          {(communityLoading || (officialLoading && !officialPages)) && (
            <p className="text-xs text-blue-400 dark:text-blue-300 mt-1.5 pl-1">
              {communityLoading
                ? "페이지 정보 불러오는 중..."
                : "📘 국립중앙도서관에서 쪽수 찾는 중… (몇 초 걸려요, 직접 입력해도 돼요)"}
            </p>
          )}
          {officialPages && (
            <div className="mt-1.5 flex items-center justify-between gap-2 bg-[#EEF3EE] dark:bg-[#3D5A3E]/20 border border-[#D4E4D4] dark:border-[#3D5A3E]/40 rounded-lg px-3 py-2 text-xs text-[#3D5A3E] dark:text-[#6BA368]">
              <span>
                {totalPages === officialPages
                  ? `📘 국립중앙도서관 정보로 ${officialPages}p를 자동 입력했어요`
                  : `📘 국립중앙도서관 기준 ${officialPages}p`}
                {/* 이용약관: 결과 노출 화면에 "국립중앙도서관 OpenAPI" 출처 표시 필수 */}
                <span className="block text-[10px] opacity-70 mt-0.5">출처: 국립중앙도서관 OpenAPI</span>
              </span>
              {totalPages !== officialPages && (
                <button
                  type="button"
                  onClick={() => {
                    pagesTouchedRef.current = true;
                    setTotalPages(officialPages);
                  }}
                  className="shrink-0 px-2 py-0.5 rounded-full border border-[#5B8C5A] text-[10px] font-medium hover:bg-[#5B8C5A] hover:text-white transition-colors"
                >
                  적용
                </button>
              )}
            </div>
          )}
          {communityInfo && (
            <div className="mt-1.5 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800/50 rounded-lg px-3 py-2 text-xs text-blue-700 dark:text-blue-300">
              {renderCommunityHint(communityInfo)}
              {(communityInfo.page_entries.length > 1 ||
                (officialPages !== null && communityInfo.total_pages !== officialPages)) && (
                <div className="mt-1 flex gap-2 flex-wrap">
                  {[...communityInfo.page_entries]
                    .sort((a, b) => b.count - a.count)
                    .slice(0, 3)
                    .map((e) => (
                      <button
                        key={e.pages}
                        type="button"
                        onClick={() => {
                          pagesTouchedRef.current = true;
                          setTotalPages(e.pages);
                        }}
                        className={`px-2 py-0.5 rounded-full border text-[10px] transition-colors ${
                          totalPages === e.pages
                            ? "bg-blue-600 dark:bg-blue-700 text-white border-blue-600"
                            : "border-blue-300 dark:border-blue-700 text-blue-600 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40"
                        }`}
                      >
                        {e.pages}p ({e.count}명)
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
          {!communityLoading && !officialLoading && !communityInfo && !officialPages && isbn && (
            <p className="text-xs text-gray-400 dark:text-gray-600 mt-1.5 pl-1">
              페이지 수를 입력해주세요 (책 뒷면에서 확인 가능)
            </p>
          )}
        </div>

        {/* 이미 읽은 페이지 */}
        <div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              placeholder="이미 읽은 페이지 (선택)"
              min={0}
              max={Math.max(1, totalPages) - 1}
              value={priorPages || ""}
              onChange={(e) => setPriorPages(Number(e.target.value) || 0)}
              className="flex-1 border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 placeholder-gray-300 dark:placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
            />
            <span className="text-sm text-gray-400">페이지</span>
          </div>
          {priorPages > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-1.5 pl-1">
              📖 앱 등록 전 읽은 페이지 — EXP·골드·스탯에 반영되지 않아요
            </p>
          )}
        </div>

        {/* 장르 선택 */}
        <div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">장르 선택</p>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(GENRE_INFO) as Genre[]).map((g) => (
              <GenreChip
                key={g}
                genre={g}
                selected={genre === g}
                onClick={() => setGenre(g)}
              />
            ))}
          </div>
        </div>

        {/* 완독 목표일 */}
        <div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">완독 목표일 <span className="opacity-60">(선택)</span></p>
          <input
            type="date"
            value={targetDate}
            min={toLocalDateStr()}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#2A3229] rounded-xl px-3 py-2.5 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[#5B8C5A]"
          />
          {targetDate && totalPages > 0 && (() => {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const target = new Date(targetDate); target.setHours(0, 0, 0, 0);
            const days = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
            const remaining = Math.max(1, totalPages) - Math.min(priorPages, Math.max(1, totalPages) - 1);
            const ppd = days > 0 ? Math.ceil(remaining / days) : null;
            return days > 0 && ppd ? (
              <p className="text-xs text-[#5B8C5A] dark:text-[#6BA368] mt-1.5 pl-1 font-medium">
                🎯 {days}일 안에 완독 · 하루 {ppd}p씩!
              </p>
            ) : days <= 0 ? (
              <p className="text-xs text-red-500 dark:text-red-400 mt-1.5 pl-1">⚠️ 이미 지난 날짜예요</p>
            ) : null;
          })()}
        </div>
      </div>

      <div className="flex gap-2 mt-4">
        <button
          type="button"
          onClick={resetForm}
          disabled={saving} // 저장 중에 취소하고 새로 쓰기 시작하면, 앞 저장이 끝날 때 새 입력이 지워졌다
          className="flex-1 py-2.5 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-40 transition-colors"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex-1 py-2.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-40 text-white rounded-xl text-sm font-medium transition-colors"
        >
          {saving ? "추가 중..." : "추가하기"}
        </button>
      </div>
      </fieldset>
    </form>
  );
}

// ─── 서재 탭 메인 ────────────────────────────────────────
interface Props {
  books: Book[];
  userId: string;
  logs: ReadingLog[];
  onBooksChange: () => void;
  onStatChange: (expDelta: number, goldDelta: number, streakDelta: number) => void;
  onMemoChange?: () => void;
  bookNotes?: ReadingNote[]; // 책 메모 (AppShell.notes) — 카드의 메모 개수·최근 메모 표시용
  today: string; // 오늘(로컬 YYYY-MM-DD) — AppShell의 useToday 값. 화면에 그리는 날짜 계산은 이 값만 쓴다
}

type FilterType = "all" | "reading" | "complete" | "wishlist";

export function LibraryTab({ books, userId, logs, onBooksChange, onStatChange, onMemoChange, bookNotes, today }: Props) {
  const supabase = getSupabaseBrowserClient();
  const [filter, setFilter] = useState<FilterType>("all");
  const [recordingBook, setRecordingBook] = useState<Book | null>(null);
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [targetDateBook, setTargetDateBook] = useState<Book | null>(null);
  const [toast, setToast] = useState("");
  const [addBookOpen, setAddBookOpen] = useState(false);
  const [memoBook, setMemoBook] = useState<Book | null>(null);
  // 완독 책은 기본으로 숨기고, "완독 책 보기"를 눌렀을 때만 보여 준다 (새로 열면 다시 숨김)
  const [hideComplete, setHideComplete] = useState(true);

  // 토스트 자동 제거
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // 책별 최근 읽은 날짜 맵
  const lastReadByBook = new Map<string, string>();
  for (const log of logs) {
    if (log.book_id) {
      const prev = lastReadByBook.get(log.book_id);
      if (!prev || log.created_at > prev) lastReadByBook.set(log.book_id, log.created_at);
    }
  }

  // 책별 메모 개수 + 가장 최근 메모
  const memoStatsByBook = new Map<string, { count: number; latest: ReadingNote }>();
  for (const n of bookNotes ?? []) {
    if (!n.book_id) continue;
    const cur = memoStatsByBook.get(n.book_id);
    if (!cur) memoStatsByBook.set(n.book_id, { count: 1, latest: n });
    else {
      cur.count++;
      if (n.created_at > cur.latest.created_at) cur.latest = n;
    }
  }

  // 완독 숨김은 "전체" 필터에서만 적용된다 (읽는 중/읽을 책 필터엔 원래 완독 책이 없고, 완독 탭은 항상 보임)
  const completeCount = books.filter((b) => b.status === "complete").length;

  // 필터 적용 + 정렬: 완독↓, 목표일 있는 책↑, 최근 읽은 책↑
  const filtered = books
    .filter((b) => filter === "all" || b.status === filter)
    .filter((b) => !(hideComplete && filter === "all" && b.status === "complete"))
    .sort((a, b) => {
      // 1) 완독 책은 맨 아래
      if (a.status === "complete" && b.status !== "complete") return 1;
      if (a.status !== "complete" && b.status === "complete") return -1;
      // 2) 목표일이 있는 책 우선
      const aHasTarget = a.target_date ? 1 : 0;
      const bHasTarget = b.target_date ? 1 : 0;
      if (aHasTarget !== bHasTarget) return bHasTarget - aHasTarget;
      // 3) 최근 읽은 책 우선 (기록 없으면 맨 뒤)
      const aLast = lastReadByBook.get(a.id) ?? "";
      const bLast = lastReadByBook.get(b.id) ?? "";
      if (aLast !== bLast) return aLast > bLast ? -1 : 1;
      return 0;
    });

  // 오늘 책별 읽은 페이지 집계 (달성 여부 표시용)
  const todayStr = today;
  const todayPagesByBook = new Map<string, number>();
  for (const log of logs) {
    if (log.date === todayStr && log.book_id) {
      todayPagesByBook.set(log.book_id, (todayPagesByBook.get(log.book_id) ?? 0) + log.pages_read);
    }
  }

  // 책 추가
  async function handleAddBook(data: BookFormData): Promise<boolean> {
    const { error } = await supabase.from("books").insert({
      user_id: userId,
      title: data.title,
      author: data.author,
      genre: data.genre,
      total_pages: data.total_pages,
      read_pages: data.prior_pages,
      status: "reading",
      isbn: data.isbn,
      publisher: data.publisher,
      cover_url: data.cover_url,
      description: data.description,
      target_date: data.target_date,
    });
    if (error) {
      // 실패하면 커뮤니티 공유도 하지 않고, 입력한 내용은 폼에 그대로 둔다
      setToast("책을 추가하지 못했어요. 잠시 뒤 다시 눌러 주세요");
      return false;
    }

    // 커뮤니티 페이지 DB에 기여 (ISBN이 있을 때만)
    if (data.isbn && data.total_pages) {
      try {
        await fetch("/api/books/page-info", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            isbn: data.isbn,
            title: data.title,
            pages: data.total_pages,
          }),
        });
        setToast("📚 페이지 정보가 공유되었어요! 다른 독서가에게 도움이 됩니다");
      } catch {
        // 커뮤니티 기여 실패는 조용히 무시
      }
    }

    onBooksChange();
    return true;
  }

  // 책 정보 수정
  async function handleEditBook(updates: Partial<Book>) {
    if (!editingBook) return;
    await supabase.from("books").update(updates).eq("id", editingBook.id);
    setEditingBook(null);
    onBooksChange();
  }

  // 목표일 설정
  async function handleSaveTargetDate(targetDate: string | null) {
    if (!targetDateBook) return;
    await supabase.from("books").update({ target_date: targetDate }).eq("id", targetDateBook.id);
    setTargetDateBook(null);
    onBooksChange();
  }

  // 책 삭제
  async function handleDeleteBook() {
    if (!deletingBook) return;
    await supabase.from("books").delete().eq("id", deletingBook.id);
    setDeletingBook(null);
    onBooksChange();
  }

  // 페이지 기록
  async function handleRecordPage(toPage: number, targetDate: string | null) {
    if (!recordingBook) return;
    const newPages = toPage - recordingBook.read_pages;
    const willComplete = toPage >= recordingBook.total_pages;

    // 빠른 완독 보너스 계산
    let fastCompleteBonus = 0;
    let fastBonusMsg = "";
    if (willComplete) {
      const otherCompleted = books.filter(
        (b) => b.status === "complete" && b.completed_at && b.id !== recordingBook.id
      );
      if (otherCompleted.length > 0) {
        const avgDays =
          otherCompleted.reduce((sum, b) => {
            return (
              sum +
              (new Date(b.completed_at!).getTime() - new Date(b.created_at).getTime()) /
                (1000 * 60 * 60 * 24)
            );
          }, 0) / otherCompleted.length;
        const currentDays =
          (Date.now() - new Date(recordingBook.created_at).getTime()) / (1000 * 60 * 60 * 24);
        if (currentDays < avgDays) {
          fastCompleteBonus = GOLD_BONUS_FAST_COMPLETE;
          const saved = Math.round(avgDays - currentDays);
          fastBonusMsg = `🏆 평균보다 ${saved}일 빠른 완독! +${GOLD_BONUS_FAST_COMPLETE}G 보너스!`;
        }
      }
    }

    const expDelta = newPages * EXP_PER_PAGE + (willComplete ? EXP_BONUS_COMPLETE : 0);
    const goldDelta = newPages * GOLD_PER_PAGE + (willComplete ? GOLD_BONUS_COMPLETE : 0) + fastCompleteBonus;

    // 1. 독서 로그 저장 (genre 포함 — 책 삭제 후에도 스탯 유지 목적)
    await supabase.from("reading_logs").insert({
      user_id: userId,
      book_id: recordingBook.id,
      genre: recordingBook.genre,
      date: toLocalDateStr(),
      pages_read: newPages,
      from_page: recordingBook.read_pages + 1,
      to_page: toPage,
    });

    // 2. 책 업데이트
    await supabase.from("books").update({
      read_pages: toPage,
      status: willComplete ? "complete" : "reading",
      completed_at: willComplete ? new Date().toISOString() : null,
      target_date: willComplete ? null : (targetDate ?? recordingBook.target_date ?? null),
    }).eq("id", recordingBook.id);

    // 3. 스트릭 업데이트 — 오늘 처음 기록이면 +1, 이미 기록했으면 0
    const todayStr = toLocalDateStr();
    const { data: todayLogs } = await supabase
      .from("reading_logs")
      .select("id")
      .eq("user_id", userId)
      .eq("date", todayStr);
    // 방금 insert한 것 포함해서 1개면 오늘 첫 기록
    const isFirstTodayLog = (todayLogs?.length ?? 0) <= 1;

    // 4. 스탯 업데이트 (EXP·골드·스트릭)
    onStatChange(expDelta, goldDelta, isFirstTodayLog ? 1 : 0);

    if (fastBonusMsg) setToast(fastBonusMsg);

    setRecordingBook(null);
    onBooksChange();
  }

  const FILTER_LABELS: Record<FilterType, string> = {
    all: "전체",
    reading: "읽는 중",
    complete: "완독",
    wishlist: "읽을 책",
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 서재 제목 + 책 추가 */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <h2 className="text-lg font-bold text-gray-800 dark:text-gray-100">
          📚 내 서재 <span className="text-sm font-medium text-gray-500 dark:text-gray-400">{books.length}권</span>
        </h2>
        <button
          onClick={() => setAddBookOpen(true)}
          className="px-3.5 py-2 rounded-xl bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white text-sm font-medium shadow-sm transition-colors"
        >
          ＋ 책 추가
        </button>
      </div>

      {/* 필터 탭 */}
      <div className="flex items-center gap-1.5 -mt-1">
        {(["all", "reading", "complete", "wishlist"] as FilterType[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`flex-1 min-w-0 py-2 rounded-full text-xs font-medium transition-colors ${
              filter === f
                ? "bg-[#3D5A3E] text-white"
                : "bg-white dark:bg-[#242B24] text-gray-600 dark:text-gray-300 border border-[#E3DED5] dark:border-[#333D33] hover:border-[#5B8C5A]/50"
            }`}
          >
            <span className="truncate block text-center leading-tight">
              {FILTER_LABELS[f]}
              <span className="ml-0.5 opacity-60">
                {f === "all"
                  ? books.length
                  : books.filter((b) => b.status === f).length}
              </span>
            </span>
          </button>
        ))}
      </div>

      {/* 책 추가 폼 — 필터 줄 바로 아래 (예전에는 목록 맨 아래라 긴 목록을 지나 내려가야 했다) */}
      <AddBookForm
        onAdd={handleAddBook}
        externalOpen={addBookOpen}
        onExternalOpened={() => setAddBookOpen(false)}
      />

      {/* 완독 책 보기/숨기기 토글 (완독 책이 있을 때만 표시) */}
      {completeCount > 0 && filter === "all" && (
        <div className="flex justify-end -mt-1">
          <button
            role="switch"
            aria-checked={!hideComplete}
            onClick={() => setHideComplete((v) => !v)}
            className="flex items-center gap-2 py-1 text-xs font-medium text-gray-600 dark:text-gray-300"
          >
            <span
              className={`relative inline-block w-8 h-[18px] rounded-full transition-colors ${
                hideComplete ? "bg-gray-300 dark:bg-gray-600" : "bg-[#5B8C5A]"
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                  hideComplete ? "" : "translate-x-3.5"
                }`}
              />
            </span>
            완독 책 보기 ({completeCount})
          </button>
        </div>
      )}

      {/* 책 목록 */}
      <div className="flex flex-col gap-3">
        {filtered.length === 0 ? (
          <div className="text-center py-10 text-gray-400 dark:text-gray-600">
            <p className="text-3xl mb-2">📚</p>
            <p className="text-sm">
              {hideComplete && filter === "all" && completeCount > 0
                ? `읽는 중인 책이 없어요 (완독 책 ${completeCount}권은 숨겨져 있어요)`
                : "아직 책이 없습니다"}
            </p>
          </div>
        ) : (
          filtered.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              todayPagesRead={todayPagesByBook.get(book.id) ?? 0}
              today={today}
              memoCount={memoStatsByBook.get(book.id)?.count ?? 0}
              latestMemo={memoStatsByBook.get(book.id)?.latest}
              onRecordPage={setRecordingBook}
              onDeleteBook={setDeletingBook}
              onMemo={setMemoBook}
              onSetTargetDate={setTargetDateBook}
              onEditBook={setEditingBook}
            />
          ))
        )}
      </div>

      {/* 페이지 기록 모달 */}
      {recordingBook && (
        <RecordPageModal
          book={recordingBook}
          onClose={() => setRecordingBook(null)}
          onSave={handleRecordPage}
        />
      )}

      {/* 목표일 설정 모달 */}
      {targetDateBook && (
        <TargetDateModal
          book={targetDateBook}
          onClose={() => setTargetDateBook(null)}
          onSave={handleSaveTargetDate}
        />
      )}

      {/* 책 삭제 확인 모달 */}
      {deletingBook && (
        <DeleteConfirmModal
          book={deletingBook}
          memoCount={memoStatsByBook.get(deletingBook.id)?.count ?? 0}
          onClose={() => setDeletingBook(null)}
          onConfirm={handleDeleteBook}
        />
      )}

      {/* 책 정보 수정 모달 */}
      {editingBook && (
        <EditBookModal
          book={editingBook}
          onClose={() => setEditingBook(null)}
          onSave={handleEditBook}
        />
      )}

      {/* 메모 모달 */}
      {memoBook && (
        <MemoModal
          book={memoBook}
          userId={userId}
          books={books}
          onClose={() => setMemoBook(null)}
          onMemoCountChange={onMemoChange}
        />
      )}

      {/* 커뮤니티 기여 토스트 */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-[#3D5A3E] text-white text-xs px-4 py-2.5 rounded-full shadow-lg whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
