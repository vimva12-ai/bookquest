// 이 파일이 하는 일: 메모·일기에 붙이는 사진 — 줄여서 올리기, 지우기, 보여 줄 주소 받기 (Supabase Storage 비공개 버킷 note-photos)
// - 사진은 화면에서 긴 변 1600의 JPEG로 다시 그려 올린다 (용량을 줄이고, 원본에 든 찍은 위치·기기 정보도 빠진다)
//   목록에서 쓸 작은 그림도 함께 올린다: 같은 이름 끝에 _s.jpg
// - 메모에는 큰 그림의 경로만 저장한다 (reading_notes.photos). 가로·세로는 파일 이름에 들어 있어 그림이 오기 전에 자리를 잡아 둔다
// - 비공개 버킷이라 주소를 그때그때 받아야 한다. 한꺼번에 묶어서 받고, 받은 주소는 새로고침 전까지 다시 쓴다
// - 쓰는 화면에서 사진을 빼도 파일은 바로 지우지 않는다 (다른 탭의 임시 저장·답을 못 받은 저장이 아직 가리킬 수 있다).
//   올린 지 90일이 넘고 아무 데도 붙지 않은 파일만 cleanUnusedPhotos가 치운다. 붙어 있는 사진은 DB 정책이 지우지 못하게 막고,
//   이 기기의 임시 저장(쓰다 만 메모·일기)에 들어 있는 사진은 여기서 건너뛴다
// 브라우저의 이벤트 핸들러·useEffect 안에서만 부른다 (Critical Rules #2)
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

const BUCKET = "note-photos";
export const MAX_PHOTOS = 6; // 메모 하나에 붙일 수 있는 사진 수
const LARGE_EDGE = 1600;
const SMALL_EDGE = 360;
const MAX_BYTES = 1_900_000; // 버킷 한도(2MB)보다 조금 작게
const UPLOAD_TIMEOUT_MS = 60_000;
const URL_SECONDS = 60 * 60;

export const smallPhotoPath = (path: string) => path.replace(/\.jpg$/, "_s.jpg");

/** 파일 이름에 적어 둔 가로·세로 */
export function photoSize(path: string): { w: number; h: number } {
  const m = /_(\d+)x(\d+)\.jpg$/.exec(path);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : { w: 4, h: 3 };
}

async function openImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function toJpeg(img: HTMLImageElement, edge: number): Promise<{ blob: Blob; w: number; h: number }> {
  const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#ffffff"; // 투명한 그림은 흰 바탕으로
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob?.type === "image/jpeg" && blob.size <= MAX_BYTES) return { blob, w, h };
  }
  throw new Error("too large");
}

/** 사진 한 장을 줄여서 올리고 경로를 돌려준다. "unreadable" = 열 수 없는 파일, "failed" = 올리지 못함 */
export async function uploadPhoto(userId: string, file: Blob): Promise<{ path: string } | { error: "unreadable" | "failed" }> {
  let large, small;
  try {
    const img = await openImage(file);
    large = await toJpeg(img, LARGE_EDGE);
    small = await toJpeg(img, SMALL_EDGE);
  } catch {
    return { error: "unreadable" };
  }
  const path = `${userId}/${crypto.randomUUID()}_${large.w}x${large.h}.jpg`;
  const bucket = getSupabaseBrowserClient().storage.from(BUCKET);
  const options = { contentType: "image/jpeg", cacheControl: "31536000" };
  const sent = Promise.all([
    bucket.upload(path, large.blob, options),
    bucket.upload(smallPhotoPath(path), small.blob, options),
  ]).then(
    (results) => results.every((r) => !r.error),
    () => false
  );
  const ok = await Promise.race([sent, new Promise<false>((done) => setTimeout(() => done(false), UPLOAD_TIMEOUT_MS))]);
  if (ok) return { path };
  // 한쪽만 올라갔거나 늦게 올라갈 수 있다 → 끝난 뒤 치운다
  void sent.then(() => removePhotos([path]));
  return { error: "failed" };
}

