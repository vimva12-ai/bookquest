// 이 파일이 하는 일: 메모 본문을 보여주면서 [[링크]]를 누를 수 있는 글자로 바꿔 그린다
// 대상 메모가 지워졌으면 흐린 취소선으로 표시한다
"use client";

import { Fragment } from "react";
import { parseWikiSegments } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

interface Props {
  content: string;
  refIndex: Map<string, ReadingNote>;
  onOpen?: (noteId: string) => void;
}

export function NoteText({ content, refIndex, onOpen }: Props) {
  return (
    <>
      {parseWikiSegments(content).map((seg, i) => {
        if (seg.type === "text") return <Fragment key={i}>{seg.text}</Fragment>;
        const target = refIndex.get(seg.ref);
        if (!target) {
          return (
            <span key={i} title="지워진 메모" className="text-gray-400 dark:text-gray-500 line-through">
              {seg.label}
            </span>
          );
        }
        if (!onOpen) {
          return (
            <span key={i} className="text-[#3D5A3E] dark:text-[#8FC48C] font-medium">
              {seg.label}
            </span>
          );
        }
        return (
          <button
            key={i}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(target.id);
            }}
            className="inline text-left text-[#3D5A3E] dark:text-[#8FC48C] font-medium underline decoration-dotted underline-offset-2 hover:decoration-solid"
          >
            {seg.label}
          </button>
        );
      })}
    </>
  );
}
