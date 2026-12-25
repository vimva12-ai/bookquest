// 이 파일이 하는 일: 하루 일기 — 이미 쓴 일기는 읽는 모습으로, "수정"·"일기 쓰기"를 누르면 쓰는 모습으로 (기분 5단계, 본문, 저장/삭제)
// - 하루에 하나. 저장하면 reading_notes에 source='journal'(비공개 고정)로 들어간다
// - 쓰는 중인 내용은 계정·날짜별로 localStorage에 임시 저장 → 날짜를 옮기거나 탭을 나가도, 앱을 다시 열어도 남는다 (저장·삭제하면 지운다)
//   키에 계정 id가 들어가므로 같은 브라우저에서 다른 계정으로 로그인해도 남의 초안이 보이지 않는다
//   쓰던 초안이 있으면 처음부터 쓰는 모습으로 연다
// - 부모(RecordTab)가 key={날짜|일기 id}로 그리므로 날짜·일기가 바뀌면 새로 시작한다 (아래 useState 초기값)
// - 본문을 고치면 예전 태그를 비우고, 계정 설정에서 일기 AI가 켜져 있으면(journalAi) 다시 만든다
// - 저장하는 사이에 더 쓴 글자는 버리지 않는다 (latest ref로 비교해 초안으로 남긴다)
"use client";

import { useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { noteTags } from "@/lib/tags";
import { MOODS, moodInfo } from "@/lib/journal";
import { NoteText } from "@/components/notes/NoteText";
import { TagChips } from "@/components/notes/TagChips";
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
}

const draftKey = (userId: string, date: string) => `bq-journal-draft:${userId}:${date}`;

