// 이 파일이 하는 일: 책 사진에서 메모로 남길 부분을 네모로 고르면, AI가 그 부분의 글자를 읽어 주는 창
// - 고른 부분만 작게 잘라 /api/notes/photo-text로 보낸다. 사진 전체는 보내지 않고, 사진도 읽은 글도 저장하지 않는다.
// - 읽은 글은 고칠 수 있게 보여 주고, "메모에 넣기"를 누르면 메모 입력창에 이어 붙인다 (저장은 사용자가 직접 누른다).
// - 밑줄을 자동으로 찾지 않고 직접 고르게 한 이유: 무료 AI(Gemma 4)가 페이지 전체에서 밑줄 친 문장을 골라내는 것은
//   부정확했고, 몇 줄만 잘라 주면 글자를 정확히 읽었다 (2026-12-23 시험 — src/app/api/notes/photo-text/route.ts 참고).
// - 읽어 둔 글이 있는데 닫으려 하면 한 번 물어본다 (실수로 글이 사라지지 않게). 읽는 중에 닫으면 늦게 온 답은 버린다.
// - 사진은 <img>로만 보여 주고, 자를 때만 작은 캔버스에 그린다 (1,200만 화소 사진을 통째로 캔버스에 올리지 않게).
"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { SheetFooter } from "@/components/notes/SheetFooter";
import { Sheet } from "@/components/ui/kit";
import {
  PHOTO_DATA_URL_PREFIX,
  PHOTO_MAX_DATA_URL_CHARS,
  appendPhotoText,
  cropPixels,
  isUsableSelection,
  selectionFromPoints,
  type CropSelection,
} from "@/lib/photo-text";

interface Props {
  src: string; // 고른 사진의 object URL (만들고 지우는 것은 부모가 한다)
  // 읽어 둔 글은 부모가 들고 있다 — "다른 사진"을 고르면 이 창은 key로 새로 그려지는데, 그때도 글이 사라지지 않게
  initialText: string;
  onTextChange: (text: string) => void;
  truncated: boolean; // "끝부분이 잘렸을 수 있어요" 안내 — 읽어 둔 글과 함께 부모가 들고 있다
  onTruncatedChange: (truncated: boolean) => void;
  onInsert: (text: string) => void; // 읽은 글을 메모 입력창에 넣는다
  onPickAnother: () => void; // 다른 사진 고르기
  onClose: () => void;
  z?: number;
}

const REQUEST_TIMEOUT_MS = 45_000;

// 고른 부분을 잘라 JPEG data URL로 만든다. 한도보다 크면 화질을 낮추고, 그래도 크면 그림을 한 단계씩 줄여 다시 만든다.
// 만들 수 없으면 null
function cropToJpeg(img: HTMLImageElement, sel: CropSelection): string | null {
  const canvas = document.createElement("canvas");
  for (const shrink of [1, 0.8, 0.64, 0.5]) {
    const box = cropPixels(img.naturalWidth, img.naturalHeight, sel, shrink);
    if (!box) return null;
    canvas.width = box.dw;
    canvas.height = box.dh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, box.dw, box.dh);
    ctx.drawImage(img, box.sx, box.sy, box.sw, box.sh, 0, 0, box.dw, box.dh);
    for (const quality of [0.85, 0.7, 0.55]) {
      const url = canvas.toDataURL("image/jpeg", quality);
      // 브라우저가 JPEG로 만들지 못하면(아주 드묾) 다른 형식이 나온다 → 보내지 않는다
      if (!url.startsWith(PHOTO_DATA_URL_PREFIX)) return null;
      if (url.length <= PHOTO_MAX_DATA_URL_CHARS) return url;
    }
  }
  return null;
}

function failureMessage(status: number, serverMessage: unknown): string {
  if (typeof serverMessage === "string" && serverMessage) return serverMessage;
  if (status === 401) return "로그인이 필요해요. 새로고침한 뒤 다시 해 주세요";
  return "사진을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요";
}

