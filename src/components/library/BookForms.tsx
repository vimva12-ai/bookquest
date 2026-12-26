// 이 파일이 하는 일: 책 정보 창들 — 정보 수정, 완독 목표일, 삭제 확인, 도서 정보 + 장르 고르기
// 저장은 각 창이 books 테이블에 직접 한다 (books CRUD는 AppShell을 거치지 않아도 된다 — CLAUDE.md Critical Rules #3)
"use client";

import { useState, type ReactNode } from "react";
import { SheetFooter } from "@/components/notes/SheetFooter";
import { Segment, Sheet } from "@/components/ui/kit";
import { useMemoTools } from "@/lib/memo-tools";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { GENRE_INFO } from "@/lib/game/stats";
import { shortDate, targetText } from "@/lib/reading/progress";
import type { Book, BookStatus, Genre } from "@/types/database";

export const STATUS_LABEL: Record<BookStatus, string> = { reading: "읽는 중", wishlist: "읽을 책", complete: "완독" };

/** 책 정보를 고친다. 저장되면 true */
export async function updateBook(id: string, updates: Partial<Book>): Promise<boolean> {
  const { data, error } = await getSupabaseBrowserClient().from("books").update(updates).eq("id", id).select("id");
  return !error && !!data && data.length > 0;
}

