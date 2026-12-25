// 이 파일이 하는 일: 저장 요청 하나를 보내고 결과를 "됐다 / 안 됐다 / 모른다" 셋으로 나눈다
// 인터넷이 끊기면 "저장은 됐는데 답만 못 받은" 경우가 있다. supabase-js는 이때 오류를 던지지 않고 error를 돌려주므로,
// error만 보고 "안 됐다"고 여기면 두 번 저장하거나 이미 저장된 것을 되돌리게 된다 → 서버가 거절한 것(4xx)만 "안 됐다"로 본다
import { withTimeout } from "@/lib/supabase/fetch-all";

export type SaveResult<T> =
  | { state: "done"; rows: T[] } // 서버가 처리했다 (rows: 바뀐 줄. 조건에 맞는 줄이 없었으면 빈 배열)
  | { state: "rejected"; code: string } // 서버가 거절했다 — 저장되지 않은 것이 확실하다
  | { state: "unknown" }; // 답을 받지 못했다 — 저장됐을 수도 있다

interface Response {
  data: unknown;
  error: { code?: string } | null;
  status: number;
}

export async function trySave<T>(run: (signal: AbortSignal) => PromiseLike<Response>, ms: number): Promise<SaveResult<T>> {
  try {
    const { data, error, status } = await withTimeout(run, ms);
    if (!error) return { state: "done", rows: (Array.isArray(data) ? data : data ? [data] : []) as T[] };
    return status >= 400 && status < 500 ? { state: "rejected", code: error.code ?? "" } : { state: "unknown" };
  } catch {
    return { state: "unknown" }; // 시간 초과
  }
}
