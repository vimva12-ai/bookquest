// 이 파일이 하는 일: 하루 일기 — 이미 쓴 일기는 읽는 모습으로, "수정"·"일기 쓰기"를 누르면 쓰는 모습으로 (기분 5단계, 본문, 저장/삭제)
// - 하루에 하나. 저장하면 reading_notes에 source='journal'(비공개 고정)로 들어간다
// - 쓰는 중인 내용은 계정·날짜별로 localStorage에 임시 저장 → 날짜를 옮기거나 탭을 나가도, 앱을 다시 열어도 남는다 (저장·삭제하면 지운다)
//   키에 계정 id가 들어가므로 같은 브라우저에서 다른 계정으로 로그인해도 남의 초안이 보이지 않는다
//   쓰던 초안이 있으면 처음부터 쓰는 모습으로 연다
// - 부모(RecordTab)가 key={날짜|일기 id}로 그리므로 날짜·일기가 바뀌면 새로 시작한다 (아래 useState 초기값)
// - 본문을 고치면 예전 태그를 비우고, 계정 설정에서 일기 AI가 켜져 있으면(journalAi) 다시 만든다
// - 저장하는 사이에 더 쓴 글자는 버리지 않는다 (latest ref로 비교해 초안으로 남긴다)
// - 쓰기 시작했을 때의 일기(base)를 초안과 함께 적어 두고, 그사이 다른 기기에서 먼저 고쳤거나 같은 날 일기를 새로 썼으면
//   덮어쓰지 않고 두 글을 보여 준다 (ConflictSheet)
"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { noteTags } from "@/lib/tags";
import { MOODS, moodInfo } from "@/lib/journal";
import { useMemoTools } from "@/lib/memo-tools";
import { baseOf, insertNote, mergePhotos, mergeTexts, samePhotos, signOf, updateNote, type NewNote, type NoteBase } from "@/lib/note-save";
import { ConflictSheet } from "@/components/notes/ConflictSheet";
import { PhotoGallery } from "@/components/notes/NotePhotos";
import { NoteText } from "@/components/notes/NoteText";
import { TagChips } from "@/components/notes/TagChips";
import { offerUndo } from "@/components/notes/UndoDelete";
import { useWritingTools } from "@/components/notes/useWritingTools";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import { MoodFace } from "@/components/record/MoodFace";
import { Icon } from "@/components/ui/Icon";
import { RowButton, Sheet } from "@/components/ui/kit";
import type { ReadingNote } from "@/types/database";
import { useSingleRun } from "@/lib/single-run";

const MIGRATION_MSG = "DB 업데이트가 필요해요 (supabase-migration-journal.sql)";

interface Draft {
  content: string;
  mood: number | null;
  photos: string[];
  id: string | null; // 새 일기의 id — 답을 못 받아 다시 저장해도 같은 일기가 되게
  tried?: string[]; // 그 id로 저장을 눌러 보낸 내용들 (signOf)
  base?: NoteBase | null; // 쓰기 시작했을 때 저장돼 있던 일기 (null = 없었다. 이 칸이 생기기 전의 초안에는 없다 — 저장된 일기가 있으면 비교하게 null로 본다)
}

const draftKey = (userId: string, date: string) => `bq-journal-draft:${userId}:${date}`;

function readDraft(userId: string, date: string): Draft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(draftKey(userId, date));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    return {
      content: typeof d.content === "string" ? d.content : "",
      mood: typeof d.mood === "number" ? d.mood : null,
      photos: Array.isArray(d.photos) ? d.photos.filter((x) => typeof x === "string") : [],
      id: typeof d.id === "string" ? d.id : null,
      base: d.base,
      tried: Array.isArray(d.tried) ? d.tried : undefined,
    };
  } catch {
    return null;
  }
}

/** 이 초안이 고치고 있던 일기 (null = 새 일기를 쓰던 것 — 저장된 일기가 있으면 저장할 때 두 글을 비교한다) */
function baseOfDraft(d: Draft, journal: ReadingNote | null): NoteBase | null {
  if (d.base) return d.base;
  // 저장은 됐는데 답만 못 받은 내 새 일기고 그 뒤 아무도 고치지 않았으면, 그 일기를 고치는 것으로 본다
  const mine = journal && journal.id === d.id && (journal.rev ?? 1) === 1 && d.tried?.includes(signOf(journal));
  return mine ? baseOf(journal) : null;
}

