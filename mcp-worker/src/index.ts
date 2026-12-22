// Book Quest 메모 커넥터 — 원격 MCP 서버 (Cloudflare Worker, Streamable HTTP)
//
// /mcp                         MCP 엔드포인트 (OAuth 토큰 필요) — 도구: add_memo, move_memo_to_book, list_recent_memos
// /authorize, /callback        연결 확인 화면 + Google 로그인 (auth.ts)
// /oauth/token, /oauth/register, /.well-known/*   workers-oauth-provider가 자동 처리
//
// 운영 앱(bookquest Worker)과 따로 배포한다. 앱 빌드·배포에 영향을 주지 않기 위해서다.
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { authHandler } from "./auth";
import { createServer } from "./mcp";
import { isAllowedEmail, type Props } from "./props";

const DAY = 24 * 60 * 60;

const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: {
    fetch(request: Request, env: Env, ctx: ExecutionContext) {
      // ctx.props = 연결 완료 때 저장한 Props (auth.ts). 연결 뒤 ALLOWED_EMAIL을 바꾸면 예전 계정의 토큰은 바로 막힌다
      const props = ctx.props as Partial<Props> | undefined;
      if (!isAllowedEmail(props?.email, env.ALLOWED_EMAIL)) {
        return new Response(JSON.stringify({ error: "forbidden", error_description: "This Google account is not allowed" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        });
      }
      return mcpHandler(request, env, ctx);
    },
  },
  defaultHandler: authHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  // 발급하는 토큰이 이 주소(MCP_RESOURCE)에만 쓰이도록 묶는다
  resourceMetadata: { resource: env.MCP_RESOURCE, resource_name: "Book Quest 메모" },
  // 접근 토큰 1시간(기본값). 연결은 30일 동안 한 번도 안 쓰면 만료되고, 쓰는 동안은 계속 유지된다
  refreshTokenTTL: 30 * DAY,
  refreshTokenIdleTTL: 30 * DAY,
});
