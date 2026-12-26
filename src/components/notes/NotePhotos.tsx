// 이 파일이 하는 일: 메모·일기에 붙인 사진 보여 주기 — 목록의 작은 사진 줄, 상세의 큰 사진, 눌러서 크게 보기, 쓰는 화면의 사진 고르기
// 올리기·지우기·주소 받기는 src/lib/note-photos.ts
"use client";

import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { Icon } from "@/components/ui/Icon";
import { useSheetBehavior } from "@/components/ui/kit";
import { MAX_PHOTOS, knownPhotoUrl, photoSize, photoUrl, smallPhotoPath, uploadPhoto } from "@/lib/note-photos";

/** 사진 한 장. 주소를 받는 동안·못 받았을 때도 자리는 그대로 있다 */
function Photo({ path, small = false, className = "", fit = "cover" }: { path: string; small?: boolean; className?: string; fit?: "cover" | "contain" }) {
  const file = small ? smallPhotoPath(path) : path;
  const [url, setUrl] = useState<string | null>(null); // 서버가 그린 화면과 어긋나지 않게 처음에는 늘 비워 둔다
  const [failed, setFailed] = useState(false);
  const retried = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void photoUrl(file).then((next) => {
      if (cancelled) return;
      setUrl(next);
      setFailed(!next);
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  // 받아 둔 주소의 기한이 지났을 수 있다 → 한 번만 새로 받아 본다
  async function handleError() {
    if (retried.current) return setFailed(true);
    retried.current = true;
    const next = await photoUrl(file, true);
    setFailed(!next || next === shown); // 같은 주소면 다시 그려지지 않아서 여기서 끝낸다
    setUrl(next);
  }

  const shown = url ?? knownPhotoUrl(file);
  if (failed || !shown) {
    return (
      <span className={`grid place-items-center bg-wash text-muted ${className}`}>
        <Icon name="image" size={20} />
        {failed && <span className="sr-only">사진을 불러오지 못했어요</span>}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={shown} alt="" onError={handleError} className={`block bg-wash ${fit === "cover" ? "object-cover" : "object-contain"} ${className}`} />
  );
}

/** 목록 한 줄 오른쪽의 작은 사진 한 장 (누르는 것은 줄 전체가 맡는다. 몇 장인지는 줄 아래 "사진 3"이 알려 준다) */
export function PhotoThumb({ photos }: { photos: string[] | undefined }) {
  if (!photos?.length) return null;
  return (
    <span className="block size-16 flex-none overflow-hidden rounded-[3px] max-[375px]:size-14">
      <Photo path={photos[0]} small className="size-full" />
    </span>
  );
}

/** 작은 사진 한 줄 (비교 창). 누르면 화면 가득 본다 */
export function PhotoStrip({ photos, z, className = "" }: { photos: string[] | undefined; z: number; className?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos?.length) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {photos.map((path, i) => (
        <button key={path} type="button" onClick={() => setOpen(i)} aria-label={`사진 ${i + 1} 크게 보기`} className="block size-14 overflow-hidden rounded-[3px]">
          <Photo path={path} small className="size-full" />
        </button>
      ))}
      {open !== null && <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} z={z} />}
    </div>
  );
}

/** 상세·일기의 사진. 한 장이면 넓게, 두 장이면 반씩, 세 장부터는 세 칸씩 모두. 누르면 화면 가득 본다 */
export function PhotoGallery({ photos, className = "", z = 80 }: { photos: string[] | undefined; className?: string; z?: number }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos?.length) return null;
  const one = photos.length === 1 ? photoSize(photos[0]) : null;
  return (
    <div className={className}>
      <div className={one ? "" : photos.length === 2 ? "grid grid-cols-2 gap-2" : "grid grid-cols-3 gap-1.5"}>
        {photos.map((path, i) => (
          <button key={path} type="button" onClick={() => setOpen(i)} aria-label={`사진 ${i + 1} 크게 보기`} className="block w-full overflow-hidden rounded-[3px]">
            {one ? (
              // 세로로 긴 사진이 글을 밀어내지 않게 높이를 막고, 그때는 양옆을 비운다
              <span className="block max-h-[min(420px,52dvh)] w-full" style={{ aspectRatio: `${one.w} / ${one.h}` }}>
                <Photo path={path} fit="contain" className="size-full" />
              </span>
            ) : (
              <Photo path={path} small={photos.length > 2} className="aspect-square w-full" />
            )}
          </button>
        ))}
      </div>
      {open !== null && <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} z={z} />}
    </div>
  );
}

