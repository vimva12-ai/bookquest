// 이 파일이 하는 일: 글 쓰는 창의 사진 도구 — "사진 첨부"와 "글자 추출"(책 사진에서 고른 부분을 글로) 버튼, 붙인 사진 줄, 숨은 파일 고르기
// 새 메모(책·책 없이)·메모 고치기·일기가 함께 쓴다. 버튼은 WikiTextarea의 tools로, photoRow는 입력창 아래에, windows는 창 맨 끝에 그린다
"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { PhotoDraft, usePhotoPicker } from "@/components/notes/NotePhotos";
import { PhotoTextModal } from "@/components/notes/PhotoTextModal";
import type { WritingTool } from "@/components/notes/WikiTextarea";
import { MAX_PHOTOS } from "@/lib/note-photos";

interface Options {
  userId: string;
  photos: string[];
  canAttach: boolean; // 사진을 붙일 수 있는 DB인지 (useMemoTools)
  onAddPhoto: (path: string) => void;
  onRemovePhoto: (path: string) => void;
  onReadText?: (text: string) => void; // 사진에서 읽은 글을 넣는다. 없으면 "글자 추출"을 그리지 않는다
  onNotice: (message: string) => void;
  busy: boolean; // 저장하는 중 — 저장이 끝나면 입력창을 비우므로, 그사이 사진·글이 들어가지 않게 막는다
  z?: number; // "글자 추출" 창의 높이
}

export function useWritingTools({ userId, photos, canAttach, onAddPhoto, onRemovePhoto, onReadText, onNotice, busy, z }: Options) {
  const picker = usePhotoPicker({ userId, count: photos.length, onAdd: onAddPhoto, onNotice });

  // 새 메모 창을 닫을 때 부른다. 사진을 올리는 중이면 한 번 알려 주고, 다시 닫으면 올리던 것을 그만두고 닫는다
  const [warned, setWarned] = useState(false);
  function closeWindow(onClose: () => void) {
    if (picker.uploading > 0 && !warned) {
      setWarned(true);
      onNotice("사진을 올리는 중이에요. 한 번 더 닫으면 올리던 사진은 붙이지 않아요");
      return false;
    }
    picker.cancel();
    return onClose();
  }

  // 글자 읽기 — 고른 사진은 이 창이 열려 있는 동안 기억해서, 같은 사진에서 여러 군데를 차례로 가져올 수 있다
  const fileRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null); // 지울 때 쓰는 최신 object URL
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(""); // 읽어 두고 아직 넣지 않은 글 ("다른 사진"을 골라도 남는다)
  const [truncated, setTruncated] = useState(false); // 그 글의 끝이 잘렸을 수 있는지 (글과 함께 남는다)
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    []
  );

  function handleChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 같은 사진을 다시 골라도 change가 나게
    if (!file) return;
    if (!file.type.startsWith("image/")) return onNotice("사진 파일을 골라 주세요");
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(file);
    setUrl(urlRef.current);
    setOpen(true);
  }

  function openReader() {
    if (url) setOpen(true);
    else fileRef.current?.click();
  }

  // 닫으면 읽어 둔 글은 버린다 (넣지 않은 글이 있으면 PhotoTextModal이 먼저 물어본다)
  function close() {
    setText("");
    setTruncated(false);
    setOpen(false);
  }

  const attachTool: WritingTool = {
    key: "photo",
    icon: "image",
    label: picker.full ? `사진 ${photos.length}/${MAX_PHOTOS}` : "사진 첨부",
    onClick: () => {
      setWarned(false);
      picker.pick();
    },
    disabled: busy || picker.full,
  };
  const readTool: WritingTool = { key: "read", icon: "camera", label: "글자 추출", name: "책 사진에서 글자 뽑아 넣기", onClick: openReader, disabled: busy };

  return {
    tools: [...(canAttach ? [attachTool] : []), ...(onReadText ? [readTool] : [])],
    uploading: picker.uploading > 0,
    cancelUploads: picker.cancel,
    close: closeWindow,
    photoRow: <PhotoDraft photos={photos} uploading={picker.uploading} onRemove={onRemovePhoto} disabled={busy} />,
    windows: (
      <>
        {picker.input}
        <input ref={fileRef} type="file" accept="image/*" onChange={handleChosen} className="hidden" />
        {/* 사진이 바뀌면 key로 새로 그린다 — 고른 네모는 초기화, 읽어 둔 글은 text로 이어받는다 */}
        {open && url && onReadText && (
          <PhotoTextModal
            key={url}
            src={url}
            initialText={text}
            onTextChange={setText}
            truncated={truncated}
            onTruncatedChange={setTruncated}
            onInsert={(read) => {
              onReadText(read);
              close();
            }}
            onPickAnother={() => fileRef.current?.click()}
            onClose={close}
            z={z}
          />
        )}
      </>
    ),
  };
}
