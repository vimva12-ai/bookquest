// 이 파일이 하는 일: 사용자 메모 전체 + 링크를 불러오고, 링크 추가/해제와 자동 태그를 처리하는 훅
// NotesTab·MemoModal·NoteViewer·RecordTab이 함께 사용한다
// 자동 태그: 새 메모를 저장하면 autoTag([id]), 그리고 화면을 열 때 아직 태그가 없는(tags NULL) 메모를
// 최근 것부터 4개씩 /api/notes/tags로 채운다 (Claude·피클 커넥터로 들어온 메모도 여기서 태그가 생긴다)
// 한 페이지(새로고침 전)에서 채우기는 최대 BACKFILL_PER_PAGE개, 한 묶음이 하나도 못 채우면 거기서 멈춘다.
// 결과는 전체를 다시 불러오지 않고 해당 메모의 tags만 바꿔 넣는다.
// 여러 화면이 함께 떠 있을 수 있다(노트 목록은 책 상세·메모 창 뒤에 숨은 채 남아 있다) → 한 곳에서 reload하거나
// 태그를 받으면 떠 있는 다른 화면에도 알려서, 돌아왔을 때 방금 쓴 메모가 보이게 한다 (peers)
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { buildLinkMap, fetchNoteGraph, linkNotes, linkWikiTargets, unlinkNotes, type NoteGraph } from "@/lib/notes";
import { buildRefIndex, plainNoteText, wikiRefs } from "@/lib/wikilinks";
import { buildTagIndex } from "@/lib/tags";
import { baseOf, updateNote } from "@/lib/note-save";
import { setCheck, splitChecklist } from "@/lib/rich-text";
import { createSerialQueue } from "@/lib/serial-queue";
import { fetchJournalAi, saveJournalAi } from "@/lib/journal-settings";
import type { ReadingNote } from "@/types/database";

const EMPTY: NoteGraph = { notes: [], links: [] };
const BACKFILL_BATCH = 4; // 서버가 하나씩 처리하므로 한 요청이 너무 길어지지 않게
const BACKFILL_PER_PAGE = 36;

// 이 페이지에서 이미 태그를 요청한 메모 (화면을 여러 번 열어도 같은 메모를 반복 요청하지 않게)
const requestedTagIds = new Set<string>();
// AI를 쓸 수 없거나(로컬 개발·태그 칸 없음·무료 한도 소진) 채우기가 막히면 이 페이지에서는 더 요청하지 않는다
let taggingUnavailable = false;
let backfillLeft = BACKFILL_PER_PAGE;
let backfillStopped = false;

// 지금 떠 있는 useNoteGraph들
interface Peer {
  refetch: () => void;
  applyTags: (saved: Map<string, string[]>) => void;
  applyNote: (id: string, saved: Partial<ReadingNote>) => void;
}
const peers = new Set<Peer>();

/** 화면 밖에서 메모가 바뀌었을 때(휴지통에서 되돌리기 등) 떠 있는 화면 모두 다시 받게 한다 */
export const refetchNotes = () => peers.forEach((p) => p.refetch());

// 체크 칸 저장은 누른 순서대로 하나씩 — 겹치면 뒤의 것이 앞의 것을 모르고 저장하려다 "다른 기기가 고쳤다"가 된다
const checkQueue = createSerialQueue();

