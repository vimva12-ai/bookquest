// 이 파일이 하는 일: 커넥터 연결 과정(OAuth) 화면 — /authorize(연결 확인), /callback(Google 로그인 결과)
//
// 흐름: Claude가 /authorize로 보냄 → 연결 확인 화면에서 "허용" → Google 로그인
//      → /callback에서 로그인한 Google 이메일이 ALLOWED_EMAIL과 같을 때만 연결 완료, 다르면 거부
//
// "허용" 화면을 먼저 보여 주는 이유: 누구나 자기 앱을 이 서버에 등록할 수 있으므로, Google 로그인만으로
// 연결을 끝내면 낯선 앱이 내 Google 로그인 상태에 올라타 토큰을 받아 갈 수 있다(confused deputy).
// 화면·쿠키·state 처리는 workers-oauth-provider의 도우미(beginConsent/approveConsent/beginUpstream/finishUpstream)가 맡는다.
import { AuthorizationError, authorizationErrorRedirect, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { createPkcePair, exchangeGoogleCode, GoogleSignInError, googleAuthorizeUrl } from "./google";
import { consentPage, homePage, htmlResponse, messagePage } from "./pages";
import { isAllowedEmail, maskEmail, type Props } from "./props";

function callbackUrl(request: Request): string {
  return new URL("/callback", request.url).toString();
}

function missingSecrets(env: Env): string[] {
  const required = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ALLOWED_EMAIL"] as const;
  return required.filter((key) => !env[key]);
}

// GET /authorize — 연결 확인 화면
async function showConsent(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(authRequest); // 먼저 호출: 실패하면 KV에 아무것도 남지 않는다
  const consent = await oauth.beginConsent(authRequest);
  return htmlResponse(consentPage(details, consent.handle), 200, consent.headers);
}

// POST /authorize — 허용/거부
async function handleConsent(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return htmlResponse(
      messagePage("연결을 계속할 수 없어요", [
        "허용/거부 요청을 읽지 못했어요.",
        "Claude에서 연결을 처음부터 다시 시작해 주세요.",
      ]),
      400
    );
  }
  const handle = String(form.get("handle") ?? "");

  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }

  const missing = missingSecrets(env);
  if (missing.length > 0) {
    console.error("[auth] missing secrets", missing.join(", "));
    return htmlResponse(
      messagePage("커넥터 설정이 아직 끝나지 않았어요", [
        `서버에 비밀값이 빠져 있어요: ${missing.join(", ")}`,
        "README의 비밀값 넣기 단계를 마친 뒤 다시 연결해 주세요.",
      ]),
      500
    );
  }

  const approved = await oauth.approveConsent(request, handle);
  const { verifier, challenge } = await createPkcePair();
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { verifier }, // 콜백에서 돌려받는다 (Google에는 보내지 않음)
    headers: approved.headers,
  });
  headers.set(
    "Location",
    googleAuthorizeUrl({
      clientId: env.GOOGLE_CLIENT_ID,
      redirectUri: callbackUrl(request),
      state,
      codeChallenge: challenge,
    })
  );
  return new Response(null, { status: 302, headers });
}

// GET /callback — Google 로그인 결과 확인 후 연결 완료
async function handleCallback(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  // state가 이 브라우저에서 시작한 연결인지 확인하고, 원래 연결 요청을 되찾는다 (한 번만 쓸 수 있음)
  const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string }>(request);

  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  if (params.get("error") || !code) {
    headers.set("Location", authorizationErrorRedirect(original, "access_denied", "Google sign-in was cancelled"));
    return new Response(null, { status: 302, headers });
  }

  let identity;
  try {
    identity = await exchangeGoogleCode({
      code,
      verifier: data.verifier,
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: callbackUrl(request),
    });
  } catch (error) {
    if (!(error instanceof GoogleSignInError)) throw error;
    console.error("[auth] google sign-in failed", error.message);
    return htmlResponse(
      messagePage("Google 로그인을 확인하지 못했어요", [
        "잠시 뒤 Claude에서 다시 연결해 주세요.",
        "계속 실패하면 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 비밀값과 Google 콘솔의 리디렉션 URI를 확인해 주세요.",
      ]),
      502,
      headers
    );
  }

  if (!isAllowedEmail(identity.email, env.ALLOWED_EMAIL)) {
    console.warn("[auth] rejected Google account", maskEmail(identity.email));
    return htmlResponse(
      messagePage("이 Google 계정은 연결할 수 없어요", [
        `로그인한 계정: ${identity.email}`,
        "Book Quest 메모 커넥터는 Book Quest에서 쓰는 Google 계정 하나만 연결할 수 있어요.",
        "이 창을 닫고 Claude에서 다시 연결한 뒤, Google 계정 선택 화면에서 Book Quest 계정을 골라 주세요.",
      ]),
      403,
      headers
    );
  }

  const props: Props = { email: identity.email, sub: identity.sub };
  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: identity.sub,
    metadata: { label: "Book Quest memo connector" },
    scope: original.scope,
    props,
  });
  headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers });
}

export const authHandler: ExportedHandler<Env> = {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/authorize" && request.method === "GET") return await showConsent(request, env);
      if (pathname === "/authorize" && request.method === "POST") return await handleConsent(request, env);
      if (pathname === "/callback" && request.method === "GET") return await handleCallback(request, env);
      if (pathname === "/" && request.method === "GET") return htmlResponse(homePage(env.MCP_RESOURCE));
      return new Response("Not found", { status: 404 });
    } catch (error) {
      // 클라이언트와 리디렉션 주소가 확인된 오류만 클라이언트로 돌려보내고, 나머지는 이 화면에 보여 준다
      if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
      if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
        const detail = error instanceof AuthorizationError ? error.description : "앱 정보를 확인하지 못했어요.";
        return htmlResponse(
          messagePage("연결을 계속할 수 없어요", [
            detail,
            "화면이 만료됐거나 다른 브라우저에서 열렸을 수 있어요. Claude에서 연결을 처음부터 다시 시작해 주세요.",
          ]),
          400
        );
      }
      throw error;
    }
  },
};
