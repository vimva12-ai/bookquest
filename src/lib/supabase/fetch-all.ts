// 이 파일이 하는 일: Supabase 테이블에서 "조건에 맞는 줄 전부"를 빠짐없이 가져오기
//
// Supabase(PostgREST)는 한 번의 응답으로 돌려주는 줄 수에 한도가 있다 (대시보드의 "Max rows" 설정, 기본 1000줄).
// 한도를 넘으면 오류 없이 앞쪽 일부만 돌아온다. 그 일부를 전부인 줄 알고 더하면 스탯이 줄고 퀘스트 진행도가 틀어진다.
// 그래서
//   1) 응답마다 "조건에 맞는 전체 줄 수"를 같이 받아서(count: "exact") 다 받았는지 확인하고,
//   2) 덜 받았으면 마지막으로 받은 id 다음부터 이어서 받는다.
// 한도가 몇 줄로 설정돼 있든 상관없이 동작하고, 한 번에 다 들어오면(대부분의 경우) 요청은 1번뿐이다.
// 줄 번호(offset)가 아니라 id로 이어 받기 때문에, 받는 도중에 다른 줄이 추가·삭제돼도 원래 있던 줄을 건너뛰거나 두 번 받지 않는다.
// 다만 "받는 도중에" 다른 기기에서 새로 넣은 줄은 빠질 수 있고, 이미 받은 뒤 지워진 줄은 남는다 (다음에 다시 받으면 맞춰진다).
// complete: true는 "오류 없이 끝까지 받았다"는 뜻이지, 그 순간의 DB와 한 줄도 다르지 않다는 보장은 아니다.

export interface AllRows<T> {
  rows: T[];
  /** false면 일부만 받은 것(오류·중단)이다. 이 결과로 합계를 내서 저장하면 안 된다 */
  complete: boolean;
}

interface PageResult {
  data: unknown[] | null;
  error: unknown;
  count: number | null;
}

// 요청 하나의 시간 제한. 응답이 영영 오지 않는 요청 하나가 뒤따르는 작업(차례로 처리하는 스탯 저장 등)을 계속 막지 않게 한다
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * run(signal)에 시간 제한을 건다. 시간이 지나면 signal을 중단하고(보낸 요청을 끊는다) 오류를 던진다 — 부르는 쪽은 try/catch로 받는다.
 * run 안에서 쿼리에 .abortSignal(signal)을 붙이면 요청도 같이 끊긴다.
 * 요청이 중단 신호를 듣지 못하는 상태여도(예: supabase-js가 요청을 보내기 전에 로그인 토큰을 기다리며 멈춘 경우) 기다림은 여기서 끝난다.
 */
export async function withTimeout<T>(
  run: (signal: AbortSignal) => PromiseLike<T>,
  ms: number = REQUEST_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`시간 초과 (${ms}ms)`));
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

// 끝없이 도는 일을 막는 마지막 안전장치. 정상이라면 여기까지 오지 않는다 (한도 1000줄 기준 100만 줄).
// 요청마다 반드시 앞으로 나아가는지(lastId) 따로 확인하므로, 이 숫자에 걸리면 complete: false로 끝난다
const MAX_REQUESTS = 1000;

/**
 * page(afterId, signal)가 지켜야 할 것 — 하나라도 빠지면 결과가 "일부만 받음"(complete: false)이 되거나 줄이 빠진다:
 *  - select(..., { count: "exact" })  : 전체 줄 수를 같이 받는다
 *  - select에 id 칸 포함, .order("id") : id 오름차순
 *  - afterId가 있으면 .gt("id", afterId): 그 id 다음부터
 *  - .abortSignal(signal)              : 요청 하나의 시간 제한 (timeoutMs)
 *
 * 예)
 *   fetchAllById<ReadingLog>((afterId, signal) => {
 *     const q = supabase.from("reading_logs").select("*", { count: "exact" }).eq("user_id", userId).order("id").abortSignal(signal);
 *     return afterId ? q.gt("id", afterId) : q;
 *   })
 */
export async function fetchAllById<T extends { id: string }>(
  page: (afterId: string | null, signal: AbortSignal) => PromiseLike<PageResult>,
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<AllRows<T>> {
  const rows: T[] = [];
  let afterId: string | null = null;
  for (let i = 0; i < MAX_REQUESTS; i++) {
    let result: PageResult;
    try {
      const from = afterId;
      result = await withTimeout((signal) => page(from, signal), timeoutMs);
    } catch {
      return { rows, complete: false };
    }
    const { data, error, count } = result;
    // count가 없으면 다 받았는지 알 수 없다 → 다 받았다고 하지 않는다
    if (error || !data || count === null) return { rows, complete: false };
    for (const row of data) rows.push(row as T); // push(...data)는 줄이 아주 많으면 인자 수 한도에 걸린다
    // count = 이번 조건(afterId 다음부터)에 맞는 전체 줄 수 → 그만큼 왔으면 끝
    if (data.length >= count) return { rows, complete: true };
    // 남은 줄이 있다는데 한 줄도 안 왔거나, 같은 자리를 다시 받았다 (있을 수 없는 응답) → 멈춘다
    const lastId = data.length > 0 ? (data[data.length - 1] as T).id : null;
    if (lastId === null || lastId === afterId) return { rows, complete: false };
    afterId = lastId;
  }
  return { rows, complete: false };
}