export function useNoteGraph(userId: string) {
  const [graph, setGraphState] = useState<NoteGraph>(EMPTY);
  const latest = useRef<NoteGraph>(EMPTY); // 화면이 다시 그려지기 전에도 최신 목록을 보려고 (체크를 연달아 누를 때)
  const setGraph = useCallback((next: NoteGraph | ((now: NoteGraph) => NoteGraph)) => {
    latest.current = typeof next === "function" ? next(latest.current) : next;
    setGraphState(latest.current);
  }, []);
  const [loaded, setLoaded] = useState(false); // 한 번이라도 끝까지 받았는지
  const [missed, setMissed] = useState(false); // 마지막 조회가 실패했는지
  const loading = !loaded && !missed;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // 먼저 시작한 조회가 늦게 끝나 새 목록(방금 저장한 메모)을 덮지 않게, 가장 나중에 시작한 조회만 반영한다
  const loadSeq = useRef(0);
  // 일기 본문을 AI에 보내도 되는지 (users.journal_ai — 계정 설정). 읽기 전·읽지 못하면 false = 보내지 않는다
  const [journalAi, setJournalAiState] = useState(false);

  // 받지 못했으면(null) 보이던 목록을 그대로 둔다 — 비우면 메모가 사라진 것처럼 보인다
  const show = useCallback((g: NoteGraph | null) => {
    setMissed(g === null);
    if (!g) return;
    setGraph(g);
    setLoaded(true);
  }, [setGraph]);

  // 마운트 시 1회 로드 (setState는 비동기 콜백 안에서만 → 언마운트 후 반영 방지)
  useEffect(() => {
    let cancelled = false;
    const seq = ++loadSeq.current;
    const supabase = getSupabaseBrowserClient();
    Promise.all([fetchNoteGraph(supabase, userId), fetchJournalAi(supabase, userId)]).then(([g, ai]) => {
      if (cancelled) return;
      setJournalAiState(ai);
      if (seq === loadSeq.current) show(g);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, show]);

  // 설정 바꾸기 — 화면에 먼저 반영하고, 저장에 실패하면 되돌린다. 성공 여부를 돌려준다
  const setJournalAi = useCallback(
    async (on: boolean): Promise<boolean> => {
      setJournalAiState(on);
      const ok = await saveJournalAi(getSupabaseBrowserClient(), userId, on);
      if (!ok && mounted.current) setJournalAiState(!on);
      return ok;
    },
    [userId]
  );

  const refetch = useCallback(async (): Promise<NoteGraph | null> => {
    const seq = ++loadSeq.current;
    const g = await fetchNoteGraph(getSupabaseBrowserClient(), userId);
    if (seq === loadSeq.current && mounted.current) show(g);
    return g;
  }, [userId, show]);

  // 받지 못했으면 인터넷이 다시 연결되거나 앱으로 돌아왔을 때 다시 받는다
  useEffect(() => {
    if (!missed) return;
    const again = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [missed, refetch]);

  // 화면에서 아직 태그가 없는 메모에만 넣는다 (그사이 직접 고친 태그를 늦게 온 응답이 덮지 않게)
  const applyTags = useCallback((saved: Map<string, string[]>) => {
    setGraph((g) => ({
      ...g,
      notes: g.notes.map((n) => (saved.has(n.id) && n.tags === null ? { ...n, tags: saved.get(n.id)! } : n)),
    }));
  }, [setGraph]);
  // 저장한 칸만 바꿔 넣는다. 화면에 더 새로운 글(rev)이 있으면 글은 그대로 둔다
  const applyNote = useCallback((id: string, saved: Partial<ReadingNote>) => {
    setGraph((g) => ({
      ...g,
      notes: g.notes.map((n) => (n.id === id && (saved.rev === undefined || saved.rev >= (n.rev ?? 0)) ? { ...n, ...saved } : n)),
    }));
  }, [setGraph]);

  const me = useRef<Peer | null>(null);
  useEffect(() => {
    const peer: Peer = { refetch: () => void refetch(), applyTags, applyNote };
    me.current = peer;
    peers.add(peer);
    return () => {
      peers.delete(peer);
    };
  }, [refetch, applyTags, applyNote]);

  const reload = useCallback(async () => {
    peers.forEach((p) => p !== me.current && p.refetch());
    return refetch();
  }, [refetch]);

  // 연결/해제 후 다시 조회. 실패 시 사용자에게 보여줄 메시지를 반환
  const toggleLink = useCallback(
    async (x: string, y: string, currentlyLinked: boolean): Promise<string | null> => {
      const supabase = getSupabaseBrowserClient();
      const { error } = currentlyLinked
        ? await unlinkNotes(supabase, x, y)
        : await linkNotes(supabase, userId, x, y);
      await reload();
      if (error) return currentlyLinked ? "연결을 해제하지 못했어요" : "연결하지 못했어요";
      return null;
    },
    [userId, reload]
  );

  // 본문 속 체크 칸 하나 켜고 끄기. 저장하지 못했으면 보여 줄 말을 돌려준다.
  // 누른 사이 다른 기기에서 줄이 밀리거나 바뀌었으면 엉뚱한 줄을 켜지 않게 그 줄의 글까지 같을 때만 저장한다
  const toggleCheck = useCallback(
    (noteId: string, line: number, text: string, done: boolean): Promise<string | null> =>
      checkQueue(async () => {
        const supabase = getSupabaseBrowserClient();
        const show = ({ content, mood, photos, rev }: ReadingNote) => {
          const saved = { content, mood, photos, rev };
          applyNote(noteId, saved); // 저장하는 사이 이 창을 닫았어도, 이어서 저장할 체크가 최신 글을 보게
          peers.forEach((p) => p !== me.current && p.applyNote(noteId, saved));
        };
        let note = latest.current.notes.find((n) => n.id === noteId);
        for (let i = 0; note && i < 2; i++) {
          const item = splitChecklist(note.content).find((b) => b.type === "check" && b.line === line);
          if (item?.type !== "check" || item.text !== text) return "다른 곳에서 글이 바뀌었어요. 다시 확인해 주세요";
          if (item.done === done) return null;
          const result = await updateNote(supabase, baseOf(note), { content: setCheck(note.content, line, done)! });
          if (result.state === "saved") {
            show(result.note);
            return null;
          }
          if (result.state !== "conflict") break;
          show(result.theirs);
          note = result.theirs; // 최신 글로 한 번 더
        }
        return "체크를 저장하지 못했어요";
      }),
    [applyNote]
  );

  /** 맨 위에 고정하거나 푼다. 저장하지 못했으면 false */
  const setPinned = useCallback(
    (note: ReadingNote, on: boolean): Promise<boolean> =>
      checkQueue(async () => {
        const result = await updateNote(getSupabaseBrowserClient(), baseOf(note), { pinned_at: on ? new Date().toISOString() : null });
        if (result.state === "saved") peers.forEach((p) => p.applyNote(note.id, { pinned_at: result.note.pinned_at }));
        return result.state === "saved";
      }),
    []
  );

  const linkMap = useMemo(() => buildLinkMap(graph.links), [graph.links]);
  const noteById = useMemo(
    () => new Map<string, ReadingNote>(graph.notes.map((n) => [n.id, n])),
    [graph.notes]
  );

  // [[링크]]의 id 앞 8자 → 메모
  const refIndex = useMemo(() => buildRefIndex(graph.notes), [graph.notes]);
  // 저장한 메모 본문의 [[링크]]가 가리키는 메모와 잇는다. 잇지 못한 개수를 돌려준다
  const linkRefs = useCallback(
    async (noteId: string, content: string): Promise<number> => {
      const refs = [...wikiRefs(content)];
      if (refs.length === 0) return 0;
      const supabase = getSupabaseBrowserClient();
      if (refs.every((ref) => refIndex.has(ref))) return linkWikiTargets(supabase, userId, noteId, content, refIndex, linkMap);
      // 화면의 목록에 없는 대상이 있다(목록이 아직 안 왔거나 다른 곳에서 방금 쓴 메모) → 지금 받아서 찾는다.
      // 그래도 없으면 지워진 메모라 이을 것이 없다
      const g = await fetchNoteGraph(supabase, userId);
      return g ? linkWikiTargets(supabase, userId, noteId, content, buildRefIndex(g.notes), buildLinkMap(g.links)) : refs.length;
    },
    [userId, refIndex, linkMap]
  );
  // 태그 → 메모 id들 (같은 태그 메모 찾기용)
  const tagIndex = useMemo(() => buildTagIndex(graph.notes), [graph.notes]);

  // ─── 자동 태그 ───
  const [taggingIds, setTaggingIds] = useState<Set<string>>(() => new Set());
  // 태그를 몇 개 채웠는지 돌려준다. retry면 이 페이지에서 이미 요청했던 메모도 다시 요청한다(태그를 비운 뒤 다시 만들 때)
  const autoTag = useCallback(async (ids: string[], retry = false): Promise<number> => {
    if (retry) ids.forEach((id) => requestedTagIds.delete(id));
    const todo = ids.filter((id) => !requestedTagIds.has(id));
    if (todo.length === 0 || taggingUnavailable) return 0;
    todo.forEach((id) => requestedTagIds.add(id));
    setTaggingIds((prev) => new Set([...prev, ...todo]));
    try {
      const res = await fetch("/api/notes/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: todo }),
      });
      if (res.status === 503) taggingUnavailable = true;
      const body = (await res.json().catch(() => null)) as { results?: { id: string; tags: string[] | null }[] } | null;
      const saved = new Map<string, string[]>();
      for (const r of body?.results ?? []) if (Array.isArray(r.tags)) saved.set(r.id, r.tags);
      if (saved.size > 0) peers.forEach((p) => p.applyTags(saved)); // 요청한 창이 닫혔어도 떠 있는 화면에는 넣는다
      return saved.size;
    } catch {
      return 0; // 네트워크 오류 — 태그 없이 그대로 둔다
    } finally {
      if (mounted.current) {
        setTaggingIds((prev) => {
          const next = new Set(prev);
          todo.forEach((id) => next.delete(id));
          return next;
        });
      }
    }
  }, []);

  // 아직 태그가 없는 메모 채우기 (tags 칸이 없는 DB — 마이그레이션 전 — 에서는 n.tags가 undefined라 건너뛴다)
  // 한 묶음이 끝나 tags가 바뀌면 graph.notes가 바뀌어 다음 묶음으로 이어진다 (페이지당 BACKFILL_PER_PAGE개까지)
  useEffect(() => {
    if (!loaded || backfillStopped || taggingUnavailable || backfillLeft <= 0) return;
    // journalAi가 꺼져 있으면 일기는 태그 채우기에서 뺀다 (서버도 같은 설정을 확인해 일기를 건너뛴다)
    const pending = graph.notes
      .filter(
        (n) =>
          n.tags === null &&
          !requestedTagIds.has(n.id) &&
          (journalAi || n.source !== "journal") &&
          plainNoteText(n.content).trim().length > 0
      )
      .slice(0, Math.min(BACKFILL_BATCH, backfillLeft))
      .map((n) => n.id);
    if (pending.length === 0) return;
    // 화면을 먼저 그린 뒤 뒤에서 요청 (효과 안에서 바로 setState하지 않게)
    const t = setTimeout(() => {
      // 함께 떠 있는 다른 화면이 먼저 요청했으면 넘어간다 — 태그가 오면 여기 목록도 바뀌어 다음 묶음으로 이어진다
      const mine = pending.filter((id) => !requestedTagIds.has(id));
      if (mine.length === 0) return;
      backfillLeft -= mine.length;
      void autoTag(mine).then((filled) => {
        if (filled === 0) backfillStopped = true;
      });
    }, 300);
    return () => clearTimeout(t);
  }, [loaded, graph.notes, autoTag, journalAi]);

  return {
    notes: graph.notes,
    links: graph.links,
    linkMap,
    noteById,
    refIndex,
    tagIndex,
    taggingIds,
    autoTag,
    journalAi,
    setJournalAi,
    loading,
    loaded,
    failed: missed && !loaded, // 아직 하나도 보여 주지 못했다
    reload,
    linkRefs,
    toggleLink,
    toggleCheck,
    setPinned,
  };
}

export type NoteGraphState = ReturnType<typeof useNoteGraph>;