const ZOOM = 2.5;

function PhotoViewer({ photos, start, onClose, z }: { photos: string[]; start: number; onClose: () => void; z: number }) {
  const [at, setAt] = useState(start);
  const ref = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [zoomed, setZoomed] = useState<{ w: number; h: number } | null>(null); // 키운 사진의 크기 — 이때 끌면 넘기지 않고 사진 안을 옮겨 다닌다
  const frame = useRef<HTMLDivElement>(null);
  const tap = useRef({ at: 0, x: 0, y: 0 });
  useSheetBehavior(ref, onClose);
  const now = Math.min(at, photos.length - 1);
  const go = (step: number) => {
    setZoomed(null);
    setAt(Math.min(photos.length - 1, Math.max(0, now + step)));
  };
  // 두 번 누른 자리가 가운데로 오게 키운다
  function handleTap(e: ReactMouseEvent) {
    const last = tap.current;
    tap.current = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    if (e.timeStamp - last.at > 350 || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 30) return;
    tap.current.at = 0;
    const box = frame.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    toggleZoom(e.clientX - rect.left, e.clientY - rect.top);
  }
  /** 키우거나 되돌린다. 키울 때는 (x, y) 자리가 가운데로 온다 — 안 주면 사진 한가운데 */
  function toggleZoom(x?: number, y?: number) {
    const box = frame.current;
    if (zoomed || !box) return setZoomed(null);
    const { clientWidth: w, clientHeight: h } = box;
    // 화면에 맞춰 보이던 사진의 크기 (위아래나 양옆의 검은 자리는 뺀다)
    const size = photoSize(photos[now]);
    const fit = Math.min(w / size.w, h / size.h);
    const [pw, ph] = [size.w * fit, size.h * fit];
    const [px, py] = [x === undefined ? pw / 2 : x - (w - pw) / 2, y === undefined ? ph / 2 : y - (h - ph) / 2];
    flushSync(() => setZoomed({ w: pw * ZOOM, h: ph * ZOOM }));
    box.scrollTo(px * ZOOM - w / 2, py * ZOOM - h / 2);
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={`사진 ${now + 1} / ${photos.length}`}
      tabIndex={-1}
      style={{ zIndex: z }}
      className="fixed inset-0 flex flex-col bg-black text-white outline-none"
      onClick={(e) => e.stopPropagation()} // 포털이어도 React 이벤트는 부모 창으로 올라간다
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(-1);
        if (e.key === "ArrowRight") go(1);
      }}
      onPointerDown={(e) => {
        swipe.current = e.isPrimary && !zoomed ? { x: e.clientX, y: e.clientY } : null; // 두 손가락이거나 키워 보는 중이면 넘기지 않는다
      }}
      onPointerUp={(e) => {
        const from = swipe.current;
        swipe.current = null;
        if (!from) return;
        const dx = e.clientX - from.x;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) go(dx > 0 ? -1 : 1);
      }}
      onPointerCancel={() => {
        swipe.current = null;
      }}
    >
      <div className="flex items-center justify-between px-2 pt-[calc(8px+env(safe-area-inset-top))]">
        <span className="pl-2 text-[14px]" aria-live="polite">{photos.length > 1 && `${now + 1} / ${photos.length}`}</span>
        <button type="button" onClick={onClose} aria-label="닫기" className="bq-icon">
          <Icon name="close" />
        </button>
      </div>
      <div ref={frame} onClick={handleTap} className={`min-h-0 w-full flex-1 ${zoomed ? "flex overflow-auto overscroll-contain" : "overflow-hidden [touch-action:pinch-zoom]"}`}>
        <span className={`block flex-none ${zoomed ? "m-auto" : "size-full"}`} style={zoomed ? { width: zoomed.w, height: zoomed.h } : undefined}>
          <Photo key={photos[now]} path={photos[now]} fit="contain" className="size-full !bg-black" />
        </span>
      </div>
      <div className="flex h-[calc(60px+env(safe-area-inset-bottom))] items-start justify-center gap-8 pt-1">
        <button type="button" onClick={() => toggleZoom()} aria-pressed={zoomed !== null} className="order-1 min-h-11 min-w-11 px-2 text-[14px]">
          {zoomed ? "화면에 맞추기" : "확대"}
        </button>
        {photos.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} disabled={now === 0} aria-label="이전 사진" className="bq-icon">
              <Icon name="left" />
            </button>
            <button type="button" onClick={() => go(1)} disabled={now === photos.length - 1} aria-label="다음 사진" className="bq-icon order-2">
              <Icon name="right" />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

