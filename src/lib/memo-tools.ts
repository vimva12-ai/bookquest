// 이 파일이 하는 일: 고정·사진·휴지통을 쓸 수 있는 DB인지(supabase-migration-memo-tools.sql을 실행했는지) 확인하기
// 메모가 하나라도 있으면 note.rev로 알 수 있지만, 메모가 없는 사용자·빈 책·설정 화면에서도 알아야 해서 한 번 물어본다
// 답은 새로고침 전까지 기억한다. 인터넷 문제로 못 물어봤으면(null) 다음에 다시 묻는다
"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

let answer: boolean | null = null;
let asking: Promise<boolean | null> | null = null;

function ask(): Promise<boolean | null> {
  asking ??= (async () => {
    const { error } = await getSupabaseBrowserClient().from("reading_notes").select("rev").limit(1);
    if (!error) answer = true;
    else if (error.code === "42703") answer = false; // 그런 칸이 없다 = 아직 실행하지 않았다
    asking = null;
    return answer;
  })();
  return asking;
}

/** true = 쓸 수 있다, false = 아직 없다, null = 아직 모른다 (그동안은 숨겨 둔다) */
export function useMemoTools(): boolean | null {
  const [state, setState] = useState(answer);
  useEffect(() => {
    if (state !== null) return;
    let cancelled = false;
    void ask().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [state]);
  return state;
}
