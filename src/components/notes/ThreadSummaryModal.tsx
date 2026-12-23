// 이 파일이 하는 일: "연결해서 읽기"의 메모들을 AI로 요약해 글로 공유하는 창 (TagThreadModal 위, z-[55])
// - 열면 바로 /api/notes/summary를 한 번 부르고, 받은 글을 고친 뒤 공유하거나 복사한다
// - 같은 메모 묶음은 새로고침 전까지 기억해서 다시 열어도 AI를 부르지 않는다 (고친 글도 남는다). DB에는 저장하지 않는다
// - 일기는 언제나 빼고, 몇 개를 뺐는지 알려 준다
"use client";

import { useEffect, useRef, useState } from "react";
import {
  buildShareText,
  enoughToSummarize,
  summaryNotes,
  summaryTags,
  type ThreadSummary,
} from "@/lib/thread-summary";
import type { ReadingNote } from "@/types/database";

interface Props {
  notes: ReadingNote[]; // 지금 읽는 메모들 (연 순간의 것으로 고정된다)
  tags: string[];
  bookId?: string; // 책 한 권을 읽는 중이면
  bookTitleById: Map<string, string>;
  onClose: () => void;
}

interface Draft {
  result: ThreadSummary;
  text: string;
  edited: boolean;
}

interface Job {
  key: string;
  ids: string[];
  tags: string[];
  toText: (result: ThreadSummary) => string;
}

const drafts = new Map<string, Draft>();
const running = new Map<string, Promise<Draft | { error: string }>>(); // 만드는 중에 닫았다 다시 열어도 한 번만 부르게

function requestDraft(job: Job): Promise<Draft | { error: string }> {
  const current = running.get(job.key);
  if (current) return current;
  const next = (async () => {
    try {
      const res = await fetch("/api/notes/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: job.ids, tags: job.tags }),
      });
      const body = (await res.json().catch(() => null)) as (Partial<ThreadSummary> & { error?: string }) | null;
      if (!res.ok || !body?.summary || !body.points) {
        return { error: body?.error ?? "요약을 만들지 못했어요. 잠시 뒤 다시 해 주세요" };
      }
      const result = body as ThreadSummary;
      const draft = { result, text: job.toText(result), edited: false };
      drafts.set(job.key, draft);
      return draft;
    } catch {
      return { error: "인터넷 연결을 확인해 주세요" };
    } finally {
      running.delete(job.key);
    }
  })();
  running.set(job.key, next);
  return next;
}

