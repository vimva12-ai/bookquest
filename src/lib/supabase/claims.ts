// 이 파일이 하는 일: 로그인 확인(getClaims)을 "예외 없이" 감싼다 — 미들웨어와 page.tsx에서 같이 쓴다.
//
// supabase.auth.getClaims()는 대부분의 실패(잘못된 서명·갱신 실패 등)를 { error }로 돌려주지만,
// 토큰의 exp가 없거나 이미 지났으면 AuthError가 아닌 일반 Error를 그대로 던진다
// (@supabase/auth-js의 validateExp). 쿠키의 expires_at과 토큰 exp가 어긋난 세션이면
// 이 예외 때문에 /login까지 포함한 모든 페이지가 500으로 죽어 다시 로그인할 수도 없게 된다.
// 그래서 예외는 "로그인 안 됨"으로 취급한다 — 다시 로그인하면 새 쿠키로 덮인다.
import type { SupabaseClient } from "@supabase/supabase-js";

type Auth = SupabaseClient["auth"];
export type VerifiedClaims = NonNullable<Awaited<ReturnType<Auth["getClaims"]>>["data"]>["claims"];

export async function getClaimsSafe(auth: Auth): Promise<VerifiedClaims | null> {
  try {
    const { data } = await auth.getClaims();
    return data?.claims?.sub ? data.claims : null;
  } catch (error) {
    console.warn("[auth] getClaims threw, treating as logged out:", error instanceof Error ? error.message : error);
    return null;
  }
}
