// 이 파일이 하는 일: 사용자 메모 전체 + 링크를 불러오고, 링크 추가/해제를 처리하는 훅
// NotesTab과 MemoModal이 함께 사용한다
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { buildLinkMap, fetchNoteGraph, linkNotes, unlinkNotes, type NoteGraph } from "@/lib/notes";
import { buildRefIndex } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

const EMPTY: NoteGraph = { notes: [], links: [] };

export function useNoteGraph(userId: string) {
  const [graph, setGraph] = useState<NoteGraph>(EMPTY);
  const [loading, setLoading] = useState(true);

  // 마운트 시 1회 로드 (setState는 비동기 콜백 안에서만 → 언마운트 후 반영 방지)
  useEffect(() => {
    let cancelled = false;
    fetchNoteGraph(getSupabaseBrowserClient(), userId).then((g) => {
      if (cancelled) return;
      setGraph(g);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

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

  return { notes: graph.notes, links: graph.links, linkMap, noteById, refIndex, loading, reload, toggleLink };
}