export function ThreadSummaryModal({ notes, tags, bookId, bookTitleById, onClose }: Props) {
  // 여는 순간의 메모로 고정한다 (자동 태그가 도착해 묶음이 바뀌어도 AI를 다시 부르지 않게)
  const [{ job, journals, total, enough }] = useState(() => {
    const picked = summaryNotes(notes);
    const sentTags = bookId ? [] : summaryTags(tags, picked);
    const bookTitles = [...new Set(picked.map((n) => (n.book_id ? bookTitleById.get(n.book_id) : null)))].filter(
      (t): t is string => Boolean(t)
    );
    const from = bookId ? { bookTitle: bookTitleById.get(bookId) ?? "삭제된 책" } : { tags: sentTags, bookTitles };
    const made: Job = {
      // 글에 들어가는 것이 하나라도 바뀌면(메모를 책으로 옮김·책 제목 수정 등) 새로 만든다
      key: JSON.stringify([bookId ?? null, from, picked.map((n) => [n.id, n.content, n.book_id])]),
      ids: picked.map((n) => n.id),
      tags: sentTags,
      toText: (result) => buildShareText(result, from),
    };
    const journalCount = notes.filter((n) => n.source === "journal").length;
    return { job: made, journals: journalCount, total: notes.length - journalCount, enough: enoughToSummarize(picked) };
  });
  const [draft, setDraft] = useState<Draft | null>(() => drafts.get(job.key) ?? null);
  const [attempt, setAttempt] = useState(0);
  // 다시 만드는 중에 닫았다 열면 그 답을 이어서 기다린다 (그사이 고친 글을 늦게 온 답이 덮지 않게 잠가 둔다)
  const [pending] = useState(() => running.get(job.key));
  const [busy, setBusy] = useState(enough && (!draft || Boolean(pending)));
  const [error, setError] = useState("");
  const [askRedo, setAskRedo] = useState(false);
  const [notice, setNotice] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!enough || (attempt === 0 && !pending && drafts.has(job.key))) return;
    let closed = false;
    (attempt === 0 && pending ? pending : requestDraft(job)).then((r) => {
      if (closed) return;
      setBusy(false);
      if ("error" in r) setError(r.error);
      else setDraft(r);
    });
    return () => {
      closed = true;
    };
  }, [job, enough, attempt, pending]);

  useEffect(() => {
    const opener = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function edit(text: string) {
    if (!draft) return;
    const next = { ...draft, text, edited: true };
    drafts.set(job.key, next);
    setDraft(next);
    setNotice("");
  }

  function redo() {
    // 고친 글이 있으면 한 번 더 물어본다
    if (draft?.edited && !askRedo) {
      setAskRedo(true);
      return;
    }
    setAskRedo(false);
    setNotice("");
    setError("");
    setBusy(true);
    setAttempt((n) => n + 1);
  }

  async function copy() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft.text);
      setNotice("📋 복사했어요. 원하는 곳에 붙여 넣으세요");
    } catch {
      textRef.current?.select();
      setNotice("복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요");
    }
  }

  async function share() {
    if (!draft) return;
    try {
      await navigator.share({ text: draft.text });
    } catch (e) {
      // 공유 창을 그냥 닫은 것이면 아무것도 하지 않는다
      if (!(e instanceof DOMException && e.name === "AbortError")) await copy();
    }
  }

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const canSend = Boolean(draft?.text.trim()) && !busy;
  const secondary =
    "min-h-11 px-4 rounded-xl text-sm font-medium text-[#3D5A3E] dark:text-[#6BA368] bg-[#5B8C5A]/10 disabled:opacity-40";
  const primary = "flex-1 min-h-11 px-4 rounded-xl text-sm font-semibold text-white bg-[#3D5A3E] dark:bg-[#4E7A4C] disabled:opacity-40";

  return (
    <div
      className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40 dark:bg-black/60"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="핵심 요약 공유"
        className="w-full sm:max-w-lg max-h-[88dvh] bg-white dark:bg-[#242B24] rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-shrink-0 px-5 pt-4 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-gray-800 dark:text-gray-100">✨ 핵심 요약</h2>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="flex-shrink-0 w-9 h-9 -mr-2 rounded-full text-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-3 flex flex-col gap-2.5">
          {journals > 0 && (
            <p className="text-[13px] text-gray-600 dark:text-gray-300">📔 일기 {journals}개는 공유 글에 넣지 않아요</p>
          )}
          {draft && (draft.result.used < total || draft.result.clipped) && (
            <p className="text-[13px] text-gray-600 dark:text-gray-300">
              {draft.result.used < total && `메모 ${total}개 중 ${draft.result.used}개로 요약했어요. `}
              {draft.result.clipped && "글이 길어서 긴 메모는 앞부분만 읽었어요"}
            </p>
          )}

          {!enough ? (
            <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              {total === 0 ? "일기만 있어서 요약할 메모가 없어요" : "메모가 짧아서 요약할 내용이 부족해요"}
            </p>
          ) : (
            <>
              {busy && (
                <p role="status" className={`text-sm text-gray-600 dark:text-gray-300 animate-pulse ${draft ? "" : "py-10 text-center"}`}>
                  메모를 읽고 요약하는 중이에요…
                </p>
              )}
              {error && (
                <p role="alert" className={`text-sm text-red-600 dark:text-red-400 ${draft ? "" : "py-6 text-center"}`}>
                  {error}
                </p>
              )}
              {draft && (
                <>
                  <textarea
                    ref={textRef}
                    value={draft.text}
                    onChange={(e) => edit(e.target.value)}
                    disabled={busy}
                    aria-label="공유할 글"
                    rows={13}
                    className="w-full min-h-40 resize-none rounded-xl p-3.5 text-base leading-7 bg-[#F5F2ED] dark:bg-[#1A1F1A] text-gray-800 dark:text-gray-100 outline-none focus:ring-2 focus:ring-[#5B8C5A]/50 disabled:opacity-50"
                  />
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    AI가 쓴 글이라 틀릴 수 있어요. 읽어 보고 고친 뒤 공유하세요.
                  </p>
                </>
              )}
            </>
          )}
        </div>

        {enough && (draft || error) && (
          <div className="flex-shrink-0 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-gray-100 dark:border-white/10 flex flex-col gap-2">
            {notice && (
              <p role="status" className="text-[13px] text-center text-[#3D5A3E] dark:text-[#6BA368]">
                {notice}
              </p>
            )}
            {askRedo && (
              <p role="alert" className="text-[13px] text-center text-gray-600 dark:text-gray-300">
                고친 내용이 사라져요. 한 번 더 누르면 새로 만들어요
              </p>
            )}
            <div className="flex gap-2">
              <button onClick={redo} disabled={busy} className={secondary}>
                ↻ {draft ? "다시 만들기" : "다시 시도"}
              </button>
              {draft && canShare && (
                <button onClick={copy} disabled={!canSend} className={secondary}>
                  복사
                </button>
              )}
              {draft && (
                <button onClick={canShare ? share : copy} disabled={!canSend} className={primary}>
                  {canShare ? "공유하기" : "복사하기"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
