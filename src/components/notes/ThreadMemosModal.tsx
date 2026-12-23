// 이 파일이 하는 일: "연결해서 읽기"의 메모 원문을 하나씩 구분해 한 글로 모아 공유하는 창 (AI 없음)
// - 읽던 순서 그대로 번호·책·위치·날짜를 붙이고 줄로 나눈다. 넣을 메모를 고를 수 있다 (처음엔 모두)
// - 글을 직접 고치면 메모 고르기는 잠근다 (고르면 글을 새로 만들어 고친 내용이 사라지므로). "처음 글로"를 누르면 풀린다
// - 고른 것·고친 글은 같은 묶음이면 새로고침 전까지 남는다. 일기는 언제나 뺀다
"use client";

import { useState } from "react";
import { ShareTextSheet } from "@/components/notes/ShareTextSheet";
import { buildMemosText, memoHeading, shareTags, shareableNotes, type ShareFrom } from "@/lib/thread-share";
import { plainNoteText } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

const LONG_TEXT = 5_000; // 이보다 길면 받는 앱에서 잘릴 수 있다고 알려 준다

interface Props {
  notes: ReadingNote[]; // 지금 읽는 메모들, 화면에 보이는 순서대로 (연 순간의 것으로 고정된다)
  tags: string[];
  bookId?: string; // 책 한 권을 읽는 중이면
  bookTitleById: Map<string, string>;
  onClose: () => void;
}

interface Draft {
  off: string[]; // 뺀 메모 id
  edited: string | null; // 직접 고친 글
}

const drafts = new Map<string, Draft>();

export function ThreadMemosModal({ notes, tags, bookId, bookTitleById, onClose }: Props) {
  const [{ memos, journals, titles }] = useState(() => ({
    memos: shareableNotes(notes),
    journals: notes.filter((n) => n.source === "journal").length,
    titles: bookTitleById,
  }));
  const textOf = (list: ReadingNote[]) => {
    const from: ShareFrom = bookId ? { bookTitle: titles.get(bookId) ?? "삭제된 책" } : { tags: shareTags(tags, list) };
    return { from, text: buildMemosText(list, from, titles) };
  };
  const all = textOf(memos);
  // 메모·순서·책 이름이 하나라도 바뀌면 다른 묶음으로 본다
  const key = `${memos.map((n) => n.id).join()}\n${all.text}`;
  const [draft, setDraft] = useState<Draft>(() => drafts.get(key) ?? { off: [], edited: null });
  const [picking, setPicking] = useState(false);
  const [askReset, setAskReset] = useState(false);

  const chosen = memos.filter((n) => !draft.off.includes(n.id));
  const made = chosen.length > 0 ? textOf(chosen).text : null;
  const text = draft.edited ?? made;
  const locked = draft.edited !== null;

  function update(next: Draft) {
    drafts.set(key, next);
    setDraft(next);
    setAskReset(false);
  }

  function toggle(id: string) {
    update({ off: draft.off.includes(id) ? draft.off.filter((x) => x !== id) : [...draft.off, id], edited: null });
  }

  function reset() {
    // 고친 글이 사라지므로 한 번 더 물어본다
    if (askReset) update({ ...draft, edited: null });
    else setAskReset(true);
  }

  return (
    <ShareTextSheet
      title="📝 메모 모아서 공유"
      label="메모 모아서 공유"
      text={text}
      hint={
        text && text.length > LONG_TEXT
          ? `${text.length.toLocaleString()}자예요. 글이 길어서 받는 앱에 따라 잘릴 수 있어요.`
          : "공유하기 전에 읽어 보고, 필요하면 여기서 고치세요. 원래 메모는 바뀌지 않아요."
      }
      left={locked ? { label: "↺ 처음 글로", onClick: reset } : undefined}
      warning={askReset ? "고친 내용이 사라져요. 한 번 더 누르면 처음 글로 돌아가요" : undefined}
      onEdit={(t) => update({ ...draft, edited: t === made ? null : t })}
      onClose={onClose}
    >
      {journals > 0 && (
        <p className="text-[13px] text-gray-600 dark:text-gray-300">📔 일기 {journals}개는 공유 글에 넣지 않아요</p>
      )}
      {memos.length === 0 && (
        <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">일기만 있어서 공유할 메모가 없어요</p>
      )}
      {memos.length > 1 && (
        <div className="flex-shrink-0 rounded-xl border border-[#E3DED5] dark:border-[#333D33] overflow-hidden">
          <button
            onClick={() => setPicking((v) => !v)}
            aria-expanded={picking && !locked}
            disabled={locked}
            className="w-full min-h-11 px-3.5 flex items-center justify-between gap-2 text-sm font-medium text-gray-700 dark:text-gray-200"
          >
            <span>
              넣을 메모 {chosen.length}/{memos.length}개
            </span>
            <span className="text-[13px] text-[#3D5A3E] dark:text-[#6BA368]">
              {locked ? "글을 고쳐서 잠겼어요" : picking ? "접기 ▴" : "고르기 ▾"}
            </span>
          </button>
          {picking && !locked && (
            <>
              <ul className="max-h-52 overflow-y-auto overscroll-contain border-t border-[#E3DED5] dark:border-[#333D33]">
                {memos.map((n) => (
                  <li key={n.id}>
                    <label className="flex items-center gap-3 min-h-12 px-3.5 py-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!draft.off.includes(n.id)}
                        onChange={() => toggle(n.id)}
                        className="flex-shrink-0 w-5 h-5 accent-[#3D5A3E] dark:accent-[#6BA368]"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                          {memoHeading(n, all.from, titles)}
                        </span>
                        <span className="block truncate text-sm text-gray-800 dark:text-gray-100">{plainNoteText(n.content).trim()}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => update({ off: draft.off.length ? [] : memos.map((n) => n.id), edited: null })}
                className="w-full min-h-10 text-[13px] font-medium text-[#3D5A3E] dark:text-[#6BA368] border-t border-[#E3DED5] dark:border-[#333D33]"
              >
                {draft.off.length ? "모두 넣기" : "모두 빼기"}
              </button>
            </>
          )}
        </div>
      )}
      {memos.length > 0 && text === null && (
        <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">넣을 메모를 하나 이상 골라 주세요</p>
      )}
    </ShareTextSheet>
  );
}
