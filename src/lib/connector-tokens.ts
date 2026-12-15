// 이 파일이 하는 일: 연결 토큰(bq_…) 발급 — Claude 커넥터와 안드로이드 위젯이 같이 쓴다
// 원문은 발급한 쪽에서 한 번만 쓰고, DB(connector_tokens)에는 SHA-256 해시와 끝 4자리만 저장한다
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 새 토큰을 만들어 저장하고 원문을 돌려준다. 실패하면 null */
export async function createConnectorToken(userId: string, label: string): Promise<string | null> {
  const raw = `bq_${base64Url(crypto.getRandomValues(new Uint8Array(32)))}`;
  const { error } = await getSupabaseBrowserClient()
    .from("connector_tokens")
    .insert({ user_id: userId, token_hash: await sha256Hex(raw), token_hint: raw.slice(-4), label });
  return error ? null : raw;
}