/** 이 기기에 임시 저장된 글들 (메모·일기). 읽지 못하면 null */
function draftsText(): string | null {
  try {
    return Object.keys(window.localStorage)
      .filter((key) => /^bq-(memo|journal)-draft:/.test(key))
      .map((key) => window.localStorage.getItem(key))
      .join("\n");
  } catch {
    return null;
  }
}

async function removeFiles(names: string[]): Promise<void> {
  const drafts = draftsText();
  const unused = drafts === null ? [] : names.filter((name) => !drafts.includes(name.replace(/_s\.jpg$/, ".jpg")));
  if (unused.length === 0) return;
  try {
    await getSupabaseBrowserClient().storage.from(BUCKET).remove(unused);
  } catch {
    // 파일만 남을 뿐 기록에는 영향이 없다. 나중에 cleanUnusedPhotos가 다시 지운다
  }
}

/** 완전히 지운 메모의 사진 파일(큰·작은 그림)을 지운다. 아직 다른 곳에 붙어 있으면 DB 정책이 막아 남는다 */
export const removePhotos = (paths: string[]) => removeFiles(paths.flatMap((p) => [p, smallPhotoPath(p)]));

/** 올린 지 90일이 넘고 어디에도 붙지 않은 사진 파일 치우기 (쓰다 만 메모의 사진, 메모에서 뺀 사진, 지우다 실패한 사진) */
export async function cleanUnusedPhotos(): Promise<void> {
  const { data } = await getSupabaseBrowserClient().rpc("unused_note_photos");
  await removeFiles((data as string[] | null) ?? []);
}

/** 사진 파일 받기. "missing" = 보관함에 파일이 없다, null = 받지 못했다(다시 해 볼 만하다) */
export async function downloadPhoto(path: string): Promise<Blob | "missing" | null> {
  const bucket = getSupabaseBrowserClient().storage.from(BUCKET);
  try {
    const { data } = await bucket.download(path);
    if (data) return data;
    // 내려받기 오류만으로는 "없는 파일"과 "잠깐의 오류"를 가릴 수 없다 → 주소를 받아 본다. 없는 파일이면 그 파일만 오류가 온다
    const check = await bucket.createSignedUrls([path], 60);
    return !check.error && check.data?.[0]?.error ? "missing" : null;
  } catch {
    return null;
  }
}

// ─── 보여 줄 주소 ─────────────────────────────────────────
const known = new Map<string, { url: string; until: number }>();
let queue = new Map<string, ((url: string | null) => void)[]>();

async function flushQueue() {
  const batch = queue;
  queue = new Map();
  const paths = [...batch.keys()];
  const found = new Map<string, string>();
  try {
    const { data } = await getSupabaseBrowserClient().storage.from(BUCKET).createSignedUrls(paths, URL_SECONDS);
    for (const row of data ?? []) if (row.path && row.signedUrl && !row.error) found.set(row.path, row.signedUrl);
  } catch {
    // 아래에서 모두 null
  }
  for (const [path, waiting] of batch) {
    const url = found.get(path) ?? null;
    if (url) known.set(path, { url, until: Date.now() + (URL_SECONDS - 300) * 1000 });
    waiting.forEach((done) => done(url));
  }
}

/** 이미 받아 둔 주소 (없거나 오래됐으면 null) */
export function knownPhotoUrl(path: string): string | null {
  const hit = known.get(path);
  return hit && hit.until > Date.now() ? hit.url : null;
}

/** 사진을 보여 줄 주소. 같은 때 부른 것끼리 묶어서 한 번에 받는다. 못 받으면 null. again = 받아 둔 주소가 안 열려서 새로 받는다 */
export function photoUrl(path: string, again = false): Promise<string | null> {
  if (again) known.delete(path);
  const hit = knownPhotoUrl(path);
  if (hit) return Promise.resolve(hit);
  return new Promise((done) => {
    if (queue.size === 0) setTimeout(flushQueue, 30);
    queue.set(path, [...(queue.get(path) ?? []), done]);
  });
}