export function PhotoTextModal({
  src,
  initialText,
  onTextChange,
  truncated,
  onTruncatedChange,
  onInsert,
  onPickAnother,
  onClose,
  z = 60,
}: Props) {
  const imgRef = useRef<HTMLImageElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const closed = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selection, setSelection] = useState<CropSelection | null>(null);
  const [reading, setReading] = useState(false);
  const readingRef = useRef(false); // 연달아 눌러도 AI를 한 번만 부르게
  const [text, setText] = useState(initialText);
  const latestText = useRef(initialText); // 요청이 끝났을 때 "지금 칸에 있는 글" 뒤에 붙이기 위해
  const [hasResult, setHasResult] = useState(Boolean(initialText)); // 읽은 글 칸을 보여 줄지 (글을 다 지우고 다시 쓰는 동안에도 칸은 남긴다)

  function updateText(next: string) {
    latestText.current = next;
    setText(next);
    onTextChange(next);
  }
  const [error, setError] = useState("");
  const [askDiscard, setAskDiscard] = useState(false);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  // ✕·뒤로·Esc 모두 여기로 온다. 메모에 넣지 않은 글이 있으면 물어보고, 물어보는 창이 떠 있을 때 다시 오면 그 창만 닫는다
  function requestClose() {
    if (!askDiscard && !text.trim()) return onClose();
    setAskDiscard(!askDiscard);
    return false; // 이 창은 그대로 있다
  }

  // 화면 좌표 → 그림 안에서의 비율(0~1). 그림이 화면에 줄어들어 보여도 비율은 원본과 같다
  function pointOf(e: ReactPointerEvent): { x: number; y: number } | null {
    const rect = areaRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (reading || !loaded) return;
    if (drag.current) return; // 이미 끄는 중 (두 번째 손가락은 무시)
    if (e.pointerType === "mouse" && e.button !== 0) return; // 마우스는 왼쪽 버튼만
    const p = pointOf(e);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, x: p.x, y: p.y };
    setSelection(selectionFromPoints(p.x, p.y, p.x, p.y));
    setError("");
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const p = pointOf(e);
    if (p) setSelection(selectionFromPoints(start.x, start.y, p.x, p.y));
  }

  function handlePointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== e.pointerId) return;
    drag.current = null;
    const p = pointOf(e);
    const next = p ? selectionFromPoints(start.x, start.y, p.x, p.y) : null;
    // 살짝 누르기만 했으면(너무 작은 네모) 고르지 않은 것으로 한다
    setSelection(isUsableSelection(next) ? next : null);
  }

  // 브라우저·기기가 끌기를 끊었을 때(전화가 오거나 화면 동작이 가로챈 경우)는 그 네모를 버린다 — 엉뚱한 자리로 정해지지 않게
  function handlePointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    setSelection(null);
  }

  async function handleRead() {
    const img = imgRef.current;
    if (!img || readingRef.current || !isUsableSelection(selection)) return;
    const image = cropToJpeg(img, selection);
    if (!image) {
      setError("이 부분은 읽을 수 없어요. 조금 더 크게 골라 주세요");
      return;
    }
    readingRef.current = true;
    setReading(true);
    setError("");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch("/api/notes/photo-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
        signal: controller.signal,
      });
      // 로그인이 풀렸으면 서버가 로그인 페이지(HTML)로 보낸다 → JSON이 아니다
      const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
      const body = isJson
        ? ((await res.json().catch(() => null)) as { text?: unknown; truncated?: unknown; error?: unknown } | null)
        : null;
      if (closed.current) return;
      if (!isJson) {
        // 로그인 화면으로 넘겨진 경우(redirected)만 로그인 안내, 그 밖의 HTML 오류 화면은 서버 문제로 안내한다
        setError(
          res.redirected || res.status === 401
            ? "로그인이 필요해요. 새로고침한 뒤 다시 해 주세요"
            : "사진을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요"
        );
        return;
      }
      if (!res.ok || typeof body?.text !== "string" || !body.text) {
        setError(failureMessage(res.status, body?.error));
        return;
      }
      const read = body.text;
      // 이미 읽어 둔 글이 있으면 지우지 않고 다음 줄에 이어 붙인다 (두 군데를 골라 한 메모로 만들 수 있게)
      updateText(appendPhotoText(latestText.current, read));
      setHasResult(true);
      // 여러 군데를 이어 읽을 때, 앞에서 뜬 "잘렸을 수 있어요"는 지우기를 누를 때까지 남긴다
      if (body.truncated === true) onTruncatedChange(true);
      setSelection(null);
    } catch {
      if (!closed.current) setError("사진을 읽지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요");
    } finally {
      clearTimeout(timer);
      readingRef.current = false;
      if (!closed.current) setReading(false);
    }
  }

  const canRead = loaded && !reading && isUsableSelection(selection);

  return (
    // 네모를 끌다가 바깥에서 손을 떼도 닫히지 않게 바깥 누르기로는 닫지 않는다
    <Sheet title="사진에서 글 가져오기" variant="full" z={z} closeOnOutside={false} onClose={requestClose}>
      <p className="mb-4 text-[14px] leading-[1.7] text-muted">
        메모로 남길 부분을 손가락으로 끌어 네모로 골라 주세요. 줄이 반쯤 잘리지 않게, 한 번에 몇 줄만 고르면 더 정확해요.
      </p>
      {loadFailed ? (
        <p className="py-[38px] text-center leading-[1.75] text-muted">
          이 사진은 열 수 없어요.
          <br />
          JPG나 PNG 사진으로 다시 골라 주세요.
        </p>
      ) : (
        <div className="flex justify-center bg-wash">
          {/* 이 영역에서만 화면 스크롤을 막는다(touch-none) — 손가락으로 끌어 네모를 그릴 수 있게 */}
          <div
            ref={areaRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerCancel}
            onLostPointerCapture={(e) => {
              if (drag.current?.pointerId === e.pointerId) drag.current = null;
            }}
            className="relative inline-block cursor-crosshair touch-none overflow-hidden select-none"
          >
            {/* 사용자가 방금 고른 로컬 사진(object URL)이라 next/image를 쓸 수 없다 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={src}
              alt="고른 책 사진"
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => setLoadFailed(true)}
              className="pointer-events-none block h-auto max-h-[48dvh] w-auto max-w-full"
            />
            {selection && (
              <div
                aria-hidden
                className="pointer-events-none absolute border-2 border-white"
                style={{
                  left: `${selection.x * 100}%`,
                  top: `${selection.y * 100}%`,
                  width: `${selection.w * 100}%`,
                  height: `${selection.h * 100}%`,
                  boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)",
                }}
              />
            )}
          </div>
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onPickAnother} disabled={reading} className="bq-outline flex-1">
          다른 사진
        </button>
        {/* 읽은 글이 생기면 "메모에 넣기"가 주요 버튼이 된다 */}
        <button type="button" onClick={handleRead} disabled={!canRead} className={`${hasResult ? "bq-outline" : "bq-btn"} flex-1`}>
          {reading ? "읽는 중…" : "이 부분 읽기"}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-[14px] text-danger">
          {error}
        </p>
      )}

      {hasResult && (
        <div className="mt-6 border-t border-line pt-4">
          <label className="block">
            <span className="font-semibold">읽은 글</span>
            <span className="ml-2 text-[13px] text-muted">틀린 곳이 있으면 고쳐 주세요</span>
            <textarea value={text} onChange={(e) => updateText(e.target.value)} rows={4} className="bq-input mt-2 resize-none field-sizing-content min-h-28" />
          </label>
          <p className="mt-2 text-[13px] leading-[1.6] text-muted">
            네모 가장자리에 걸린 줄은 AI가 틀리게 읽거나 없는 말을 넣을 수 있어요. 책과 한 번 맞춰 보세요.
            {truncated && " 글이 길어서 끝부분이 잘렸을 수 있어요."}
          </p>
        </div>
      )}

      <p className="mt-4 text-[13px] leading-[1.6] text-muted">고른 부분만 AI에 보내 글자를 읽어요. 사진은 어디에도 저장하지 않아요.</p>

      {hasResult && (
        <SheetFooter>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                updateText("");
                setHasResult(false);
                onTruncatedChange(false);
              }}
              disabled={reading}
              className="bq-outline flex-none"
            >
              지우기
            </button>
            <button type="button" onClick={() => onInsert(text)} disabled={reading || !text.trim()} className="bq-btn flex-1">
              메모에 넣기
            </button>
          </div>
        </SheetFooter>
      )}

      {askDiscard && (
        <Sheet title="읽은 글을 버릴까요?" variant="confirm" z={z + 5} onClose={() => setAskDiscard(false)}>
          <p className="text-muted">아직 메모에 넣지 않은 글이 있어요.</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" onClick={onClose} className="bq-outline">
              버리고 닫기
            </button>
            {/* 다음 부분을 읽는 중에 넣으면 그 글이 빠진다 → 다 읽을 때까지 기다린다 */}
            <button type="button" onClick={() => onInsert(text)} disabled={reading} className="bq-btn">
              {reading ? "읽는 중…" : "메모에 넣기"}
            </button>
          </div>
        </Sheet>
      )}
    </Sheet>
  );
}
