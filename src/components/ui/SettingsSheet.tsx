// 이 파일이 하는 일: 설정 창 — 화면 밝기, 일기를 AI에 보낼지, 기록 관리(파일로 백업·휴지통), Claude 연결, Android 위젯, 크레딧
"use client";

import { useEffect, useState } from "react";
import { ClaudeConnectModal } from "@/components/notes/ClaudeConnectModal";
import { TrashSheet } from "@/components/notes/TrashSheet";
import { BackupSheet } from "@/components/ui/BackupSheet";
import { CreditsModal } from "@/components/ui/CreditsModal";
import { RowButton, Segment, Sheet } from "@/components/ui/kit";
import { WidgetConnectModal } from "@/components/WidgetConnectModal";
import { readJournalAi, saveJournalAi } from "@/lib/journal-settings";
import { useMemoTools } from "@/lib/memo-tools";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { applyTheme } from "@/lib/theme";
import type { Book } from "@/types/database";

type Panel = "claude" | "widget" | "credits" | "backup" | "trash";

export function SettingsSheet({ userId, books, onRestored, onClose }: { userId: string; books: Book[]; onRestored?: () => void; onClose: () => void }) {
  const hasTrash = useMemoTools() === true;
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [panel, setPanel] = useState<Panel | null>(null);
  const [journalAi, setJournalAi] = useState<boolean | null>(null); // null = 불러오는 중
  const [saving, setSaving] = useState(false);
  const [aiError, setAiError] = useState<"load" | "save" | null>(null);
  const [loadTry, setLoadTry] = useState(0);
  // 위젯은 안드로이드에서만 연결할 수 있다
  const [isAndroid] = useState(() => /android/i.test(navigator.userAgent));

  useEffect(() => {
    let alive = true;
    readJournalAi(getSupabaseBrowserClient(), userId).then((on) => {
      if (!alive) return;
      setJournalAi(on);
      setAiError(on === null ? "load" : null); // 읽지 못한 것을 "꺼짐"으로 보여 주지 않는다
    });
    return () => {
      alive = false;
    };
  }, [userId, loadTry]);

  async function toggleJournalAi() {
    if (journalAi === null || saving) return;
    const next = !journalAi;
    setSaving(true);
    setAiError(null);
    if (await saveJournalAi(getSupabaseBrowserClient(), userId, next)) setJournalAi(next);
    else setAiError("save");
    setSaving(false);
  }

  return (
    <>
      <Sheet title="설정" onClose={onClose}>
        <div className="flex min-h-[72px] items-center justify-between gap-3 border-b border-hair">
          <span className="font-semibold">화면</span>
          <Segment
            label="화면 밝기"
            value={dark ? "dark" : "light"}
            onChange={(mode) => {
              applyTheme(mode === "dark");
              setDark(mode === "dark");
            }}
            options={[
              { id: "light", label: "밝게" },
              { id: "dark", label: "어둡게" },
            ]}
          />
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={journalAi === true}
          aria-describedby="journal-ai-hint"
          disabled={journalAi === null || saving}
          onClick={toggleJournalAi}
          className="bq-item"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">일기 본문도 AI에 보내기</span>
            <span id="journal-ai-hint" className="mt-0.5 block text-[13px] text-muted">
              자동 태그와 주간 회고에 써요. 끄면 일기에서는 기분만 보내요.
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`flex h-7 w-12 flex-none items-center rounded-full p-1 ${journalAi ? "justify-end bg-accent" : "bg-line"} ${journalAi === null || saving ? "opacity-50" : ""}`}
          >
            <i className="block h-5 w-5 rounded-full bg-paper" />
          </span>
        </button>
        {aiError === "save" && <p role="alert" className="py-2 text-danger">바꾸지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.</p>}
        {aiError === "load" && (
          <div role="alert" className="flex items-center justify-between gap-3 py-1 text-danger">
            <span>지금 설정을 확인하지 못했어요.</span>
            <button type="button" onClick={() => setLoadTry((n) => n + 1)} className="min-h-11 flex-none px-2 font-semibold underline underline-offset-4">
              다시 확인
            </button>
          </div>
        )}

        <RowButton title="파일로 백업" sub="메모·일기·독서 기록을 이 기기에 내려받기" onClick={() => setPanel("backup")} />
        {hasTrash && <RowButton title="휴지통" sub="삭제한 기록은 30일 동안 복원할 수 있어요" onClick={() => setPanel("trash")} />}
        <RowButton title="Claude 연결" sub="연결 만들기 · 주소 복사 · 끊기" onClick={() => setPanel("claude")} />
        {isAndroid && <RowButton title="Android 위젯" sub="홈 화면 위젯에 읽는 중인 책 보이기" onClick={() => setPanel("widget")} />}
        <RowButton title="크레딧과 도서 정보 출처" onClick={() => setPanel("credits")} />
      </Sheet>

      {panel === "backup" && <BackupSheet userId={userId} onClose={() => setPanel(null)} />}
      {panel === "trash" && <TrashSheet userId={userId} books={books} onRestored={onRestored} onClose={() => setPanel(null)} />}
      {panel === "claude" && <ClaudeConnectModal userId={userId} onClose={() => setPanel(null)} />}
      {panel === "widget" && <WidgetConnectModal userId={userId} onClose={() => setPanel(null)} />}
      {panel === "credits" && <CreditsModal onClose={() => setPanel(null)} />}
    </>
  );
}
