// 이 파일이 하는 일: Google 로그인(OAuth 2.0 + OpenID Connect)으로 "누가 로그인했는지"(이메일)만 확인한다
// Google API 권한은 요청하지 않는다 (scope: openid email). Google 토큰은 저장하지 않는다.

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export class GoogleSignInError extends Error {}

export interface GoogleIdentity {
  /** Google 계정 고유 번호 (이메일이 바뀌어도 그대로) */
  sub: string;
  email: string;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

/** PKCE: 콜백에서 쓸 verifier와 Google에 보낼 challenge(S256) */
export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function googleAuthorizeUrl(options: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set("client_id", options.clientId);
  url.searchParams.set("redirect_uri", options.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email");
  url.searchParams.set("state", options.state);
  url.searchParams.set("code_challenge", options.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  // 여러 Google 계정에 로그인돼 있을 때 어느 계정으로 연결할지 고르게 한다
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

/**
 * Google이 돌려준 code를 토큰으로 바꾸고 ID 토큰에서 로그인한 계정을 꺼낸다.
 * ID 토큰은 Google 토큰 주소에서 HTTPS로 직접 받았으므로 서명 대신 TLS로 발급자를 확인한다
 * (OpenID Connect Core 3.1.3.7). 발급자·대상(aud)·만료·이메일 인증 여부는 직접 확인한다.
 */
export async function exchangeGoogleCode(options: {
  code: string;
  verifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<GoogleIdentity> {
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: options.code,
        code_verifier: options.verifier,
        client_id: options.clientId,
        client_secret: options.clientSecret,
        redirect_uri: options.redirectUri,
      }),
    });
  } catch {
    // 네트워크 오류도 안내 화면으로 보낸다 (오류 원문에는 요청 내용이 섞일 수 있어 남기지 않는다)
    throw new GoogleSignInError("Could not reach the Google token endpoint");
  }
  const raw: unknown = await res.json().catch(() => null);
  // 응답이 JSON null·숫자 등이어도 아래에서 터지지 않게 객체일 때만 쓴다
  const body = (raw && typeof raw === "object" ? raw : {}) as { id_token?: unknown; error?: unknown };
  if (!res.ok || typeof body.id_token !== "string") {
    throw new GoogleSignInError(`Google token exchange failed (${res.status} ${String(body.error ?? "")})`);
  }

  const [, payload] = body.id_token.split(".");
  if (!payload) throw new GoogleSignInError("Malformed Google ID token");
  let claims: Record<string, unknown>;
  try {
    claims = decodeBase64UrlJson(payload);
  } catch {
    throw new GoogleSignInError("Malformed Google ID token");
  }
  if (!claims || typeof claims !== "object") throw new GoogleSignInError("Malformed Google ID token");

  const now = Math.floor(Date.now() / 1000);
  if (!GOOGLE_ISSUERS.has(String(claims.iss))) throw new GoogleSignInError("Unexpected ID token issuer");
  const aud = claims.aud;
  if (aud !== options.clientId && !(Array.isArray(aud) && aud.includes(options.clientId))) {
    throw new GoogleSignInError("ID token was issued to another client");
  }
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new GoogleSignInError("ID token expired");
  if (typeof claims.sub !== "string" || !claims.sub) throw new GoogleSignInError("ID token has no subject");
  if (typeof claims.email !== "string" || claims.email_verified !== true) {
    throw new GoogleSignInError("Google account email is missing or not verified");
  }
  return { sub: claims.sub, email: claims.email };
}
