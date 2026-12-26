// 이 파일이 하는 일: 저장하려는 메모·일기를 다른 기기에서 먼저 고쳤을 때 두 글을 나란히 보여 주고 어떻게 할지 고르는 창
// - 합쳐서 편집: 두 글을 이어 쓰는 화면에 넣는다 (저장은 직접 누른다)
// - 먼저 저장된 글 덮어쓰기: 이 기기에서 쓴 글만 남긴다 (한 번 더 물어본다)
// - 편집 화면으로 돌아가기: 아무것도 바꾸지 않는다
"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { PhotoStrip } from "@/components/notes/NotePhotos";
import { Sheet } from "@/components/ui/kit";
import { moodInfo } from "@/lib/journal";
import { bodyOf } from "@/lib/rich-text";
import { plainNoteText } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

interface Version {
  content: string;
  photos?: string[];
  mood?: number | null;
}

interface Props {
  mine: Version;
  theirs: ReadingNote;
  busy: boolean;
  onMerge: () => void;
  onOverwrite: () => void;
  onClose: () => void;
  z?: number;
}

export function ConflictSheet({ mine, theirs, busy, onMerge, onOverwrite, onClose, z = 70 }: Props) {
  const [sure, setSure] = useState(false);
  return (
    <Sheet title="같은 글을 다른 기기에서도 고쳤어요" variant="full" z={z} busy={busy} closeOnOutside={false} onClose={onClose}>
      <p className="leading-[1.75] text-muted">어느 글도 아직 바꾸지 않았어요. 두 글을 보고 골라 주세요.</p>
      <TextOf title="먼저 저장된 글" version={{ ...theirs, content: bodyOf(theirs) }} z={z} />
      <TextOf title="이 기기에서 쓴 글" version={mine} z={z} />
      <button type="button" onClick={onMerge} disabled={busy} className="bq-btn mt-6 w-full">
        두 글을 합쳐서 편집
      </button>
      {sure ? (
        <div className="mt-2.5 border-l-2 border-danger pl-3">
          <p className="leading-[1.75]">먼저 저장된 글이 사라지고, 되돌릴 수 없어요.</p>
          <button type="button" onClick={onOverwrite} disabled={busy} className="bq-btn-danger mt-2.5 w-full">
            {busy ? "저장하는 중…" : "덮어쓰기"}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setSure(true)} disabled={busy} className="bq-outline mt-2.5 w-full">
          먼저 저장된 글 덮어쓰기
        </button>
      )}
      <button type="button" onClick={onClose} disabled={busy} className="bq-link mt-1 w-full justify-center">
        편집 화면으로 돌아가기
      </button>
    </Sheet>
  );
}

function TextOf({ title, version, z }: { title: string; version: Version; z: number }) {
  const [all, setAll] = useState(false);
  const [cut, setCut] = useState(false); // 여섯 줄에서 실제로 잘렸는지 — 화면 폭마다 달라서 그린 뒤에 잰다
  const textRef = useRef<HTMLParagraphElement>(null);
  const text = plainNoteText(version.content).trim();
  const mood = moodInfo(version.mood ?? null);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || all) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text, all]);
  return (
    <section className="mt-5 border-t border-line pt-3">
      <h3 className="flex items-baseline justify-between gap-3 text-[14px] text-accent">
        {title}
        {mood && <span className="flex-none text-[13px] font-normal text-muted">기분 {mood.label}</span>}
      </h3>
      <p ref={textRef} className={`mt-1.5 whitespace-pre-wrap break-words text-[16px] leading-[1.75] ${all ? "" : "line-clamp-6"} ${text ? "" : "text-muted"}`}>
        {text || "글 없음"}
      </p>
      <PhotoStrip photos={version.photos} z={z + 5} className="mt-2" />
      {(cut || all) && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="bq-link">
          {all ? "접기" : "전체 보기"}
        </button>
      )}
    </section>
  );
}
