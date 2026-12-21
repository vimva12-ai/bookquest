// 이 Worker가 쓰는 환경값 타입
// - OAUTH_KV, MCP_RESOURCE: wrangler.jsonc → `npx wrangler types`가 만든 worker-configuration.d.ts에 들어 있다
// - 나머지 문자열: `npx wrangler secret put <이름>`으로 넣는 비밀값 (코드·git에 남기지 않음)
// - OAUTH_PROVIDER: workers-oauth-provider가 /authorize 처리기(defaultHandler)에 넣어 주는 도우미
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

declare global {
  namespace Cloudflare {
    interface Env {
      /** Google Cloud 콘솔에서 만든 OAuth 클라이언트 ID (웹 애플리케이션) */
      GOOGLE_CLIENT_ID: string;
      /** 위 클라이언트의 보안 비밀번호 */
      GOOGLE_CLIENT_SECRET: string;
      /** 연결을 허용할 Google 계정 이메일 — Book Quest에 로그인하는 그 계정 */
      ALLOWED_EMAIL: string;
      /** Book Quest 노트 탭에서 만든 연결 토큰(bq_…) — 이 토큰의 주인 계정 메모장에 저장된다 */
      BOOKQUEST_CONNECTOR_TOKEN: string;
      /** Book Quest 앱의 NEXT_PUBLIC_SUPABASE_URL과 같은 값 */
      SUPABASE_URL: string;
      /** Book Quest 앱의 NEXT_PUBLIC_SUPABASE_ANON_KEY와 같은 값 */
      SUPABASE_ANON_KEY: string;

      OAUTH_PROVIDER: OAuthHelpers;
    }
  }
  interface Env extends Cloudflare.Env {}
}

export {};