/**
 * 쓰는 화면의 사진 붙이기. 고르면 바로 줄여서 올리고 onAdd로 경로를 준다 (메모를 저장하기 전에는 어디에도 붙지 않은 파일이다).
 * 돌려주는 input을 화면에 그려 두고 pick()을 부른다. uploading > 0이면 저장을 막는다 (올라가는 중인 사진이 빠지지 않게)
 */
export function usePhotoPicker({ userId, count, onAdd, onNotice }: { userId: string; count: number; onAdd: (path: string) => void; onNotice: (message: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const round = useRef(0); // 그만두면 올라간다 — 그 전에 고른 사진은 다 올라가도 붙이지 않는다
  const latest = useRef({ onAdd, onNotice });
  useEffect(() => {
    latest.current = { onAdd, onNotice };
  });

  async function handleChosen(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // 같은 사진을 다시 골라도 change가 나게
    const room = MAX_PHOTOS - count - uploading;
    const picked = files.slice(0, Math.max(0, room));
    if (files.length > picked.length) onNotice(`사진은 ${MAX_PHOTOS}장까지 붙일 수 있어요`);
    if (picked.length === 0) return;
    setUploading((n) => n + picked.length);
    const mine = round.current;
    // 한 장씩 차례로 — 큰 사진 여러 장을 한꺼번에 펼치면 휴대폰 메모리가 모자랄 수 있다
    for (const file of picked) {
      const result = await uploadPhoto(userId, file);
      if (mine !== round.current) return;
      setUploading((n) => n - 1);
      if ("path" in result) latest.current.onAdd(result.path);
      else latest.current.onNotice(result.error === "unreadable" ? "열 수 없는 사진이에요" : "사진을 올리지 못했어요. 다시 골라 주세요");
    }
  }

  return {
    pick: () => inputRef.current?.click(),
    /** 올리던 사진을 그만둔다 (쓰던 글을 버리거나 창을 닫을 때) */
    cancel: () => {
      round.current++;
      setUploading(0);
    },
    uploading,
    full: count + uploading >= MAX_PHOTOS,
    input: <input ref={inputRef} type="file" accept="image/*" multiple onChange={handleChosen} className="hidden" />,
  };
}

/** 쓰는 화면에 붙어 있는 사진들 — 여섯 장까지라 세 장씩 두 줄로 모두 보인다 (✕로 뗀다) */
export function PhotoDraft({ photos, uploading, onRemove, disabled }: { photos: string[]; uploading: number; onRemove: (path: string) => void; disabled?: boolean }) {
  if (photos.length + uploading === 0) return null;
  return (
    <div className="border-t border-hair pt-3 pb-2">
      <div className="grid w-fit grid-cols-3 gap-2 pb-1">
        {photos.map((path, i) => (
          <span key={path} className="relative block size-[72px] overflow-hidden rounded-[3px]">
            <Photo path={path} small className="size-full" />
            <button
              type="button"
              onClick={() => onRemove(path)}
              disabled={disabled}
              aria-label={`사진 ${i + 1} 빼기`}
              className="absolute right-0 top-0 grid size-11 place-items-start justify-items-end p-[3px]"
            >
              <span className="grid size-5 place-items-center rounded-full bg-black/65 text-white">
                <Icon name="close" size={12} />
              </span>
            </button>
          </span>
        ))}
        {Array.from({ length: uploading }, (_, i) => (
          <span key={i} className="size-[72px] animate-pulse rounded-[3px] bg-wash" />
        ))}
      </div>
      <p className="text-[13px] text-muted" aria-live="polite">
        {uploading > 0 ? `사진 ${uploading}장을 올리고 있어요…` : `사진 ${photos.length}/${MAX_PHOTOS}`}
      </p>
    </div>
  );
}
