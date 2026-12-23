// 이 파일이 하는 일: "사진에서 글 가져오기"의 공용 값과 순수 함수 (DOM·DB 없음)
// 화면(PhotoTextModal)과 서버(/api/notes/photo-text)가 같은 한도·검사를 쓰도록 여기에 모아 둔다.

/** 서버로 보내는 그림은 JPEG data URL 한 가지뿐이다 (화면이 잘라서 JPEG로 만든다) */
export const PHOTO_DATA_URL_PREFIX = "data:image/jpeg;base64,";
/**
 * 보내는 그림 크기 (2026-12-23 가짜 책 사진 시험으로 정했다):
 * - 세 줄·한 문단을 고르면 긴 변 512~2048 어디서나 똑같이 읽었다 → 넓은 네모는 약 1024×1024(PHOTO_MAX_PIXELS)면 충분하다.
 * - 한 줄만 길쭉하게 고르면(가로:세로 약 11:1) 긴 변 1024 이하에서 한 글자씩 틀렸고("뒤"→"되"), 1536부터 맞았다
 *   → 길쭉한 네모는 긴 변을 1536까지 쓰고, 작은 사진은 2배까지 키워서 보낸다.
 * - 그림을 키워도 AI가 쓰는 토큰(약 450~500)은 같았다 — 한도 사용량은 늘지 않는다.
 */
export const PHOTO_MAX_EDGE = 1536;
export const PHOTO_MAX_PIXELS = 1_050_000;
export const PHOTO_MAX_UPSCALE = 2;
/** data URL 최대 길이(글자 수). base64는 원본의 약 4/3배 → 그림 약 300KB */
export const PHOTO_MAX_DATA_URL_CHARS = 400_000;
/** 요청 본문 최대 바이트 (JSON 껍데기 포함). Workers 무료 요금제는 요청당 CPU 시간이 짧아 본문을 작게 유지한다 */
export const PHOTO_MAX_BODY_BYTES = PHOTO_MAX_DATA_URL_CHARS + 1_000;
/** 돌려주는 글의 최대 길이 */
export const PHOTO_MAX_TEXT_CHARS = 1500;
/** 고른 네모가 이보다 작으면(그림 대비 비율) 고르지 않은 것으로 본다 — 실수로 살짝 누른 경우 */
export const PHOTO_MIN_SELECTION = 0.03;

/** 고른 네모. 값은 모두 0~1 (그림의 가로·세로에 대한 비율) */
export interface CropSelection {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

/** 끌기 시작점과 끝점(0~1)으로 네모를 만든다. 어느 방향으로 끌어도 같다 */
export function selectionFromPoints(ax: number, ay: number, bx: number, by: number): CropSelection {
  const x0 = clamp01(Math.min(ax, bx));
  const y0 = clamp01(Math.min(ay, by));
  const x1 = clamp01(Math.max(ax, bx));
  const y1 = clamp01(Math.max(ay, by));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function isUsableSelection(sel: CropSelection | null): sel is CropSelection {
  return Boolean(sel) && sel!.w >= PHOTO_MIN_SELECTION && sel!.h >= PHOTO_MIN_SELECTION;
}

/**
 * 고른 네모를 원본 그림의 픽셀 좌표(sx, sy, sw, sh)와 보낼 그림 크기(dw, dh)로 바꾼다.
 * 크기는 위 세 한도(긴 변·전체 픽셀·최대 확대) 가운데 가장 작은 배율을 따른다.
 * shrink(0~1)는 만든 파일이 너무 클 때 한 단계 더 줄여 다시 만들 때 쓴다. 쓸 수 없는 크기면 null
 */
export function cropPixels(
  naturalWidth: number,
  naturalHeight: number,
  sel: CropSelection,
  shrink: number = 1
): { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } | null {
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return null;
  const sx = Math.floor(clamp01(sel.x) * naturalWidth);
  const sy = Math.floor(clamp01(sel.y) * naturalHeight);
  const sw = Math.min(naturalWidth - sx, Math.ceil(clamp01(sel.w) * naturalWidth));
  const sh = Math.min(naturalHeight - sy, Math.ceil(clamp01(sel.h) * naturalHeight));
  if (sw < 8 || sh < 8) return null;
  const scale =
    Math.min(PHOTO_MAX_UPSCALE, PHOTO_MAX_EDGE / Math.max(sw, sh), Math.sqrt(PHOTO_MAX_PIXELS / (sw * sh))) *
    Math.min(1, Math.max(0.1, shrink));
  return { sx, sy, sw, sh, dw: Math.max(1, Math.round(sw * scale)), dh: Math.max(1, Math.round(sh * scale)) };
}

/** 서버가 받아도 되는 그림인지: JPEG data URL, 길이 한도 안, base64 글자만 */
export function isJpegDataUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length > PHOTO_MAX_DATA_URL_CHARS) return false;
  // JPEG 파일은 FF D8 FF로 시작한다 → base64로는 "/9j/"
  if (!value.startsWith(`${PHOTO_DATA_URL_PREFIX}/9j/`)) return false;
  const base64Length = value.length - PHOTO_DATA_URL_PREFIX.length;
  if (base64Length < 200 || base64Length % 4 !== 0) return false;
  // 글자 하나씩만 보는 단순한 검사 (길이에 비례하는 시간)
  for (let i = PHOTO_DATA_URL_PREFIX.length; i < value.length; i++) {
    const c = value.charCodeAt(i);
    const ok =
      (c >= 65 && c <= 90) || // A-Z
      (c >= 97 && c <= 122) || // a-z
      (c >= 48 && c <= 57) || // 0-9
      c === 43 || // +
      c === 47 || // /
      (c === 61 && i >= value.length - 2); // = 는 맨 끝 두 자리에만
    if (!ok) return false;
  }
  // 끝에서 두 번째가 = 이면 마지막도 = 여야 한다 ("=A" 같은 잘못된 끝맺음 거절)
  if (value.charCodeAt(value.length - 2) === 61 && value.charCodeAt(value.length - 1) !== 61) return false;
  return true;
}

/**
 * AI가 돌려준 글을 메모에 넣을 수 있게 정리한다 (길이는 자르지 않는다 — clipPhotoText가 자르고 알려 준다).
 * - 줄바꿈은 띄어쓰기 하나로 잇는다 (책의 줄바꿈은 문장과 상관없다)
 * - [[ ]] 는 이 앱에서 "다른 메모 연결" 문법이라, 사진에서 읽은 글이 우연히 링크로 처리되지 않게 한 겹으로 바꾼다
 */
export function cleanPhotoText(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/^\s*```[a-zA-Z]*\s*/, "")
    .replace(/\s*```\s*$/, "")
    .replace(/\[{2,}/g, "[")
    .replace(/\]{2,}/g, "]")
    .replace(/\s+/g, " ")
    .trim();
}

/** 너무 긴 글은 한도까지만 돌려주고, 잘랐는지 알려 준다 (화면이 "끝부분이 잘렸을 수 있어요"를 보여 주도록) */
export function clipPhotoText(text: string): { text: string; clipped: boolean } {
  if (text.length <= PHOTO_MAX_TEXT_CHARS) return { text, clipped: false };
  return { text: text.slice(0, PHOTO_MAX_TEXT_CHARS).trimEnd(), clipped: true };
}

/** 메모 입력창에 이미 쓴 글이 있으면 지우지 않고 다음 줄에 이어 붙인다 */
export function appendPhotoText(current: string, addition: string): string {
  const add = addition.trim();
  if (!add) return current;
  return current.trim() ? `${current.replace(/\s+$/, "")}\n${add}` : add;
}
