// 이 파일이 하는 일: 사용자 메모 전체 + 링크를 불러오고, 링크 추가/해제와 자동 태그를 처리하는 훅
// NotesTab과 MemoModal이 함께 사용한다
// 자동 태그: 새 메모를 저장하면 autoTag([id]), 그리고 화면을 열 때 아직 태그가 없는(tags NULL) 메모를
// 최근 것부터 4개씩 /api/notes/tags로 채운다 (Claude·피클 커넥터로 들어온 메모도 여기서 태그가 생긴다)
// 한 페이지(새로고침 전)에서 채우기는 최대 BACKFILL_PER_PAGE개, 한 묶음이 하나도 못 채우면 거기서 멈춘다.
// 결과는 전체를 다시 불러오지 않고 해당 메모의 tags만 바꿔 넣는다.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { buildLinkMap, fetchNoteGraph, linkNotes, unlinkNotes, type NoteGraph } from "@/lib/notes";
import { buildRefIndex, plainNoteText } from "@/lib/wikilinks";
import { buildTagIndex } from "@/lib/tags";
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

export function useNoteGraph(userId: string) {
  const [graph, setGraph] = useState<NoteGraph>(EMPTY);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // 일기 본문을 AI에 보내도 되는지 (users.journal_ai — 계정 설정). 읽기 전·읽지 못하면 false = 보내지 않는다
  const [journalAi, setJournalAiState] = useState(false);

  // 마운트 시 1회 로드 (setState는 비동기 콜백 안에서만 → 언마운트 후 반영 방지)
  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabaseBrowserClient();
    Promise.all([fetchNoteGraph(supabase, userId), fetchJournalAi(supabase, userId)]).then(([g, ai]) => {
      if (cancelled) return;
      setGraph(g);
      setJournalAiState(ai);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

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

  const reload = useCallback(async () => {
    const g = await fetchNoteGraph(getSupabaseBrowserClient(), userId);
    setGraph(g);
    setLoading(false);
  }, [userId]);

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

  const linkMap = useMemo(() => buildLinkMap(graph.links), [graph.links]);
  const noteById = useMemo(
    () => new Map<string, ReadingNote>(graph.notes.map((n) => [n.id, n])),
    [graph.notes]
  );

  // [[링크]]의 id 앞 8자 → 메모
  const refIndex = useMemo(() => buildRefIndex(graph.notes), [graph.notes]);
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
      if (saved.size > 0 && mounted.current) {
        // 화면에서 아직 태그가 없는 메모에만 넣는다 (그사이 직접 고친 태그를 늦게 온 응답이 덮지 않게)
        setGraph((g) => ({
          ...g,
          notes: g.notes.map((n) => (saved.has(n.id) && n.tags === null ? { ...n, tags: saved.get(n.id)! } : n)),
        }));
      }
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
    if (loading || backfillStopped || taggingUnavailable || backfillLeft <= 0) return;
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
      backfillLeft -= pending.length;
      void autoTag(pending).then((filled) => {
        if (filled === 0) backfillStopped = true;
      });
    }, 300);
    return () => clearTimeout(t);
  }, [loading, graph.notes, autoTag, journalAi]);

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
    reload,
    toggleLink,
  };
}
