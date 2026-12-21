// 이 파일이 하는 일: 하루 기록(일기) 쓰기 — 날짜 이동, 기분 5단계, 본문([[ 로 메모 잇기), 저장/삭제
// - 하루에 하나. 저장하면 reading_notes에 source='journal'(비공개 고정)로 들어간다
// - 쓰는 중인 내용은 계정·날짜별로 localStorage에 임시 저장 → 날짜를 옮기거나 탭을 나가도, 앱을 다시 열어도 남는다 (저장·삭제하면 지운다)
//   키에 계정 id가 들어가므로 같은 브라우저에서 다른 계정으로 로그인해도 남의 초안이 보이지 않는다
// - 부모(RecordTab)가 key={날짜|일기 id}로 그리므로 날짜·일기가 바뀌면 새로 시작한다 (아래 useState 초기값)
// - 본문을 고치면 예전 태그를 비우고, 계정 설정에서 일기 AI가 켜져 있으면(journalAi) 다시 만든다
// - 저장하는 사이에 더 쓴 글자는 버리지 않는다 (latest ref로 비교해 초안으로 남긴다)
"use client";

import { useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { linkWikiTargets } from "@/lib/notes";
import { noteTags } from "@/lib/tags";
import { MOODS, addDaysStr, relativeDayLabel } from "@/lib/journal";
import { TagChips } from "@/components/notes/TagChips";
import { WikiTextarea } from "@/components/notes/WikiTextarea";
import type { ReadingNote } from "@/types/database";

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

function writeDraft(userId: string, date: string, d: Draft | null) {
  try {
    if (d) window.localStorage.setItem(draftKey(userId, date), JSON.stringify(d));
    else window.localStorage.removeItem(draftKey(userId, date));
  } catch {
    // 저장 공간이 없으면 임시 저장만 못 한다
  }
}

interface Props {
  userId: string;
  date: string;
  today: string;
  journal: ReadingNote | null; // 그 날짜에 저장된 일기
  notes: ReadingNote[];
  refIndex: Map<string, ReadingNote>;
  linkMap: Map<string, Set<string>>;
  bookTitleById: Map<string, string>;
  tagging: boolean;
  journalAi: boolean; // 일기 본문을 AI(자동 태그)에 보내도 되는지 — 계정 설정
  reload: () => Promise<void>;
  autoTag: (ids: string[], retry?: boolean) => Promise<number>;
  onChangeDate: (date: string) => void;
  onToast: (message: string) => void;
}

export function JournalEditor({
  userId,
  date,
  today,
  journal,
  notes,
  refIndex,
  linkMap,
  bookTitleById,
  tagging,
  journalAi,
  reload,
  autoTag,
  onChangeDate,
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
  const [confirmDelete, setConfirmDelete] = useState(false);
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
    writeDraft(userId, date, same ? null : next);
  }

  async function handleSave() {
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
    const now = latest.current;
    const typedMore = now.content.trim() !== text || now.mood !== sentMood;
    writeDraft(userId, date, typedMore ? now : null);
    const failed = await linkWikiTargets(supabase, userId, id!, text, refIndex, linkMap);
    await reload();
    setBusy(false);
    onToast(failed ? "저장했어요 ([[링크]] 일부는 잇지 못했어요)" : "저장했어요");
    if (aiOn && text && (isNew || contentChanged)) void autoTag([id!], !isNew);
  }

  async function handleDelete() {
    if (!journal) return;
    setBusy(true);
    // 연결(note_links)은 DB에서 함께 지워진다 (ON DELETE CASCADE)
    const { error } = await getSupabaseBrowserClient().from("reading_notes").delete().eq("id", journal.id);
    setConfirmDelete(false);
    if (error) {
      setBusy(false);
      onToast("삭제하지 못했어요");
      return;
    }
    writeDraft(userId, date, null);
    await reload();
    onToast("삭제했어요");
  }

  const navBtn =
    "w-10 h-10 rounded-full flex items-center justify-center text-lg text-gray-600 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent";
  const tags = journal ? noteTags(journal) : [];
  const savedAt = journal ? new Date(journal.created_at) : null;

  return (
    <section className="bg-white dark:bg-[#242B24] rounded-2xl p-4 shadow-sm">
      {/* 날짜 이동 */}
      <div className="flex items-center justify-between -mx-1.5 -mt-1">
        <button onClick={() => onChangeDate(addDaysStr(date, -1))} className={navBtn} aria-label="전날">
          ‹
        </button>
        <label className="relative flex flex-col items-center cursor-pointer">
          <span className="text-[15px] font-bold text-gray-800 dark:text-gray-100">{relativeDayLabel(date, today)}</span>
          {!isToday && <span className="text-[11px] text-gray-500 dark:text-gray-400">{date.replaceAll("-", ".")}</span>}
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && onChangeDate(e.target.value > today ? today : e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer"
            aria-label="날짜 고르기"
          />
        </label>
        <button onClick={() => onChangeDate(addDaysStr(date, 1))} disabled={isToday} className={navBtn} aria-label="다음 날">
          ›
        </button>
      </div>
      {!isToday && (
        <div className="flex justify-center -mt-0.5 mb-1">
          <button
            onClick={() => onChangeDate(today)}
            className="min-h-8 px-3 rounded-full text-xs font-medium text-[#3D5A3E] dark:text-[#6BA368] hover:bg-[#5B8C5A]/10"
          >
            오늘로 ›
          </button>
        </div>
      )}

      {/* 기분 */}
      <p className="mt-3 text-[13px] font-medium text-gray-600 dark:text-gray-300">
        {isToday ? "오늘 기분은 어땠나요?" : "이날 기분은 어땠나요?"}
      </p>
      <div className="mt-2 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="기분">
        {MOODS.map((m) => {
          const on = mood === m.value;
          return (
            <button
              key={m.value}
              role="radio"
              aria-checked={on}
              aria-label={m.label}
              onClick={() => update({ content, mood: on ? null : m.value })}
              className={`h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors ${
                on
                  ? "border-[#6B7BC0] bg-[#6B7BC0]/12 dark:border-[#A9B8F0] dark:bg-[#A9B8F0]/15"
                  : "border-[#ECE8E1] dark:border-[#333D33] hover:bg-black/[0.03] dark:hover:bg-white/5"
              }`}
            >
              <span className={`text-xl leading-none ${on || mood === null ? "" : "opacity-45 grayscale-[40%]"}`}>{m.emoji}</span>
            </button>
          );
        })}
      </div>
      {mood !== null && (
        <p className="mt-1.5 text-center text-xs text-[#5566A8] dark:text-[#A9B8F0]">{MOODS[mood - 1].label}</p>
      )}

      {/* 본문 */}
      <div className="mt-3">
        <WikiTextarea
          value={content}
          onChange={(v) => update({ content: v, mood })}
          notes={notes}
          bookTitleById={bookTitleById}
          excludeId={journal?.id}
          placeholder={isToday ? "오늘 있었던 일, 떠오른 생각을 적어 보세요" : "이날 있었던 일을 적어 보세요"}
          rows={6}
          className="w-full text-base leading-7 bg-[#FAF8F4] dark:bg-[#1A1F1A] border border-[#ECE8E1] dark:border-gray-700 rounded-xl p-3 resize-none focus:outline-none focus:ring-1 focus:ring-[#6B7BC0] text-gray-800 dark:text-gray-100 placeholder:text-gray-500 dark:placeholder:text-gray-400"
          toolbar={{
            end: (
              <button
                onClick={handleSave}
                disabled={!canSave}
                className="min-h-9 px-4 rounded-lg text-[13px] font-semibold bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white disabled:opacity-40 disabled:hover:bg-[#3D5A3E]"
              >
                {busy ? "저장 중…" : journal ? "수정 저장" : "저장"}
              </button>
            ),
          }}
        />
      </div>

      <TagChips tags={tags} pending={tagging} className="mt-2.5" />

      {/* 상태 줄 */}
      <div className="mt-2 flex items-center justify-between gap-2 min-h-9">
        <span className="text-xs text-gray-500 dark:text-gray-400">
          {dirty
            ? initial.restored && content === initial.draft.content && mood === initial.draft.mood
              ? "쓰던 내용을 이어서 불러왔어요"
              : "임시 저장됨 · 저장을 눌러 남겨요"
            : journal && savedAt
            ? `🔒 나만 보는 기록 · ${savedAt.getMonth() + 1}/${savedAt.getDate()} 처음 저장`
            : "🔒 나만 보는 기록이에요"}
        </span>
        {journal &&
          (confirmDelete ? (
            <span className="flex items-center gap-1 -mr-1">
              <span className="text-[13px] text-gray-600 dark:text-gray-300 mr-0.5">삭제할까요?</span>
              <button
                onClick={handleDelete}
                disabled={busy}
                className="min-h-9 px-2.5 rounded-lg text-[13px] font-medium bg-[#B85C4A] text-white hover:bg-[#A04A38]"
              >
                삭제
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                className="min-h-9 px-2.5 rounded-lg text-[13px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10"
              >
                취소
              </button>
            </span>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              className="min-h-9 px-2.5 -mr-2.5 rounded-lg text-[13px] font-medium text-[#B85C4A]/80 dark:text-[#C97060]/80 hover:bg-[#B85C4A]/10"
            >
              삭제
            </button>
          ))}
      </div>
    </section>
  );
}
