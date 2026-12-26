// 이 파일이 하는 일: 메모·일기를 지운 뒤 8초 동안 "되돌리기"를 보여 준다
// 지운 메모의 상세 창은 바로 닫히므로, 창과 함께 사라지지 않게 AppShell이 이 알림을 맨 위에 하나만 그려 둔다.
// 지우는 쪽은 offerUndo(id)만 부른다. 놓쳤어도 설정 → 휴지통에서 30일 동안 되돌릴 수 있다
"use client";

import { useEffect, useRef, useState } from "react";
import { NoteToast } from "@/components/notes/NoteToast";
import { refetchNotes } from "@/components/notes/useNoteGraph";
import { restoreNote } from "@/lib/note-trash";

const UNDO_MS = 8000;
const UNDOING = "되돌리는 중이에요…";

interface Deleted {
  id: string;
  what: "메모" | "일기";
}
let show: ((deleted: Deleted | null) => void) | null = null;

export const offerUndo = (id: string, what: Deleted["what"]) => show?.({ id, what });
export const dropUndo = () => show?.(null);

/** onChange: 되돌린 뒤 책 메모 수·퀘스트를 다시 세게 */
export function UndoDelete({ onChange }: { onChange: () => void }) {
  const [state, setState] = useState<{ deleted?: Deleted; message: string } | null>(null);
  const turn = useRef(0); // 새 알림이 뜰 때마다 오른다 — 앞서 누른 되돌리기의 결과가 새 "되돌리기"를 가리지 않게

  useEffect(() => {
    show = (deleted) => {
      turn.current++;
      setState(deleted && { deleted, message: `${deleted.what}를 휴지통에 넣었어요` });
    };
    return () => {
      show = null;
    };
  }, []);
  useEffect(() => {
    if (!state || state.message === UNDOING) return;
    const t = setTimeout(() => setState(null), state.deleted ? UNDO_MS : 2500);
    return () => clearTimeout(t);
  }, [state]);

  async function undo({ id, what }: Deleted) {
    const mine = ++turn.current;
    setState({ message: UNDOING });
    const result = await restoreNote(id);
    refetchNotes();
    onChange();
    if (mine !== turn.current) return; // 그사이 다른 기록을 지웠다. 되돌리지 못했어도 휴지통에 남아 있다
    setState({
      message:
        result.state === "done"
          ? `${what}를 되돌렸어요`
          : result.state === "journal-exists"
            ? "그날 새로 쓴 일기가 있어요. 설정의 휴지통에서 합칠 수 있어요"
            : "되돌리지 못했어요. 설정의 휴지통에서 다시 해 보세요",
    });
  }

  if (!state) return null;
  return (
    <NoteToast>
      <span className="min-w-0">{state.message}</span>
      {state.deleted && (
        <button type="button" onClick={() => void undo(state.deleted!)} className="-my-2 min-h-11 flex-none px-1 font-semibold underline underline-offset-4">
          되돌리기
        </button>
      )}
    </NoteToast>
  );
}
