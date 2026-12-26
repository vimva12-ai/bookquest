// 이 파일이 하는 일: 파일로 백업 — 메모·일기·책·독서 기록(원하면 사진까지)을 zip 하나로 만들어 이 기기에 내려받는다
// - 안에는 사람이 읽는 메모.md·일기.md와 전체 자료 backup.json이 들어간다 (내용 만들기는 src/lib/backup.ts, 묶기는 src/lib/zip.ts)
// - 하나라도 끝까지 받지 못하면 파일을 만들지 않는다 (빠진 것이 있는 백업을 다 받은 줄 알지 않게)
// - 밖으로 보내는 곳은 없다. 브라우저 안에서 만들어 바로 내려받는다
"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/ui/kit";
import { Icon } from "@/components/ui/Icon";
import { backupJson, journalsMarkdown, memosMarkdown, photoName, withoutJournals, type BackupData } from "@/lib/backup";
import { toLocalDateStr } from "@/lib/date";
import { downloadPhoto } from "@/lib/note-photos";
import { fetchNoteGraph } from "@/lib/notes";
import { loadAllLogs } from "@/lib/reading/load-logs";
import { useSingleRun } from "@/lib/single-run";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { fetchAllById } from "@/lib/supabase/fetch-all";
import { makeZip, type ZipEntry } from "@/lib/zip";
import type { Book } from "@/types/database";

async function loadEverything(userId: string): Promise<BackupData | null> {
  const supabase = getSupabaseBrowserClient();
  const [graph, books, logs] = await Promise.all([
    fetchNoteGraph(supabase, userId),
    fetchAllById<Book>((afterId, signal) => {
      const q = supabase.from("books").select("*", { count: "exact" }).eq("user_id", userId).order("id").abortSignal(signal);
      return afterId ? q.gt("id", afterId) : q;
    }),
    loadAllLogs(supabase, userId),
  ]);
  return graph && books.complete && logs ? { ...graph, books: books.rows, logs } : null;
}

/** 받는 사이 다른 기기에서 책이나 메모를 지워 서로 맞지 않게 된 것이 없는지 (메모의 책, 연결의 두 메모) */
function matched({ notes, links, books }: BackupData): boolean {
  const noteIds = new Set(notes.map((n) => n.id));
  const bookIds = new Set(books.map((b) => b.id));
  return notes.every((n) => !n.book_id || bookIds.has(n.book_id)) && links.every((l) => noteIds.has(l.note_a) && noteIds.has(l.note_b));
}

const photosOf = (data: BackupData) => [...new Set(data.notes.flatMap((n) => n.photos ?? []))];

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // 바로 지우면 내려받기가 끊기는 브라우저가 있다
}