const SAVE_FAILED = "저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="mt-4 block text-sm font-semibold">
      <span className="mb-1.5 block">
        {label} {hint && <span className="font-normal text-muted">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

/* ─── 장르 고르기 (장르마다 오르는 능력치가 다르다) ────────── */
export function GenrePicker({ value, onChange }: { value: Genre; onChange: (genre: Genre) => void }) {
  return (
    <div role="group" aria-label="장르" className="grid grid-cols-2 gap-2">
      {(Object.keys(GENRE_INFO) as Genre[]).map((genre) => {
        const info = GENRE_INFO[genre];
        const on = genre === value;
        return (
          <button
            key={genre}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(genre)}
            className={`min-h-[60px] rounded border px-3 py-2 text-left ${on ? "border-accent bg-wash text-accent" : "border-line"}`}
          >
            <b className="block">
              {info.label} <span className="font-normal">· {info.stat}</span>
            </b>
            <span className="block text-[13px] text-muted">{info.sublabel}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ─── 정보 수정 ────────────────────────────────────────── */
export function EditBookSheet({ book, onClose, onSaved }: { book: Book; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [publisher, setPublisher] = useState(book.publisher ?? "");
  const [totalPages, setTotalPages] = useState(String(book.total_pages));
  const [genre, setGenre] = useState<Genre>(book.genre);
  const [status, setStatus] = useState<BookStatus>(book.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const minPages = Math.max(1, book.read_pages);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    const pages = Math.floor(Number(totalPages));
    if (!(pages >= minPages)) {
      setError(`전체 쪽수는 읽은 쪽수(${minPages}쪽)보다 작을 수 없어요.`);
      return;
    }
    setSaving(true);
    setError("");
    // 고친 칸만 보낸다 — 제목만 고쳤는데 이 창을 연 뒤 다른 기기에서 바뀐 상태·쪽수를 되돌리지 않게
    const updates: Partial<Book> = {};
    if (title.trim() !== book.title) updates.title = title.trim();
    if (author.trim() !== book.author) updates.author = author.trim();
    if ((publisher.trim() || null) !== book.publisher) updates.publisher = publisher.trim() || null;
    if (pages !== book.total_pages) updates.total_pages = pages;
    if (genre !== book.genre) updates.genre = genre;
    if (status !== book.status) {
      updates.status = status;
      updates.completed_at = status === "complete" ? new Date().toISOString() : null;
    }
    if (Object.keys(updates).length === 0) return onClose();
    if (await updateBook(book.id, updates).catch(() => false)) onSaved();
    else {
      setError(SAVE_FAILED);
      setSaving(false);
    }
  }

  return (
    <Sheet title="책 정보 수정" onClose={onClose} variant="full" busy={saving}>
      <form onSubmit={handleSubmit}>
        <Field label="책 제목">
          <input className="bq-input font-normal" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field label="저자">
          <input className="bq-input font-normal" value={author} onChange={(e) => setAuthor(e.target.value)} />
        </Field>
        <Field label="출판사">
          <input className="bq-input font-normal" value={publisher} onChange={(e) => setPublisher(e.target.value)} />
        </Field>
        <Field label="전체 쪽수" hint={book.read_pages > 0 ? `${book.read_pages}쪽까지 읽었어요` : undefined}>
          <input
            className="bq-input font-normal"
            type="text"
            inputMode="numeric"
            value={totalPages}
            onChange={(e) => setTotalPages(e.target.value.replace(/\D/g, ""))}
            required
          />
        </Field>
        <p className="mb-1.5 mt-4 text-sm font-semibold">장르와 능력치</p>
        <GenrePicker value={genre} onChange={setGenre} />
        <p className="mb-1.5 mt-4 text-sm font-semibold">상태</p>
        <Segment
          label="독서 상태"
          value={status}
          onChange={setStatus}
          options={(["reading", "wishlist", "complete"] as const).map((id) => ({ id, label: STATUS_LABEL[id] }))}
        />
        <SheetFooter>
          {error && <p role="alert" className="mb-2 text-danger">{error}</p>}
          <button type="submit" disabled={saving || !title.trim()} className="bq-btn w-full">
            {saving ? "저장하고 있어요…" : "저장하기"}
          </button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}

/* ─── 완독 목표일 ──────────────────────────────────────── */
export function TargetDateSheet({ book, today, onClose, onSaved }: { book: Book; today: string; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(book.target_date ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const left = book.total_pages - book.read_pages;

  async function save(next: string | null) {
    setSaving(true);
    setError("");
    if (await updateBook(book.id, { target_date: next }).catch(() => false)) onSaved();
    else {
      setError(SAVE_FAILED);
      setSaving(false);
    }
  }

  return (
    <Sheet title="완독 목표일" onClose={onClose} busy={saving}>
      <p className="text-muted">남은 쪽수 {left}쪽 · 전체 {book.total_pages}쪽</p>
      <input
        type="date"
        aria-label="완독 목표일"
        value={date}
        min={today}
        disabled={saving}
        onChange={(e) => setDate(e.target.value)}
        className="bq-input mt-4"
      />
      <p className="min-h-[44px] pt-2 text-muted" aria-live="polite">{date && targetText(date, left, today)}</p>
      {error && <p role="alert" className="mb-2 text-danger">{error}</p>}
      <div className="mt-2 flex gap-2.5">
        {book.target_date && (
          <button type="button" onClick={() => save(null)} disabled={saving} className="bq-outline flex-1">
            목표일 지우기
          </button>
        )}
        <button type="button" onClick={() => save(date)} disabled={saving || !date} className="bq-btn flex-1">
          {saving ? "저장하고 있어요…" : "저장하기"}
        </button>
      </div>
    </Sheet>
  );
}

/* ─── 삭제 확인 ────────────────────────────────────────── */
export function DeleteBookSheet({ book, memoCount, onClose, onDeleted }: { book: Book; memoCount: number; onClose: () => void; onDeleted: () => void }) {
  const hasTrash = useMemoTools() === true;
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    setDeleting(true);
    setError("");
    const ok = await (async () => {
      const { error } = await getSupabaseBrowserClient().from("books").delete().eq("id", book.id);
      return !error;
    })().catch(() => false);
    if (ok) onDeleted();
    else {
      setError("지우지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
      setDeleting(false);
    }
  }

  return (
    <Sheet title="책을 지울까요?" onClose={onClose} variant="confirm" busy={deleting} z={60}>
      <p className="font-semibold">{book.title}</p>
      {/* reading_notes.book_id는 ON DELETE CASCADE. 화면이 열린 뒤 커넥터로 들어온 메모는 개수에 없을 수 있어 0개여도 알린다 */}
      <p className="mt-2 leading-[1.75] text-danger">
        {hasTrash
          ? `책은 되돌릴 수 없어요. 이 책의 메모${memoCount > 0 ? ` ${memoCount}개` : ""}는 휴지통에 30일 동안 남아요.`
          : `이 책의 메모${memoCount > 0 ? ` ${memoCount}개` : ""}도 함께 지워지고, 되돌릴 수 없어요.`}
      </p>
      <p className="mt-1 leading-[1.75] text-muted">읽은 기록과 경험치·골드·능력치는 그대로 남아요.</p>
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      <div className="mt-5 flex gap-2.5">
        <button type="button" onClick={onClose} disabled={deleting} className="bq-outline flex-1">취소</button>
        <button type="button" onClick={handleDelete} disabled={deleting} className="bq-btn-danger flex-1">
          {deleting ? "지우고 있어요…" : "지우기"}
        </button>
      </div>
    </Sheet>
  );
}

/* ─── 도서 정보 ────────────────────────────────────────── */
export function BookInfoSheet({ book, today, onClose }: { book: Book; today: string; onClose: () => void }) {
  const info = GENRE_INFO[book.genre];
  const day = (iso: string) => {
    const d = new Date(iso);
    return shortDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, today);
  };
  const rows: [string, string | null | undefined][] = [
    ["저자", book.author],
    ["출판사", book.publisher],
    ["장르", `${info.label} (${info.stat})`],
    ["전체 쪽수", `${book.total_pages}쪽`],
    ["ISBN", book.isbn],
    ["서재에 넣은 날", day(book.created_at)],
    ["완독한 날", book.completed_at ? day(book.completed_at) : null],
  ];
  return (
    <Sheet title="도서 정보" onClose={onClose}>
      <dl>
        {rows.map(([label, value]) =>
          value ? (
            <div key={label} className="flex min-h-[52px] items-center justify-between gap-5 border-b border-hair py-2.5">
              <dt className="flex-none text-muted">{label}</dt>
              <dd className="min-w-0 text-right">{value}</dd>
            </div>
          ) : null
        )}
      </dl>
      {book.description && <p className="mt-4 text-base leading-[1.75]">{book.description}…</p>}
    </Sheet>
  );
}
