// 이 파일이 하는 일: 휴지통 — 지운 메모·일기를 30일 동안 보여 주고, 복원하거나 완전히 지운다 (설정과 노트의 "골라 보기"에서 연다)
// - 줄을 누르면 전체 글과 사진을 읽을 수 있다 (고치려면 먼저 복원한다)
// - 책을 지워서 함께 지워진 메모는 복원하면 "책 없이 쓴 메모"가 되고, 글 끝에 책 이름과 위치가 붙는다
// - 그날 새로 쓴 일기가 있으면 복원할 때 그 일기 뒤에 이어 붙일지 물어본다
"use client";

import { useEffect, useRef, useState } from "react";
import { PhotoGallery } from "@/components/notes/NotePhotos";
import { NoteToast } from "@/components/notes/NoteToast";
import { dropUndo } from "@/components/notes/UndoDelete";
import { noteTitle } from "@/components/notes/note-title";
import { refetchNotes } from "@/components/notes/useNoteGraph";
import { Icon } from "@/components/ui/Icon";
import { Empty, RowButton, Sheet } from "@/components/ui/kit";
import { dayLabel, emptyJournalText, noteDate } from "@/lib/journal";
import { positionLabel } from "@/lib/memo-position";
import { bodyOf } from "@/lib/rich-text";
import { TRASH_DAYS, daysLeft, emptyTrash, loadTrash, restoreNote } from "@/lib/note-trash";
import { useSingleRun } from "@/lib/single-run";
import { plainNoteText } from "@/lib/wikilinks";
import type { Book, TrashedNote } from "@/types/database";

function titleOf({ note, book_title }: TrashedNote): string {
  const title = noteTitle(note, new Map(note.book_id && book_title ? [[note.book_id, book_title]] : []));
  return [title, note.source === "book" && positionLabel(note)].filter(Boolean).join(" · ");
}

function textOf({ note }: TrashedNote): string {
  return plainNoteText(note.content).trim() || (note.source === "journal" ? emptyJournalText(note) : "");
}

type Asking = { kind: "menu" | "delete" | "merge" | "read"; item: TrashedNote } | { kind: "empty" };

