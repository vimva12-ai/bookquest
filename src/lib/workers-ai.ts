// 이 파일이 하는 일: Cloudflare Workers AI 공용 헬퍼 (서버 Route Handler 전용 — 자동 태그·주간 회고)
// - AI: wrangler.jsonc의 "ai" 바인딩(env.AI). 무료 한도(계정 전체 하루 10,000 neurons, 한국 시간 오전 9시 초기화) 안에서 쓴다.
//   무료 요금제라 한도를 넘기면 호출이 실패할 뿐 요금이 나가지 않는다.
// - 로컬 `next dev`에는 바인딩이 없어서 getAi()가 null → 각 라우트가 503을 돌려준다.
// - 같은 계정의 AI 호출은 줄을 서므로 동시에 여러 개 부르지 말고 하나씩, 시간 제한을 두고 부른다.
import { getCloudflareContext } from "@opennextjs/cloudflare";

// 앞 모델이 실패하면(시간 초과·형식 오류) 다음 모델. 무료 한도 오류면 다음 모델도 같은 한도라 바로 멈춘다
export const AI_MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"];

export type AiBinding = { run: (model: string, input: unknown) => Promise<unknown> };

export function getAi(): AiBinding | null {
  try {
    const env = getCloudflareContext().env as unknown as { AI?: AiBinding };
    return env.AI ?? null;
  } catch {
    return null; // next dev 등 Cloudflare 밖
  }
}

// 모델마다 응답 모양이 달라서 글자만 꺼낸다
export function responseText(out: unknown): string {
  if (typeof out === "string") return out;
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  if (typeof o?.response === "string") return o.response;
  if (o?.response && typeof o.response === "object") return JSON.stringify(o.response);
  const c = o?.choices?.[0]?.message?.content;
  return typeof c === "string" ? c : "";
}

export async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// 무료 한도(하루 neurons)를 다 쓴 오류 — 다른 모델로 넘어가도 같은 한도라 바로 멈춘다
export function isQuotaError(message: string): boolean {
  return /4006|daily free allocation|neurons|quota|rate limit|429/i.test(message);
}
