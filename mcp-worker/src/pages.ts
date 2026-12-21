// 이 파일이 하는 일: 연결 확인(동의) 화면과 안내·오류 화면 HTML
// 앱 이름·주소 등은 연결을 요청한 앱이 마음대로 정할 수 있으므로 화면에 넣기 전에 모두 escape한다.
import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; --bg: #F5F2ED; --card: #FFFFFF; --text: #2B2B2B; --muted: #6B6B6B; --point: #3D5A3E; --warn-bg: #FFF4E0; --warn: #8A5A00; --line: #E4DED4; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #1A1F1A; --card: #242B24; --text: #ECE8E1; --muted: #A8A39A; --point: #6BA368; --warn-bg: #3A2F1A; --warn: #F0C36B; --line: #354035; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; background: var(--bg); color: var(--text); font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; }
  main { width: 100%; max-width: 440px; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 28px 24px; }
  h1 { font-size: 20px; margin: 0 0 16px; }
  p { margin: 0 0 12px; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  .muted { color: var(--muted); font-size: 14px; }
  .warn { background: var(--warn-bg); color: var(--warn); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
  .host { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px; word-break: break-all; }
  .buttons { display: flex; gap: 8px; margin-top: 20px; }
  button { flex: 1; font: inherit; font-weight: 600; padding: 12px; border-radius: 10px; border: 1px solid var(--line); cursor: pointer; }
  .allow { background: var(--point); border-color: var(--point); color: #fff; }
  .deny { background: transparent; color: var(--text); }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

export function consentPage(details: ConsentDescription, handle: string): string {
  const name = escapeHtml(details.clientName);
  const origin = details.clientDomain
    ? `<p class="muted">앱 제공 도메인: <strong class="host">${escapeHtml(details.clientDomain)}</strong></p>`
    : `<p class="muted">이 앱 이름은 앱이 스스로 등록한 이름이라 확인된 이름이 아니에요.</p>`;
  const loopback = details.redirectIsLoopback
    ? `<p class="warn">연결 정보가 <strong>내 컴퓨터에서 실행 중인 프로그램</strong>(예: MCP Inspector)으로 전달돼요. 방금 직접 연결을 시작했을 때만 허용하세요.</p>`
    : "";
  return layout(
    "Book Quest 메모장 연결",
    `<h1>📚 Book Quest 메모장 연결</h1>
<p><strong>${name}</strong> 앱이 내 Book Quest 메모장을 쓰려고 해요.</p>
<ul>
  <li>할 수 있는 일: 새 메모 추가, 최근 메모 보기</li>
  <li>할 수 없는 일: 메모 수정·삭제, 독서 기록·캐릭터 변경</li>
</ul>
${origin}
<p class="muted">연결 정보를 받을 곳: <strong class="host">${escapeHtml(details.redirectHost)}</strong></p>
${loopback}
<p class="muted">허용을 누르면 Google 로그인으로 넘어가요. Book Quest에서 쓰는 Google 계정만 연결할 수 있어요.</p>
<form method="post" action="/authorize">
  <input type="hidden" name="handle" value="${escapeHtml(handle)}">
  <div class="buttons">
    <button class="deny" type="submit" name="decision" value="deny">거부</button>
    <button class="allow" type="submit" name="decision" value="approve">허용</button>
  </div>
</form>`
  );
}

export function messagePage(title: string, paragraphs: string[]): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1>${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}`);
}

export function homePage(resource: string): string {
  return layout(
    "Book Quest 메모 커넥터",
    `<h1>📚 Book Quest 메모 커넥터</h1>
<p>Claude에서 "북앱에 메모해줘"라고 하면 Book Quest 메모장에 메모를 저장하는 원격 MCP 서버예요.</p>
<p class="muted">Claude → 설정 → 커넥터 → 커스텀 커넥터 추가에 아래 주소를 넣으세요.</p>
<p><code>${escapeHtml(resource)}</code></p>`
  );
}

export function htmlResponse(html: string, status = 200, headers = new Headers()): Response {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  return new Response(html, { status, headers });
}