export function BackupSheet({ userId, onClose, z = 60 }: { userId: string; onClose: () => void; z?: number }) {
  const [data, setData] = useState<BackupData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [journals, setJournals] = useState(true);
  const [photos, setPhotos] = useState(false);
  const [progress, setProgress] = useState<string | null>(null); // 만드는 중에 보여 줄 말
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const once = useSingleRun();
  const closed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    closed.current = false;
    void loadEverything(userId).then((next) => {
      if (cancelled) return;
      setData(next);
      setFailed(next === null);
    });
    return () => {
      cancelled = true;
      closed.current = true;
    };
  }, [userId, tries]);

  const picked = data && (journals ? data : withoutJournals(data));
  const photoCount = picked ? photosOf(picked).length : 0;
  const memoCount = data?.notes.filter((n) => n.source !== "journal").length ?? 0;
  const journalCount = (data?.notes.length ?? 0) - memoCount;

  async function make() {
    setResult(null);
    setProgress("기록을 모으고 있어요…");
    const made = await build().catch(() => ({ ok: false, text: "백업 파일을 만들지 못했어요. 다시 눌러 주세요" }));
    if (closed.current) return;
    setProgress(null);
    setResult(made);
  }

  /** 만들었는지와 보여 줄 말 (창을 닫아 그만뒀으면 null) */
  async function build(): Promise<{ ok: boolean; text: string } | null> {
    // 창을 열어 둔 사이 바뀐 것까지 넣으려고 만들 때 다시 받는다
    let latest = await loadEverything(userId);
    if (latest && !matched(latest)) latest = await loadEverything(userId);
    if (!latest) return { ok: false, text: "기록을 끝까지 받지 못해서 파일을 만들지 않았어요. 인터넷 연결을 확인하고 다시 눌러 주세요" };
    if (!matched(latest)) return { ok: false, text: "받는 사이 기록이 바뀌어서 파일을 만들지 않았어요. 다시 눌러 주세요" };
    const source = journals ? latest : withoutJournals(latest);
    const files: ZipEntry[] = [];
    const paths = photos ? photosOf(source) : [];
    const included = new Set<string>(); // zip에 실제로 들어간 사진
    for (const [i, path] of paths.entries()) {
      if (closed.current) return null;
      setProgress(`사진을 받고 있어요 ${i + 1}/${paths.length}`);
      const blob = await downloadPhoto(path);
      if (!blob) return { ok: false, text: "사진을 끝까지 받지 못해서 파일을 만들지 않았어요. 인터넷 연결을 확인하고 다시 눌러 주세요" };
      if (blob === "missing") continue; // 보관함에 없는 파일 하나 때문에 백업을 영영 못 받지는 않게 하고, 몇 장이 빠졌는지 알린다
      included.add(path);
      files.push({ name: photoName(path), data: new Uint8Array(await blob.arrayBuffer()) });
    }
    const now = new Date();
    const today = toLocalDateStr(now);
    const texts: [string, string][] = [
      ["메모.md", memosMarkdown(source, today, included)],
      ...(journals ? ([["일기.md", journalsMarkdown(source, today, included)]] as [string, string][]) : []),
      ["backup.json", backupJson(source, now, { journals, photos })],
    ];
    if (closed.current) return null;
    const encoder = new TextEncoder();
    save(makeZip([...texts.map(([name, text]) => ({ name, data: encoder.encode(text) })), ...files], now), `book-quest-${today}.zip`);
    const missing = paths.length - included.size;
    return {
      ok: true,
      text: `백업 파일을 만들었어요. 이 기기의 다운로드 폴더에서 볼 수 있어요.${missing > 0 ? ` 사진 ${missing}장은 파일이 없어져서 넣지 못했어요.` : ""}`,
    };
  }

  return (
    <Sheet title="파일로 백업" z={z} onClose={onClose}>
      <p className="leading-[1.75] text-muted">
        메모·일기·책·독서 기록을 ZIP 파일로 내려받아요. 글은 문서로 열어 읽을 수 있어요. 파일을 앱으로 다시 불러오는 기능은 아직 없어요.
      </p>
      {failed ? (
        <div role="alert" className="mt-4 flex items-center justify-between gap-3 text-danger">
          <span>기록을 불러오지 못했어요.</span>
          <button type="button" onClick={() => setTries((n) => n + 1)} className="min-h-11 flex-none px-2 font-semibold underline underline-offset-4">
            다시 불러오기
          </button>
        </div>
      ) : (
        <div className="mt-3 border-t border-line">
          <div className="flex min-h-[54px] items-center justify-between gap-3 border-b border-hair">
            <span className="font-semibold">메모 · 책 · 독서 기록</span>
            <span className="text-[13px] text-muted">{data ? `메모 ${memoCount}개 · 책 ${data.books.length}권` : "세는 중…"}</span>
          </div>
          <Check on={journals} onChange={(on) => { setJournals(on); setResult(null); }} disabled={progress !== null} title="일기 포함" sub={data ? `${journalCount}개` : ""} />
          <Check on={photos} onChange={(on) => { setPhotos(on); setResult(null); }} disabled={progress !== null || photoCount === 0} title="사진 포함" sub={data ? (photoCount > 0 ? `${photoCount}장 · 파일이 커지고 오래 걸려요` : "붙인 사진이 없어요") : ""} />
        </div>
      )}
      <p className="mt-3 text-[13px] leading-[1.7] text-muted">
        파일에는 비밀번호가 걸리지 않아서, 파일을 가진 사람은 {journals ? "일기까지 " : ""}읽을 수 있어요. 휴지통에 있는 기록은 들어가지 않아요.
      </p>
      {result && (
        <p role="status" className={`mt-3 leading-[1.7] ${result.ok ? "text-ink" : "text-danger"}`}>
          {result.text}
        </p>
      )}
      <button type="button" onClick={() => void once(make)} disabled={!data || progress !== null} className="bq-btn mt-4 w-full">
        {progress ?? (
          <>
            <Icon name="download" size={19} />
            백업 파일 받기
          </>
        )}
      </button>
    </Sheet>
  );
}

function Check({ on, onChange, title, sub, disabled }: { on: boolean; onChange: (on: boolean) => void; title: string; sub: string; disabled?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className="flex min-h-[54px] w-full items-center gap-3 border-b border-hair text-left disabled:opacity-60">
      <span className={`grid size-[19px] flex-none place-items-center rounded-[3px] border-[1.5px] ${on ? "border-accent text-accent" : "border-ink"}`}>
        {on && <Icon name="check" size={15} />}
      </span>
      <span className="font-semibold">{title}</span>
      <span className="ml-auto text-right text-[13px] text-muted">{sub}</span>
    </button>
  );
}
