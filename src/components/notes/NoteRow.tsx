// 이 파일이 하는 일: 메모 목록의 한 줄 — (고정 표시) 제목·날짜 / 본문(사진이 있으면 오른쪽에 한 장) / #태그·위치. 본문을 누르면 메모 상세
// 노트 탭 목록·책 메모 창·연결 지도 아래 카드·메모 상세의 "연결된 생각"이 함께 쓴다
"use client";

import type { ReactNode } from "react";
import { PhotoThumb } from "@/components/notes/NotePhotos";
import { NoteText } from "@/components/notes/NoteText";
import { TagChips } from "@/components/notes/TagChips";
import { noteBookTag, noteTitle } from "@/components/notes/note-title";
import { Icon } from "@/components/ui/Icon";
import { emptyJournalText } from "@/lib/journal";
import { friendlyNoteDate } from "@/lib/notes";
import { positionLabel } from "@/lib/memo-position";
import { bodyOf } from "@/lib/rich-text";
import { noteTags } from "@/lib/tags";
import { plainNoteText } from "@/lib/wikilinks";
import type { ReadingNote } from "@/types/database";

interface Props {
  note: ReadingNote;
  bookTitleById: Map<string, string>;
  refIndex: Map<string, ReadingNote>;
  onOpen: (noteId: string) => void;
  inBook?: boolean; // 책 한 권의 메모 목록 — 책 제목 대신 위치를, 오른쪽 아래에 공개 여부를 보여 준다
  linkCount?: number; // 직접 이은 메모 수
  onTagClick?: (tag: string) => void;
  activeTag?: string;
  onBookTagClick?: () => void;
  bookTagActive?: boolean;
  noBookTag?: boolean; // 책 제목 태그를 그리지 않는다 (연결 지도 카드 — 태그가 별자리를 켜는 버튼이라 눌러도 되는 일이 없는 칩이 된다)
  pending?: boolean; // 자동 태그를 만드는 중
  hint?: ReactNode; // 태그 줄 대신 보여 줄 글 (메모 상세의 "언급함"·겹치는 태그)
}

export function NoteRow({
  note,
  bookTitleById,
  refIndex,
  onOpen,
  inBook = false,
  linkCount = 0,
  onTagClick,
  activeTag,
  onBookTagClick,
  bookTagActive,
  noBookTag,
  pending,
  hint,
}: Props) {
  const position = positionLabel(note);
  const heading = inBook ? (position ?? "메모") : noteTitle(note, bookTitleById);
  const tags = noteTags(note);
  const bookTag = noBookTag ? "" : noteBookTag(note, bookTitleById);
  const photoCount = note.photos?.length ?? 0;
  const meta = [
    photoCount > 0 && `사진 ${photoCount}`,
    linkCount > 0 && `연결 ${linkCount}`,
    inBook ? (note.is_public ? "공개" : "나만 보기") : note.is_public && "공개",
    !inBook && position,
  ]
    .filter(Boolean)
    .join(" · ");
  // 글 없이 사진만 있는 메모끼리도 가려들을 수 있게 날짜와 사진 수까지 읽어 준다
  const name = [heading, note.source !== "journal" && friendlyNoteDate(note.created_at), plainNoteText(bodyOf(note)).trim().slice(0, 60) || (photoCount > 0 && `사진 ${photoCount}장`)]
    .filter(Boolean)
    .join(" — ");
  const hasTags = hint !== undefined || tags.length > 0 || Boolean(bookTag) || Boolean(pending);

  return (
    <article className="border-b border-line last:border-b-0">
      {/* 카드 전체를 덮는 버튼 + 그 위의 [[링크]] 버튼 (버튼 안에 버튼을 넣을 수 없어서 겹쳐 놓는다) */}
      <div className="relative pt-[18px]">
        <button type="button" onClick={() => onOpen(note.id)} aria-label={name} className="absolute inset-0" />
        <span className="flex items-baseline justify-between gap-3">
          <strong className="flex min-w-0 items-center gap-1.5 text-[14px]">
            {note.pinned_at && (
              <>
                <Icon name="pin" size={15} className="flex-none text-accent" />
                <span className="sr-only">고정한 메모.</span>
              </>
            )}
            <span className="min-w-0 truncate">{heading}</span>
          </strong>
          {/* 일기는 제목에 그날 날짜가 있다 (쓴 시각과 다를 수 있어 함께 보이면 헷갈린다) */}
          {note.source !== "journal" && <span className="flex-none text-[13px] text-muted">{friendlyNoteDate(note.created_at)}</span>}
        </span>
        <span className="mt-2 flex items-start gap-3">
          <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words text-[16px] leading-[1.75] ${photoCount > 0 ? "line-clamp-3" : "line-clamp-6"}`}>
            {note.content.trim() ? (
              <NoteText content={note.content} refIndex={refIndex} onOpen={onOpen} />
            ) : (
              <span className="text-muted">{emptyJournalText(note)}</span>
            )}
          </span>
          <PhotoThumb photos={note.photos} />
        </span>
      </div>
      {hasTags || meta ? (
        <div className="flex min-h-11 items-center justify-between gap-3 pt-0.5 pb-2">
          {hint !== undefined ? (
            <span className="min-w-0 text-[13px] text-muted">{hint}</span>
          ) : (
            <TagChips
              bookTag={bookTag || undefined}
              onBookTagClick={onBookTagClick}
              bookTagActive={bookTagActive}
              tags={tags}
              onTagClick={onTagClick}
              activeTag={activeTag}
              pending={pending}
            />
          )}
          {meta && <span className="ml-auto flex-none text-[13px] text-muted">{meta}</span>}
        </div>
      ) : (
        <div className="h-[18px]" />
      )}
    </article>
  );
}