// 떠 있는 일기 칸들 (임시 저장 이름 → 사진 붙이기).
// 사진을 올리는 사이 다른 날에 다녀오면 칸이 새로 만들어지므로, 다 올라간 사진은 지금 떠 있는 칸에 붙인다
const openEditors = new Map<string, (path: string) => void>();
// 쓰던 내용을 버린 횟수 (임시 저장 이름 → 횟수). 버리기 전에 올리기 시작한 사진은 다 올라가도 붙이지 않는다
const discards = new Map<string, number>();

/** 저장하지 못했으면 false (저장 공간이 없거나 막혀 있음) */
function writeDraft(userId: string, date: string, d: Draft | null): boolean {
  try {
    if (d) window.localStorage.setItem(draftKey(userId, date), JSON.stringify(d));
    else window.localStorage.removeItem(draftKey(userId, date));
    return true;
  } catch {
    return d === null;
  }
}

type Written = Pick<Draft, "content" | "mood" | "photos">;
const sameDraft = (a: Written, b: Written) => a.content.trim() === b.content.trim() && a.mood === b.mood && samePhotos(a.photos, b.photos);

interface Props {
  userId: string;
  date: string;
  today: string;
  journal: ReadingNote | null; // 그 날짜에 저장된 일기
  notes: ReadingNote[];
  refIndex: Map<string, ReadingNote>;
  linkRefs: (noteId: string, content: string) => Promise<number>; // 본문의 [[링크]] 잇기 — 잇지 못한 개수를 돌려준다
  bookTitleById: Map<string, string>;
  tagging: boolean;
  journalAi: boolean; // 일기 본문을 AI(자동 태그)에 보내도 되는지 — 계정 설정
  reload: () => Promise<unknown>;
  autoTag: (ids: string[], retry?: boolean) => Promise<number>;
  onOpenNote: (id: string) => void; // 본문 속 [[링크]]·이어진 메모 보기
  onCheck: (noteId: string, line: number, text: string, done: boolean) => Promise<void>; // 본문 속 체크 칸 켜고 끄기
  onToast: (message: string) => void;
}

