// 이 파일이 하는 일: Cloudflare Workers AI 공용 헬퍼 (서버 Route Handler 전용 — 자동 태그·주간 회고·메모 요약)
// - AI: wrangler.jsonc의 "ai" 바인딩(env.AI). 무료 한도(계정 전체 하루 10,000 neurons, 한국 시간 오전 9시 초기화) 안에서 쓴다.
//   무료 요금제라 한도를 넘기면 호출이 실패할 뿐 요금이 나가지 않는다.
// - 로컬 `next dev`에는 바인딩이 없어서 getAi()가 null → 각 라우트가 503을 돌려준다.
// - 같은 계정의 AI 호출은 줄을 서므로 동시에 여러 개 부르지 말고 하나씩, 시간 제한을 두고 부른다.
import { getCloudflareContext } from "@opennextjs/cloudflare";

// 앞 모델이 실패하면(시간 초과·형식 오류) 다음 모델. 무료 한도 오류면 다음 모델도 같은 한도라 바로 멈춘다
export const AI_MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"];

// 그림을 읽을 수 있는 모델 (사진에서 글 가져오기 — /api/notes/photo-text).
// AI_MODELS의 두 번째(Llama 3.3)는 글만 읽는 모델이라, 그림 호출은 이 모델 하나만 쓰고 다음 모델로 넘어가지 않는다.
// 2026-12-23 시험: Llama 4 Scout·Mistral Small 3.1은 한글 책 사진을 더 부정확하게 읽었다.
export const VISION_MODEL = AI_MODELS[0];

export type AiBinding = { run: (model: string, input: unknown) => Promise<unknown> };

// 그림은 OpenAI 방식의 content 배열로 보낸다: [{ type: "text", … }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,…" } }]
export type ChatContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type ChatMessage = { role: "system" | "user"; content: string | ChatContentPart[] };

// ai.run에 넘길 입력을 모델에 맞게 만든다.
// Gemma 4는 "생각하기"(추론)가 기본으로 켜져 있다 (Cloudflare 모델 문서: chat_template_kwargs.enable_thinking 기본값 true).
// 운영 로그에서 Gemma가 3~17초 걸린 뒤 쓸 수 있는 답을 거의 못 내(태그 27번 중 25번 이상, 회고 1번 중 1번) 다음 모델로 넘어갔다.
// 원인은 "max_tokens를 생각하는 데 다 써서 답(content)이 빈다"로 추정한다 — 확정은 아니고,
// 답이 비면 남는 responseMeta 로그(finish·reasoning_tokens)로 확인할 수 있다.
// 그래서 Gemma 4에만 생각하기를 끄는 값을 넣는다 (다른 모델은 이 값을 모르므로 넣지 않는다).
export function chatInput(model: string, messages: ChatMessage[], maxTokens: number, temperature: number) {
  const base = { messages, max_tokens: maxTokens, temperature };
  if (model.startsWith("@cf/google/gemma-4")) {
    return { ...base, chat_template_kwargs: { enable_thinking: false } };
  }
  return base;
}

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

// 답이 끝난 이유 ("stop" = 다 씀, "length" = max_tokens에 걸려 잘림). 모르면 null
export function finishReason(out: unknown): string | null {
  const finish = (out as { choices?: { finish_reason?: unknown }[] } | null)?.choices?.[0]?.finish_reason;
  return typeof finish === "string" ? finish : null;
}

// 답이 비었을 때 원인을 로그로 남기기 위한 요약 (본문은 넣지 않는다 — 글자 수와 끝난 이유, 생각에 쓴 토큰 수만)
export function responseMeta(out: unknown): string {
  const o = out as {
    choices?: { finish_reason?: unknown }[];
    usage?: { completion_tokens?: unknown; completion_tokens_details?: { reasoning_tokens?: unknown } };
  } | null;
  const parts = [`chars=${responseText(out).length}`];
  const finish = o?.choices?.[0]?.finish_reason;
  if (typeof finish === "string") parts.push(`finish=${finish}`);
  const completion = o?.usage?.completion_tokens;
  if (typeof completion === "number") parts.push(`out_tokens=${completion}`);
  const reasoning = o?.usage?.completion_tokens_details?.reasoning_tokens;
  if (typeof reasoning === "number") parts.push(`reasoning_tokens=${reasoning}`);
  return parts.join(" ");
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
