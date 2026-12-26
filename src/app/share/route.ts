// 이 파일이 하는 일: 휴대폰의 "공유"로 보낸 글 받기 (설치한 앱의 share_target — src/app/manifest.ts, 안드로이드 앱은 strings.xml의 share_target)
// 받은 글은 서버에 남기지 않는다. 글을 담은 작은 화면을 돌려주면, 그 화면이 이 기기에 적어 두고 첫 화면으로 넘어간다
//   (주소 뒤에 붙여 넘기면 방문 기록·서버 로그에 글이 남아서 이렇게 한다)
// 로그인 쿠키를 보지 않는다 → 미들웨어의 BYPASS_PATHS에 들어 있다. 다른 사이트가 이 주소로 글을 보내도
//   입력창에 글이 들어갈 뿐 저장은 되지 않는다
import { SHARED_KEY, SHARED_MAX_CHARS, SHARED_TAB_KEY, SHARED_USER_KEY, joinShared } from "@/lib/shared-note";

const MAX_BODY_BYTES = SHARED_MAX_CHARS * 12; // 한글 한 글자가 주소용 표기로 9바이트

const goHome = () => new Response(null, { status: 303, headers: { Location: "/" } });

export async function POST(request: Request): Promise<Response> {
  let text = "";
  try {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return page("(공유한 글이 너무 길어서 가져오지 못했어요)");
    const form = await request.formData();
    const field = (name: string) => {
      const value = form.get(name);
      return typeof value === "string" ? value : "";
    };
    text = joinShared({ title: field("title"), text: field("text"), url: field("url") });
  } catch {
    return goHome();
  }
  return text ? page(text) : goHome();
}

/** 글을 이 기기에 적어 두고 첫 화면으로 넘어가는 화면. 적지 못했으면(저장 공간 부족 등) 넘어가지 않고 글을 보여 준다 */
function page(text: string): Response {
  // <script> 안에 넣는 글이라 <, 줄 구분 문자까지 모두 \u 표기로 바꾼다 (글 속 "</script>"가 태그가 되지 않게)
  const literal = JSON.stringify(text).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const nonce = crypto.randomUUID();
  const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Book Quest</title></head>
<body><script nonce="${nonce}">
var text = ${literal};
try {
  var key = ${JSON.stringify(SHARED_KEY)}, list = [];
  try { list = JSON.parse(localStorage.getItem(key)) || []; } catch (e) {}
  if (!Array.isArray(list)) list = [];
  var id = ${JSON.stringify(crypto.randomUUID())}, tab = ${JSON.stringify(SHARED_TAB_KEY)};
  list.push({ id: id, text: text, at: Date.now(), to: localStorage.getItem(${JSON.stringify(SHARED_USER_KEY)}) });
  localStorage.setItem(key, JSON.stringify(list));
  try { sessionStorage.setItem(tab, [sessionStorage.getItem(tab), id].filter(Boolean).join()); } catch (e) {}
  location.replace("/");
} catch (e) {
  var add = function (tag, value) { var el = document.createElement(tag); el.textContent = value; document.body.append(el); return el; };
  add("p", "이 기기에 글을 넣어 두지 못했어요. 저장 공간이 부족할 수 있어요. 아래 글을 복사해 두세요.");
  var box = add("textarea", text);
  box.rows = 12;
  box.cols = 34;
  add("p", "").append(Object.assign(document.createElement("a"), { href: "/", textContent: "Book Quest 열기" }));
}
</script></body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'`,
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const GET = goHome;