export function TrashSheet({ userId, books, onRestored, onClose, z = 60 }: { userId: string; books: Book[]; onRestored?: () => void; onClose: () => void; z?: number }) {
  const [items, setItems] = useState<TrashedNote[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const once = useSingleRun();
  const [now] = useState(() => Date.now());
  /** 책까지 지워진 메모 — 복원하면 책 없이 쓴 메모가 된다 */
  const bookGone = ({ note }: TrashedNote) => note.source === "book" && !books.some((b) => b.id === note.book_id);

  const loadSeq = useRef(0);
  async function load() {
    const seq = ++loadSeq.current;
    const list = await loadTrash(userId);
    if (seq !== loadSeq.current) return;
    setFailed(list === null);
    if (list) setItems(list);
  }
  useEffect(() => dropUndo(), []); // 여기서 되돌릴 수 있으니 떠 있던 "되돌리기" 알림은 걷는다
  useEffect(() => {
    let cancelled = false;
    void loadTrash(userId).then((list) => {
      if (cancelled || loadSeq.current > 0) return;
      setFailed(list === null);
      if (list) setItems(list);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  /** 한 번에 하나씩: 하고 → 목록을 다시 받고 → 결과를 알린다 */
  const run = (job: () => Promise<string | null>) =>
    void once(async () => {
      setBusy(true);
      const message = await job();
      await load();
      setBusy(false);
      if (message) setToast(message);
    });

  const restore = (item: TrashedNote, merge = false) =>
    run(async () => {
      const result = await restoreNote(item.id, merge);
      if (result.state === "journal-exists") {
        setAsking({ kind: "merge", item });
        return null;
      }
      setAsking(null);
      if (result.state === "failed") return "복원하지 못했어요. 잠시 뒤 다시 눌러 주세요";
      refetchNotes();
      onRestored?.();
      if (result.state === "gone") return "이미 복원했거나 완전히 지운 기록이에요";
      if (result.merged) return "그날 일기 뒤에 이어 붙였어요";
      if (result.bookGone) return "책 없이 쓴 메모로 복원했어요";
      return item.note.source === "journal" ? "일기를 복원했어요" : "메모를 복원했어요";
    });

  const erase = (list: TrashedNote[]) =>
    run(async () => {
      const ok = await emptyTrash(list);
      setAsking(null);
      return ok ? "완전히 지웠어요" : "지우지 못했어요. 잠시 뒤 다시 눌러 주세요";
    });

  return (
    <Sheet
      title="휴지통"
      variant="full"
      z={z}
      busy={busy}
      onClose={onClose}
      headerRight={
        items && items.length > 0 ? (
          <button type="button" onClick={() => setAsking({ kind: "empty" })} disabled={busy} className="bq-link flex-none text-danger">
            비우기
          </button>
        ) : undefined
      }
    >
      <p className="pb-3 text-[14px] text-muted">삭제한 기록은 {TRASH_DAYS}일 동안 복원할 수 있어요.</p>
      <div className="border-t-2 border-ink">
        {items === null ? (
          failed ? (
            <Empty action="다시 불러오기" onAction={() => void load()}>
              휴지통을 불러오지 못했어요
            </Empty>
          ) : (
            <p className="py-[38px] text-center text-muted">불러오는 중…</p>
          )
        ) : items.length === 0 ? (
          <Empty>휴지통이 비어 있어요</Empty>
        ) : (
          items.map((item) => {
            const left = daysLeft(item.deleted_at, now);
            const photos = item.note.photos?.length ?? 0;
            return (
              <article key={item.id} className="border-b border-line py-3 last:border-b-0">
                <button type="button" onClick={() => setAsking({ kind: "read", item })} disabled={busy} className="block w-full text-left">
                  <span className="flex items-baseline justify-between gap-3">
                    <strong className="min-w-0 truncate text-[14px]">{titleOf(item)}</strong>
                    <span className={`flex-none text-[13px] ${left <= 3 ? "text-danger" : "text-muted"}`}>{left <= 1 ? "곧 지워져요" : `${left}일 남음`}</span>
                  </span>
                  <span className="mt-1.5 line-clamp-2 break-words leading-[1.7]">{textOf(item)}</span>
                </button>
                <div className="flex min-h-11 items-center justify-between gap-2">
                  <span className="min-w-0 text-[13px] text-muted">{[photos > 0 && `사진 ${photos}장`, bookGone(item) && "책이 삭제됨"].filter(Boolean).join(" · ")}</span>
                  <span className="flex flex-none items-center">
                    <button type="button" onClick={() => restore(item)} disabled={busy} className="bq-link text-accent">
                      복원
                    </button>
                    <button type="button" onClick={() => setAsking({ kind: "menu", item })} disabled={busy} aria-label={`${titleOf(item)} 더 보기`} className="bq-icon -mr-2.5">
                      <Icon name="more" />
                    </button>
                  </span>
                </div>
              </article>
            );
          })
        )}
      </div>

      {asking?.kind === "read" && (
        <Sheet title={titleOf(asking.item)} variant="full" z={z + 5} busy={busy} onClose={() => setAsking(null)}>
          <p className="text-[13px] text-muted">휴지통에 있는 기록이에요. 고치려면 먼저 복원해 주세요.</p>
          {(asking.item.note.source === "journal" || bodyOf(asking.item.note).trim()) && (
            <p className="mt-4 whitespace-pre-wrap break-words text-[17px] leading-[1.8]">{textOf(asking.item)}</p>
          )}
          <PhotoGallery photos={asking.item.note.photos} className="mt-4" z={z + 10} />
          {bookGone(asking.item) && <p className="mt-6 text-[14px] text-muted">책이 삭제되어 책 없이 쓴 메모로 복원돼요. 책 이름은 글 끝에 적어 둘게요.</p>}
          <button type="button" onClick={() => restore(asking.item)} disabled={busy} className={`bq-btn w-full ${bookGone(asking.item) ? "mt-3" : "mt-6"}`}>
            {busy ? "복원하는 중…" : "복원"}
          </button>
        </Sheet>
      )}
      {asking?.kind === "menu" && (
        <Sheet title={titleOf(asking.item)} z={z + 5} onClose={() => setAsking(null)}>
          <RowButton icon="reset" title="복원" sub={bookGone(asking.item) ? "책 없이 쓴 메모로 복원돼요" : undefined} onClick={() => restore(asking.item)} />
          <RowButton icon="trash" title={<span className="text-danger">완전히 지우기</span>} onClick={() => setAsking({ kind: "delete", item: asking.item })} />
        </Sheet>
      )}
      {asking?.kind === "merge" && (
        <Sheet title="그날 새로 쓴 일기가 있어요" variant="confirm" z={z + 10} busy={busy} onClose={() => setAsking(null)}>
          <p className="leading-[1.75] text-muted">
            일기는 하루에 하나예요. 복원하면 {dayLabel(noteDate(asking.item.note))} 일기 뒤에 아래 글을 이어 붙여요. 기분은 새로 쓴 일기의 것을 남겨요.
          </p>
          <p className="mt-3 line-clamp-3 break-words border-l-2 border-line pl-3 leading-[1.75]">{textOf(asking.item)}</p>
          <Buttons busy={busy} onCancel={() => setAsking(null)} onOk={() => restore(asking.item, true)} ok="이어 붙이기" />
        </Sheet>
      )}
      {(asking?.kind === "delete" || asking?.kind === "empty") && (
        <Sheet title={asking.kind === "empty" ? "휴지통을 비울까요?" : "완전히 지울까요?"} variant="confirm" z={z + 10} busy={busy} onClose={() => setAsking(null)}>
          <p className="leading-[1.75] text-muted">
            {asking.kind === "empty" ? `지운 기록 ${items?.length ?? 0}개와 사진이` : "이 기록과 사진이"} 완전히 사라져요. 되돌릴 수 없어요.
          </p>
          <Buttons
            danger
            busy={busy}
            onCancel={() => setAsking(null)}
            onOk={() => erase(asking.kind === "empty" ? (items ?? []) : [asking.item])}
            ok={asking.kind === "empty" ? "비우기" : "완전히 지우기"}
          />
        </Sheet>
      )}
      {toast && <NoteToast>{toast}</NoteToast>}
    </Sheet>
  );
}

function Buttons({ busy, danger, ok, onOk, onCancel }: { busy: boolean; danger?: boolean; ok: string; onOk: () => void; onCancel: () => void }) {
  return (
    <div className="mt-5 grid grid-cols-2 gap-2">
      <button type="button" onClick={onCancel} disabled={busy} className="bq-outline">
        취소
      </button>
      <button type="button" onClick={onOk} disabled={busy} className={danger ? "bq-btn-danger" : "bq-btn"}>
        {busy ? "잠시만요…" : ok}
      </button>
    </div>
  );
}
