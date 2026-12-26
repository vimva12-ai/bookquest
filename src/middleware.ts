// 이 파일이 하는 일: 모든 요청에서 Supabase 세션 쿠키를 갱신하고,
//   로그인 안 된 사용자가 보호 페이지에 접근하면 /login으로 리다이렉트
//
// ⚠ Next.js 16에서 `middleware` 파일명은 deprecated(→ `proxy`)지만 의도적으로 유지한다.
//   `proxy.ts`는 Node.js 런타임 고정이고, @opennextjs/cloudflare는 Node.js 미들웨어를
//   "experimental, not officially maintained"로 취급한다. 이 파일(Edge 런타임)은 OpenNext가
//   공식 지원하는 경로다. OpenNext가 Node.js 미들웨어를 정식 지원하면 그때
//   `npx @next/codemod@latest middleware-to-proxy .`로 전환할 것.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getClaimsSafe } from "@/lib/supabase/claims";

// 로그인 없이도 접근 가능한 경로
const PUBLIC_PATHS = ["/login", "/auth/callback"];

// 로그인 쿠키 없이 호출되는 경로 — 세션 갱신·리다이렉트를 건너뛴다
// /api/mcp: Claude 커넥터(토큰 인증은 route에서), /.well-known: 커넥터 클라이언트의 탐색 요청이 /login HTML로 리다이렉트되지 않게
const BYPASS_PATHS = ["/api/mcp", "/.well-known/"];
// 휴대폰 공유로 온 글(POST). 여기서 /login으로 보내면 글이 사라진다 — 받은 글은 화면이 적어 두고 로그인한 뒤에 쓴다
const SHARE_PATH = "/share";

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === SHARE_PATH || BYPASS_PATHS.some((p) => request.nextUrl.pathname.startsWith(p))) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  let cookiesUpdated = false; // ⏱ 시간 기록용: 이번 요청에서 세션 쿠키를 새로 썼는지(토큰 갱신 또는 삭제)

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesUpdated = true;
          // 요청 쿠키 업데이트
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          // 응답 쿠키 업데이트 (브라우저 → 갱신된 세션 전달)
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // 세션 갱신 (만료 토큰 자동 리프레시) + 로그인 확인
  // getClaims()는 토큰 서명을 Supabase 공개키(ES256, 10분 캐시)로 직접 검증한다.
  // getUser()는 매 요청 Supabase Auth 서버에 한 번 다녀와서 운영에서 요청마다 약 0.16초가 더 걸렸다.
  // getClaimsSafe: 만료된 토큰에서 getClaims()가 예외를 던지는 경우도 "로그인 안 됨"으로 처리 (lib/supabase/claims.ts)
  const claimsStartedAt = Date.now();
  const isLoggedIn = !!(await getClaimsSafe(supabase.auth));

  const pathname = request.nextUrl.pathname;
  // ⏱ 첫 화면(/)만 로그인 확인 시간을 한 줄 남긴다 (시간·갱신 여부만, 사용자 정보 없음)
  if (pathname === "/") {
    console.log(
      "[perf mw] " +
        JSON.stringify({ claimsMs: Date.now() - claimsStartedAt, cookiesUpdated, loggedIn: isLoggedIn })
    );
  }
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));

  // 리다이렉트할 때도 방금 갱신(또는 삭제)한 세션 쿠키를 같이 보낸다.
  // 새 응답 객체를 만들면 쿠키가 빠져서, 브라우저가 이미 쓴 갱신 토큰을 다시 보내게 된다.
  const redirectTo = (path: string) => {
    const redirect = NextResponse.redirect(new URL(path, request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  };

  // 로그인 안 됨 + 보호 페이지 → /login 리다이렉트
  if (!isLoggedIn && !isPublic) {
    return redirectTo("/login");
  }

  // 이미 로그인됨 + /login 접근 → / 리다이렉트
  if (isLoggedIn && pathname === "/login") {
    return redirectTo("/");
  }

  return response;
}

// 미들웨어 적용 범위 — API 내부 라우트와 정적 파일은 제외
// manifest.webmanifest: 브라우저가 쿠키 없이 받아 가므로 /login으로 리다이렉트되면 설치·앱 아이콘이 깨진다
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