export function JournalEditor({
  userId,
  date,
  today,
  journal,
  notes,
  refIndex,
  linkRefs,
  bookTitleById,
  tagging,
  journalAi,
  reload,
  autoTag,
  onOpenNote,
  onCheck,
  onToast,
}: Props) {
  const canAttach = useMemoTools() === true;
  const saved: Draft = { content: journal?.content ?? "", mood: journal?.mood ?? null, photos: journal?.photos ?? [], id: null };
  // 처음 값: 임시 저장본이 저장된 일기와 다르면 그것을 이어서 쓴다
  const [initial] = useState(() => {
    const d = readDraft(userId, date);
    const restored = d !== null && !sameDraft(d, saved);
    return { draft: restored ? d : saved, restored, base: restored ? baseOfDraft(d, journal) : journal && baseOf(journal) };
  });
  const base = useRef<NoteBase | null>(initial.base);
  const [conflict, setConflict] = useState<ReadingNote | null>(null); // 다른 기기에서 먼저 저장한 일기
  const [content, setContent] = useState(initial.draft.content);
  const [mood, setMood] = useState<number | null>(initial.draft.mood);
  const [photos, setPhotos] = useState(initial.draft.photos);
  const [busy, setBusy] = useState(false);
  const once = useSingleRun();
  const [draftFailed, setDraftFailed] = useState(false);
  const draftLost = useRef(false); // draftFailed와 같은 값 — 저장이 끝났을 때 "지금" 값을 보려고
  const [editing, setEditing] = useState(initial.restored);
  const [focusText, setFocusText] = useState(false); // 쓰는 모습으로 바뀔 때 본문에 커서를 둘지 (기분부터 고르면 자판을 띄우지 않는다)
  const [sheet, setSheet] = useState<"menu" | "delete" | "discard" | null>(null);
  // 다른 기기에서 고친 일기가 새로 도착하면, 쓰는 중이 아닐 때만 입력값도 맞춘다 (안 그러면 "수정"을 눌렀을 때 옛 내용이 나온다)
  const [synced, setSynced] = useState(saved);
  if (!sameDraft(synced, saved)) {
    setSynced(saved);
    if (!editing) {
      setContent(saved.content);
      setMood(saved.mood);
      setPhotos(saved.photos);
    }
  }
  // 지금 입력창에 있는 값 (저장 요청이 끝났을 때, 그사이 더 쓴 내용이 있는지 비교하려고)
  const latest = useRef<Draft>(initial.draft);

  // 올라간 사진을 붙인다. 올리는 사이 다른 날로 옮겼으면 이날의 임시 저장에 붙여, 돌아왔을 때 보이게 한다
  const slot = draftKey(userId, date);
  function attachPhoto(path: string) {
    beginEdit();
    update({ ...latest.current, photos: [...latest.current.photos, path] });
  }
  useEffect(() => {
    openEditors.set(slot, attachPhoto);
    return () => {
      if (openEditors.get(slot) === attachPhoto) openEditors.delete(slot);
    };
  });
  const [firstRound] = useState(() => discards.get(slot) ?? 0);
  const round = useRef(firstRound);
  function addPhoto(path: string) {
    if (round.current !== (discards.get(slot) ?? 0)) return; // 다른 날에 다녀와서 버렸다
    const attach = openEditors.get(slot);
    if (attach) return attach(path);
    const now = readDraft(userId, date) ?? { ...latest.current, base: base.current };
    writeDraft(userId, date, { ...now, photos: [...now.photos, path] });
  }
  const writing = useWritingTools({
    userId,
    photos,
    canAttach,
    onAddPhoto: addPhoto,
    onRemovePhoto: (path) => update({ ...latest.current, photos: latest.current.photos.filter((x) => x !== path) }),
    onNotice: onToast,
    busy,
  });

  const changed = !sameDraft({ content, mood, photos }, saved);
  const dirty = changed || writing.uploading;
  const canSave = changed && (content.trim().length > 0 || mood !== null || photos.length > 0) && !writing.uploading && !busy;
  const isToday = date === today;

  function update(next: Draft) {
    latest.current = next;
    setContent(next.content);
    setMood(next.mood);
    setPhotos(next.photos);
    draftLost.current = !writeDraft(userId, date, sameDraft(next, saved) ? null : { ...next, base: base.current });
    setDraftFailed(draftLost.current);
  }

  function startWriting() {
    beginEdit();
    setFocusText(true);
  }
  // 지금 저장된 일기를 고치기 시작한다
  function beginEdit() {
    if (editing) return;
    base.current = journal && baseOf(journal);
    latest.current = saved; // 입력칸이 아니라 저장된 일기에서 시작한다 (다른 기기에서 고친 것과 합쳐 저장됐을 수 있다)
    setContent(saved.content);
    setMood(saved.mood);
    setPhotos(saved.photos);
    setEditing(true);
  }

  // 저장한 일기로 되돌린다 (초안도 지운다)
  function discard() {
    writing.cancelUploads(); // 올리던 사진이 버린 뒤에 붙지 않게
    round.current = (discards.get(slot) ?? 0) + 1;
    discards.set(slot, round.current);
    update(saved);
    setSheet(null);
    setEditing(false);
  }

  // over: 내 글로 덮어쓰기로 했을 때, 그 위에 저장할 다른 기기의 일기
  async function save(over?: ReadingNote) {
    if (!canSave) return;
    const from = base.current; // 쓰기 시작했을 때의 일기 (null이면 새 일기)
    if (!from && journal && !over) {
      setConflict(journal); // 새 일기를 쓰는 사이 다른 기기에서 같은 날 일기를 먼저 남겼다
      return;
    }
    setBusy(true);
    const supabase = getSupabaseBrowserClient();
    const text = content.trim();
    const sent = { content, mood, photos };
    const contentChanged = !from || text !== from.content.trim() || (over !== undefined && text !== over.content.trim());
    const aiOn = journalAi;
    const onto = over ? baseOf(over) : from;
    const row: NewNote = {
      id: latest.current.id ?? crypto.randomUUID(),
      user_id: userId,
      book_id: null,
      content: text,
      page: null,
      is_public: false,
      source: "journal",
      source_app: null,
      record_date: date,
      mood,
      ...(photos.length > 0 ? { photos } : {}),
    };
    const tried = latest.current.tried ?? [];
    // 답을 못 받아 다시 저장해도 같은 일기가 되게 id와 보낸 내용을 초안에 함께 남긴다
    if (!onto) update({ ...latest.current, id: row.id, tried: [...new Set([...tried, signOf(row)])] });
    const result = onto
      ? await updateNote(supabase, onto, {
          // 바꾼 것만 보낸다. 본문이 바뀌면 예전 본문으로 만든 태그를 비운다 (태그 칸이 없는 DB면 보내지 않음) —
          // 일기 AI가 켜져 있으면 아래에서 다시 만들고, 꺼져 있으면 비운 채로 둔다 (나중에 켜면 그때 채워진다)
          // 덮어쓰기면 비교 창에서 고른 글·기분·사진을 모두 보낸다 (두 기기의 것이 섞여 고른 것과 달라지지 않게)
          ...(contentChanged ? { content: text, ...(journal?.tags !== undefined ? { tags: null } : {}) } : {}),
          ...(over || !from || mood !== from.mood ? { mood } : {}),
          ...((over ? over.photos !== undefined : !samePhotos(photos, from?.photos)) ? { photos } : {}),
        })
      : await insertNote(supabase, row, tried);

    if (result.state === "conflict") {
      setBusy(false);
      setConflict(result.theirs);
      void reload();
      return;
    }
    setConflict(null);
    if (result.state === "gone") {
      // 다른 창·기기에서 이 일기를 지웠다 → 쓰던 내용은 초안으로 남기고, 새 기록으로 다시 연다
      base.current = null;
      writeDraft(userId, date, { ...latest.current, id: null, base: null });
      setBusy(false);
      onToast("이 기록이 다른 곳에서 지워졌어요. 다시 저장해 주세요");
      await reload();
      return;
    }
    if (result.state === "failed") {
      setBusy(false);
      if (result.code === "23505") {
        // 다른 기기에서 같은 날 일기를 먼저 저장했다 → 불러오면 쓰던 내용은 임시 저장본으로 이어 쓰고, 다시 저장할 때 두 글을 비교한다
        onToast("이날 다른 기기에서 쓴 일기가 있어요. 다시 저장하면 두 글을 비교해 볼 수 있어요");
        await reload();
      } else if (["23514", "42703", "PGRST204"].includes(result.code ?? "")) {
        onToast(MIGRATION_MSG);
      } else {
        onToast("저장하지 못했어요");
      }
      return;
    }

    // 저장하는 사이에 더 쓴 내용이 있으면 초안으로 남긴다 (새 기록은 저장 뒤 다시 그려지므로 초안에서 이어 쓴다)
    // 저장을 기다리는 동안 다른 날에 다녀왔으면 입력창이 새로 만들어져 latest는 옛 글이다 → 임시 저장된 글(가장 최근 것)로 본다
    const newest = (draftLost.current ? null : readDraft(userId, date)) ?? latest.current;
    const now: Draft = { content: result.note.content, mood: result.note.mood ?? null, photos: result.note.photos ?? [], id: null };
    // 칸마다: 저장하는 사이 더 고쳤으면 그대로 두고, 아니면 저장된 것으로 맞춘다 (다른 기기에서 고친 칸과 합쳐 저장됐을 수 있다)
    const wrote = { content: newest.content !== sent.content, mood: newest.mood !== sent.mood, photos: !samePhotos(newest.photos, sent.photos) };
    const theirs = { content: now.content !== text, mood: now.mood !== sent.mood, photos: !samePhotos(now.photos, sent.photos) };
    const rest: Draft = {
      content: wrote.content ? newest.content : now.content,
      mood: wrote.mood ? newest.mood : now.mood,
      photos: wrote.photos ? newest.photos : now.photos,
      id: null,
    };
    // 다른 기기에서 고친 칸을 그사이 나도 더 고쳤으면, 고치기 시작한 일기를 그대로 두어 다음 저장 때 두 글을 비교하게 한다
    const clash = (["content", "mood", "photos"] as const).some((k) => wrote[k] && theirs[k]);
    base.current = clash ? onto : baseOf(result.note);
    writeDraft(userId, date, sameDraft(rest, now) ? null : { ...rest, base: base.current });
    latest.current = rest;
    setContent(rest.content);
    setMood(rest.mood);
    setPhotos(rest.photos);
    const failed = await linkRefs(result.note.id, text);
    await reload();
    setBusy(false);
    // 불러오는 사이에 더 쓴 글이 있으면 쓰는 모습 그대로 둔다
    setEditing(!sameDraft(latest.current, now));
    onToast(failed ? "저장했어요 ([[링크]] 일부는 잇지 못했어요)" : "저장했어요");
    if (aiOn && text && contentChanged) void autoTag([result.note.id], Boolean(onto));
  }

  // 두 글을 이어서 쓰는 칸에 넣는다. 이제부터는 다른 기기의 일기를 고치는 것으로 본다 (저장은 직접 누른다)
  function mergeWith(theirs: ReadingNote) {
    const from = base.current;
    base.current = baseOf(theirs);
    update({
      content: mergeTexts(theirs.content, content),
      mood: from && mood === from.mood ? theirs.mood ?? null : (mood ?? theirs.mood ?? null),
      photos: samePhotos(photos, from?.photos) ? (theirs.photos ?? []) : mergePhotos(theirs.photos, photos),
      id: null,
    });
    setConflict(null);
    onToast("두 글을 이어 붙였어요. 확인하고 저장해 주세요");
  }

  async function handleDelete() {
    if (!journal) return;
    setBusy(true);
    // 연결(note_links)은 DB에서 함께 지워진다 (ON DELETE CASCADE)
    const { error } = await getSupabaseBrowserClient().from("reading_notes").delete().eq("id", journal.id);
    setSheet(null);
    if (error) {
      setBusy(false);
      onToast("삭제하지 못했어요");
      return;
    }
    writeDraft(userId, date, null);
    if (journal.rev !== undefined) offerUndo(journal.id, "일기");
    else onToast("삭제했어요");
    await reload();
  }

  const tags = journal ? noteTags(journal) : [];
  const savedAt = journal ? new Date(journal.created_at) : null;
  const savedMood = moodInfo(saved.mood);

  // ── 읽는 모습 ──
  if (journal && !editing) {
    return (
      <section className="border-t-2 border-ink pt-4">
        <div className="flex items-center justify-between gap-2.5">
          {savedMood ? (
            <div className="flex min-w-0 items-center gap-2.5 text-accent">
              <MoodFace mood={savedMood.value} size={40} />
              <h2 className="text-[20px]">{savedMood.label}</h2>
            </div>
          ) : (
            <h2 className="text-[20px]">일기</h2>
          )}
          <button type="button" onClick={() => setSheet("menu")} aria-label="일기 관리" className="bq-icon -mr-2.5">
            <Icon name="more" />
          </button>
        </div>

        {saved.content.trim() ? (
          <div className="mt-4 whitespace-pre-wrap text-[18px] leading-[1.85] tracking-[-0.025em]">
            <NoteText
              content={saved.content}
              refIndex={refIndex}
              onOpen={onOpenNote}
              lines
              onCheck={journal.rev !== undefined ? (line, text, done) => onCheck(journal.id, line, text, done) : undefined}
            />
          </div>
        ) : (
          saved.photos.length === 0 && <p className="mt-4 text-[16px] leading-[1.75] text-muted">기분만 남긴 날이에요.</p>
        )}
        <PhotoGallery photos={saved.photos} className="mt-4" />
        <TagChips tags={tags} pending={tagging} className="mt-4" />

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
            <Icon name="lock" size={16} />
            나만 보는 일기{savedAt && ` · ${savedAt.getMonth() + 1}/${savedAt.getDate()} 처음 저장`}
          </span>
          <button type="button" onClick={startWriting} className="bq-link flex-none text-accent">
            <Icon name="record" size={18} />
            수정
          </button>
        </div>

        {sheet === "menu" && (
          <Sheet title="일기 관리" onClose={() => setSheet(null)}>
            <RowButton
              icon="record"
              title="수정"
              onClick={() => {
                setSheet(null);
                startWriting();
              }}
            />
            <RowButton
              icon="link"
              title="이어진 메모 보기"
              onClick={() => {
                setSheet(null);
                onOpenNote(journal.id);
              }}
            />
            <RowButton icon="trash" title={<span className="text-danger">삭제</span>} onClick={() => setSheet("delete")} />
          </Sheet>
        )}
        {sheet === "delete" && (
          <Sheet title="이날의 일기를 지울까요?" variant="confirm" busy={busy} onClose={() => setSheet(null)}>
            <p className="leading-[1.75] text-muted">
              {journal.rev !== undefined ? "휴지통에 30일 동안 남아 있어서 되돌릴 수 있어요." : "지운 일기는 되돌릴 수 없어요."} 이어 둔 메모는 그대로 남아요.
            </p>
            <div className="mt-5 flex gap-2.5">
              <button type="button" onClick={() => setSheet(null)} disabled={busy} className="bq-outline flex-1">
                취소
              </button>
              <button type="button" onClick={handleDelete} disabled={busy} className="bq-btn-danger flex-1">
                {busy ? "지우는 중…" : "삭제"}
              </button>
            </div>
          </Sheet>
        )}
      </section>
    );
  }

  // ── 쓰는 모습 (아직 일기가 없는 날은 기분 고르기까지만 먼저 보인다) ──
  return (
    <section className="border-t-2 border-ink pt-5">
      <h2 className="text-[17px]">{isToday ? "오늘은 어떤 하루였나요?" : "이날은 어떤 하루였나요?"}</h2>
      <div className="mt-2.5 grid grid-cols-5 gap-1" role="group" aria-label="기분">
        {MOODS.map((m) => {
          const on = mood === m.value;
          return (
            <button
              key={m.value}
              type="button"
              aria-pressed={on}
              aria-label={m.label}
              onClick={() => {
                if (!editing) setFocusText(false);
                beginEdit();
                update({ ...latest.current, mood: on ? null : m.value });
              }}
              className={`grid min-h-14 place-items-center rounded ${on ? "bg-wash text-accent" : "text-muted"}`}
            >
              <MoodFace mood={m.value} size={34} />
            </button>
          );
        })}
      </div>
      <p className={`mt-1.5 text-center text-[14px] ${mood !== null ? "font-semibold text-accent" : "text-muted"}`}>
        {moodInfo(mood)?.label ?? "기분은 고르지 않아도 괜찮아요"}
      </p>

      {editing ? (
        <div className="mt-4">
          <WikiTextarea
            value={content}
            onChange={(v) => update({ ...latest.current, content: v })}
            notes={notes}
            bookTitleById={bookTitleById}
            excludeId={journal?.id}
            placeholder={isToday ? "오늘 있었던 일, 떠오른 생각을 적어 보세요" : "이날 있었던 일을 적어 보세요"}
            rows={8}
            className="bq-input block resize-y"
            label="일기"
            autoFocus={focusText}
            tools={writing.tools}
          />
          {writing.photoRow}
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted">
            <Icon name="lock" size={16} />
            {changed
              ? draftFailed
                ? "이 기기에 임시 저장하지 못했어요. 저장을 눌러 남겨 주세요"
                : initial.restored && sameDraft({ content, mood, photos }, initial.draft)
                ? "쓰던 내용을 이어서 불러왔어요. 저장을 눌러 남겨 주세요"
                : "이 기기에 임시 저장했어요. 저장을 눌러 남겨 주세요"
              : "나만 볼 수 있어요. 쓰는 동안 임시 저장돼요"}
          </p>
          <div className="mt-4 flex gap-2.5">
            <button type="button" onClick={() => (dirty ? setSheet("discard") : setEditing(false))} disabled={busy} className="bq-outline flex-1">
              취소
            </button>
            <button type="button" onClick={() => void once(() => save())} disabled={!canSave} className="bq-btn flex-1">
              {busy ? "저장하는 중…" : "저장"}
            </button>
          </div>
          {writing.windows}
        </div>
      ) : (
        <button type="button" onClick={startWriting} className="bq-btn mt-4 w-full">
          <Icon name="record" size={19} />
          일기 쓰기
        </button>
      )}

      {conflict && (
        <ConflictSheet
          key={`${conflict.id}-${conflict.rev}`} // 비교하는 사이 또 바뀌었으면 덮어쓸지 처음부터 다시 묻는다
          mine={{ content, mood, photos }}
          theirs={conflict}
          busy={busy}
          onMerge={() => mergeWith(conflict)}
          onOverwrite={() => void once(() => save(conflict))}
          onClose={() => setConflict(null)}
        />
      )}
      {sheet === "discard" && (
        <Sheet title="쓰던 내용을 지울까요?" variant="confirm" onClose={() => setSheet(null)}>
          <p className="leading-[1.75] text-muted">
            {journal ? "마지막으로 저장한 일기로 돌아가요." : "이날 쓰던 글과 고른 기분, 붙인 사진이 지워져요."}
          </p>
          <div className="mt-5 flex gap-2.5">
            <button type="button" onClick={() => setSheet(null)} className="bq-outline flex-1">
              계속 쓰기
            </button>
            <button type="button" onClick={discard} className="bq-btn-danger flex-1">
              지우기
            </button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