function readDraft(userId: string, date: string): Draft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(draftKey(userId, date));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    return { content: typeof d.content === "string" ? d.content : "", mood: typeof d.mood === "number" ? d.mood : null };
  } catch {
    return null;
  }
}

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
  onToast,
}: Props) {
  const saved: Draft = { content: journal?.content ?? "", mood: journal?.mood ?? null };
  // 처음 값: 임시 저장본이 저장된 일기와 다르면 그것을 이어서 쓴다
  const [initial] = useState(() => {
    const d = readDraft(userId, date);
    const restored = d !== null && (d.content !== saved.content || d.mood !== saved.mood);
    return { draft: restored ? d : saved, restored };
  });
  const [content, setContent] = useState(initial.draft.content);
  const [mood, setMood] = useState<number | null>(initial.draft.mood);
  const [busy, setBusy] = useState(false);
  const once = useSingleRun();
  const [draftFailed, setDraftFailed] = useState(false);
  const draftLost = useRef(false); // draftFailed와 같은 값 — 저장이 끝났을 때 "지금" 값을 보려고
  const [editing, setEditing] = useState(initial.restored);
  const [focusText, setFocusText] = useState(false); // 쓰는 모습으로 바뀔 때 본문에 커서를 둘지 (기분부터 고르면 자판을 띄우지 않는다)
  const [sheet, setSheet] = useState<"menu" | "delete" | "discard" | null>(null);
  // 다른 기기에서 고친 일기가 새로 도착하면, 쓰는 중이 아닐 때만 입력값도 맞춘다 (안 그러면 "수정"을 눌렀을 때 옛 내용이 나온다)
  const [synced, setSynced] = useState(saved);
  if (synced.content !== saved.content || synced.mood !== saved.mood) {
    setSynced(saved);
    if (!editing) {
      setContent(saved.content);
      setMood(saved.mood);
    }
  }
  // 지금 입력창에 있는 값 (저장 요청이 끝났을 때, 그사이 더 쓴 내용이 있는지 비교하려고)
  const latest = useRef<Draft>(initial.draft);

  const dirty = content.trim() !== saved.content.trim() || mood !== saved.mood;
  const canSave = dirty && (content.trim().length > 0 || mood !== null) && !busy;
  const isToday = date === today;

  function update(next: Draft) {
    latest.current = next;
    setContent(next.content);
    setMood(next.mood);
    const same = next.content.trim() === saved.content.trim() && next.mood === saved.mood;
    draftLost.current = !writeDraft(userId, date, same ? null : next);
    setDraftFailed(draftLost.current);
  }

  function startWriting() {
    latest.current = { content, mood };
    setFocusText(true);
    setEditing(true);
  }

  // 저장한 일기로 되돌린다 (초안도 지운다)
  function discard() {
    update(saved);
    setSheet(null);
    setEditing(false);
  }

  async function save() {
    if (!canSave) return;
    setBusy(true);
    const supabase = getSupabaseBrowserClient();
    const text = content.trim();
    const sentMood = mood;
    const contentChanged = text !== saved.content.trim();
    const aiOn = journalAi;
    let id = journal?.id ?? null;
    const isNew = !journal;

    if (journal) {
      // 본문이 바뀌면 예전 본문으로 만든 태그를 비운다 (태그 칸이 없는 DB면 보내지 않음).
      // 일기 AI가 켜져 있으면 아래에서 다시 만들고, 꺼져 있으면 비운 채로 둔다 (나중에 켜면 그때 채워진다)
      const resetTags = contentChanged && journal.tags !== undefined;
      const { data, error } = await supabase
        .from("reading_notes")
        .update({ content: text, mood: sentMood, ...(resetTags ? { tags: null } : {}) })
        .eq("id", journal.id)
        .select("id");
      if (error) {
        setBusy(false);
        onToast("저장하지 못했어요");
        return;
      }
      if (!data || data.length === 0) {
        // 다른 창·기기에서 이 일기를 지웠다 → 쓰던 내용은 초안으로 남기고, 새 기록으로 다시 연다
        writeDraft(userId, date, latest.current);
        setBusy(false);
        onToast("이 기록이 다른 곳에서 지워졌어요. 다시 저장해 주세요");
        await reload();
        return;
      }
    } else {
      const { data, error } = await supabase
        .from("reading_notes")
        .insert({
          user_id: userId,
          book_id: null,
          content: text,
          page: null,
          is_public: false,
          source: "journal",
          source_app: null,
          record_date: date,
          mood: sentMood,
        })
        .select("id")
        .single();
      if (error || !data) {
        setBusy(false);
        if (error?.code === "23505") {
          // 다른 창에서 같은 날 일기를 먼저 저장함 → 불러온 뒤 쓰던 내용은 임시 저장본으로 이어 쓴다
          onToast("이 날 기록이 이미 있어서 불러왔어요. 다시 저장해 주세요");
          await reload();
        } else if (error && ["23514", "42703", "PGRST204"].includes(error.code)) {
          onToast(MIGRATION_MSG);
        } else {
          onToast("저장하지 못했어요");
        }
        return;
      }
      id = data.id;
    }

    // 저장하는 사이에 더 쓴 내용이 있으면 초안으로 남긴다 (새 기록은 저장 뒤 다시 그려지므로 초안에서 이어 쓴다)
    // 저장을 기다리는 동안 다른 날에 다녀왔으면 입력창이 새로 만들어져 latest는 옛 글이다 → 임시 저장된 글(가장 최근 것)로 본다
    const newest = (draftLost.current ? null : readDraft(userId, date)) ?? latest.current;
    const more = newest.content.trim() !== text || newest.mood !== sentMood ? newest : null;
    writeDraft(userId, date, more);
    const failed = await linkRefs(id!, text);
    await reload();
    setBusy(false);
    // 불러오는 사이에 더 쓴 글이 있으면 쓰는 모습 그대로 둔다
    setEditing(latest.current.content.trim() !== text || latest.current.mood !== sentMood);
    onToast(failed ? "저장했어요 ([[링크]] 일부는 잇지 못했어요)" : "저장했어요");
    if (aiOn && text && (isNew || contentChanged)) void autoTag([id!], !isNew);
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
    await reload();
    onToast("삭제했어요");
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
            <NoteText content={saved.content} refIndex={refIndex} onOpen={onOpenNote} />
          </div>
        ) : (
          <p className="mt-4 text-[16px] leading-[1.75] text-muted">기분만 남긴 날이에요.</p>
        )}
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
            <p className="leading-[1.75] text-muted">지운 일기는 되돌릴 수 없어요. 이어 둔 메모는 그대로 남아요.</p>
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
                update({ content, mood: on ? null : m.value });
                if (!editing) setFocusText(false);
                setEditing(true);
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
            onChange={(v) => update({ content: v, mood })}
            notes={notes}
            bookTitleById={bookTitleById}
            excludeId={journal?.id}
            placeholder={isToday ? "오늘 있었던 일, 떠오른 생각을 적어 보세요" : "이날 있었던 일을 적어 보세요"}
            rows={8}
            className="bq-input block resize-y"
            label="일기"
            autoFocus={focusText}
            toolbar={{
              end: (
                <span className="flex flex-none gap-1.5">
                  <button
                    type="button"
                    onClick={() => (dirty ? setSheet("discard") : setEditing(false))}
                    disabled={busy}
                    className="bq-outline bq-sm"
                  >
                    취소
                  </button>
                  <button type="button" onClick={() => void once(save)} disabled={!canSave} className="bq-btn bq-sm">
                    {busy ? "저장 중…" : "저장"}
                  </button>
                </span>
              ),
            }}
          />
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted">
            <Icon name="lock" size={16} />
            {dirty
              ? draftFailed
                ? "이 기기에 임시 저장하지 못했어요. 저장을 눌러 남겨 주세요"
                : initial.restored && content === initial.draft.content && mood === initial.draft.mood
                ? "쓰던 내용을 이어서 불러왔어요. 저장을 눌러 남겨 주세요"
                : "이 기기에 임시 저장했어요. 저장을 눌러 남겨 주세요"
              : "나만 볼 수 있어요. 쓰는 동안 임시 저장돼요"}
          </p>
        </div>
      ) : (
        <button type="button" onClick={startWriting} className="bq-btn mt-4 w-full">
          <Icon name="record" size={19} />
          일기 쓰기
        </button>
      )}

      {sheet === "discard" && (
        <Sheet title="쓰던 내용을 지울까요?" variant="confirm" onClose={() => setSheet(null)}>
          <p className="leading-[1.75] text-muted">
            {journal ? "마지막으로 저장한 일기로 돌아가요." : "이날 쓰던 글과 고른 기분이 지워져요."}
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
