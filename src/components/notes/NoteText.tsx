// 이 파일이 하는 일: 메모 본문을 보여주면서 [[링크]]·웹 주소를 누를 수 있는 글자로, 체크 줄을 체크 칸으로 바꿔 그린다
// - 대상 메모가 지워졌으면 흐린 취소선으로 표시한다
// - 웹 주소는 새 창으로 연다. 미리보기는 만들지 않는다 (주소를 밖으로 보내지 않게)
// - lines를 주면 체크 줄을 한 줄씩 칸으로 그린다(상세·일기·이어 읽기). onCheck까지 주면 눌러서 켜고 끌 수 있다
//   안 주면 목록 미리보기라서 줄 수 자르기(line-clamp)가 되도록 글자 사이에 작은 칸만 끼워 넣는다
"use client";

import { Fragment, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { splitChecklist, splitLinks } from "@/lib/rich-text";
import { parseWikiSegments } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

interface InlineProps {
  content: string;
  refIndex: Map<string, ReadingNote>;
  onOpen?: (noteId: string) => void;
}

interface Props extends InlineProps {
  lines?: boolean;
  onCheck?: OnCheck;
}
/** line = 본문의 몇째 줄 (0부터), text = 그 줄의 할 일. 저장이 끝나면 끝나는 약속을 돌려준다 */
export type OnCheck = (line: number, text: string, done: boolean) => Promise<void>;

export function NoteText({ content, refIndex, onOpen, lines = false, onCheck }: Props) {
  const blocks = splitChecklist(content);
  if (blocks.every((b) => b.type === "text")) return <Inline content={content} refIndex={refIndex} onOpen={onOpen} />;
  if (!lines) {
    return blocks.map((b, i) => (
      <Fragment key={i}>
        {i > 0 && "\n"}
        {b.type === "check" && <Box done={b.done} small />}
        <Inline content={b.text} refIndex={refIndex} onOpen={onOpen} />
      </Fragment>
    ));
  }
  return (
    <>
      {blocks.map((b, i) =>
        b.type === "text" ? (
          <span key={i} className="block whitespace-pre-wrap">
            {/* 마지막 빈 줄은 줄바꿈을 하나 더 넣어야 보인다 */}
            <Inline content={/(^|\n)$/.test(b.text) ? `${b.text}\n` : b.text} refIndex={refIndex} onOpen={onOpen} />
          </span>
        ) : (
          <span key={i} className="flex min-h-11 items-start">
            <CheckBox done={b.done} label={b.text} onChange={onCheck && ((done) => onCheck(b.line, b.text, done))} />
            <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words py-[7px] ${b.done ? "text-muted line-through" : ""}`}>
              <Inline content={b.text} refIndex={refIndex} onOpen={onOpen} />
            </span>
          </span>
        )
      )}
    </>
  );
}

function Box({ done, small }: { done: boolean; small?: boolean }) {
  return (
    <span
      role={small ? "img" : undefined}
      aria-label={small ? (done ? "한 일" : "할 일") : undefined}
      className={`${small ? "mr-1.5 inline-grid size-[14px] align-[-2px]" : "grid size-[19px]"} place-items-center rounded-[3px] border-[1.5px] ${done ? "border-accent text-accent" : "border-ink"}`}
    >
      {done && <Icon name="check" size={small ? 11 : 15} />}
    </span>
  );
}

function CheckBox({ done, label, onChange }: { done: boolean; label: string; onChange?: (done: boolean) => Promise<void> }) {
  // 누르면 저장을 기다리지 않고 바로 바뀌어 보이고, 저장하는 사이 또 누르면 마지막으로 누른 값까지 저장한다
  const [picked, setPicked] = useState<boolean | null>(null);
  const want = useRef<boolean | null>(null);
  async function tap() {
    const saving = want.current !== null;
    want.current = !(want.current ?? done);
    setPicked(want.current);
    if (saving) return;
    let sent: boolean;
    do {
      sent = want.current;
      await onChange!(sent);
    } while (want.current !== sent);
    want.current = null;
    setPicked(null); // 저장된 값으로 (저장하지 못했으면 원래대로 돌아간다)
  }

  const shown = picked ?? done;
  const box = <Box done={shown} />;
  if (!onChange) return <span className="grid h-11 w-[29px] flex-none items-center">{box}</span>;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={shown}
      aria-label={label || "할 일"}
      onClick={() => void tap()}
      className="-ml-[12px] -mr-[3px] grid size-11 flex-none place-items-center"
    >
      {box}
    </button>
  );
}

function Inline({ content, refIndex, onOpen }: InlineProps) {
  return (
    <>
      {parseWikiSegments(content).map((seg, i) => {
        if (seg.type === "text") {
          return splitLinks(seg.text).map((part, j) =>
            part.type === "text" ? (
              <Fragment key={`${i}-${j}`}>{part.text}</Fragment>
            ) : (
              <a
                key={`${i}-${j}`}
                href={part.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="relative break-all py-2 text-accent underline underline-offset-4" // 위아래 여백은 줄 간격을 바꾸지 않고 누르는 자리만 넓힌다
              >
                {part.text}
              </a>
            )
          );
        }
        const target = refIndex.get(seg.ref);
        if (!target) {
          return (
            <span key={i} title="지워진 메모" className="text-muted line-through">
              {seg.label}
            </span>
          );
        }
        if (!onOpen) {
          return (
            <span key={i} className="font-semibold text-accent">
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
            className="relative inline text-left font-semibold text-accent underline decoration-dotted underline-offset-4 before:absolute before:inset-x-0 before:-inset-y-2"
          >
            {seg.label}
          </button>
        );
      })}
    </>
  );
}
