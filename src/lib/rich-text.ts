// 이 파일이 하는 일: 메모 본문 속 웹 주소와 체크리스트 줄, 사진만 있는 메모의 본문 처리 (DOM·DB 없음, 순수 함수)
//
// - 웹 주소: http(s):// 또는 www. 로 시작하는 글자를 찾아 누를 수 있는 링크로 나눈다 (다른 종류의 주소는 링크로 만들지 않는다)
// - 체크리스트: 한 줄이 "- [ ] 할 일" / "- [x] 한 일"이면 체크 칸이다. 본문에 글자 그대로 저장하므로 DB 칸이 따로 없다

/** 글 없이 사진만 남긴 메모의 본문 (메모는 본문이 비어 있을 수 없다). 상세에서는 보이지 않는다 */
export const PHOTO_ONLY_TEXT = "사진 메모";
/** 보여 주거나 고칠 본문 — 사진만 남긴 메모면 빈 글 */
export const bodyOf = (note: { content: string; photos?: string[] }) =>
  note.photos?.length && note.content.trim() === PHOTO_ONLY_TEXT ? "" : note.content;

export type LinkPart = { type: "text"; text: string } | { type: "url"; text: string; href: string };

const URL_RE = /(?<![\p{L}\p{N}@./_-])(?:https?:\/\/|www\.)[^\s<>"'`“”‘’「」『』]+/giu;
const CLOSERS: Record<string, string> = { ")": "(", "]": "[", "}": "{", "）": "（", "】": "【", "》": "《", "〉": "〈" };
// 영문·숫자 바로 뒤에 붙여 쓴 조사 ("https://a.com을"). 주소 안의 한글(…/wiki/한국, …/이, ?q=가)은 그대로 둔다
const PARTICLE_RE = /(?<=[A-Za-z0-9])(?:에서|에는|으로|이에요|예요|이고|입니다|을|를|이|가|은|는|에|의|로|와|과|도|랑)$/;

/** 문장 속 주소 끝에 딸려 온 문장부호·짝 없는 닫는 괄호·조사를 뗀다 */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url.at(-1) ?? "";
    let next = url;
    if (/[.,!?;:·…*|]/u.test(last)) next = url.slice(0, -1);
    else if (CLOSERS[last] && url.split(last).length > url.split(CLOSERS[last]).length) next = url.slice(0, -1);
    else next = url.replace(PARTICLE_RE, "");
    if (next === url) return url;
    url = next;
  }
}

export function splitLinks(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    if (!/^https?:\/\/[\p{L}\p{N}]/iu.test(href) || !URL.canParse(href)) continue; // "https://"만 있는 글자 등
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    out.push({ type: "url", text: url, href });
    last = m.index + url.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

// ─── 체크리스트 ───────────────────────────────────────────

// 끝의 \r은 다른 앱에서 보낸 글의 줄바꿈(\r\n)이 남은 것
const CHECK_RE = /^([ \t]*)[-*] \[([ xX])\](?: |(?=\r?$))([^\r]*)\r?$/;

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "check"; line: number; done: boolean; text: string }; // line = 본문의 몇째 줄인지 (0부터)

/** 본문을 체크 줄과 나머지 글 덩어리로 나눈다 */
export function splitChecklist(content: string): ContentBlock[] {
  const out: ContentBlock[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.length) out.push({ type: "text", text: text.join("\n") });
    text = [];
  };
  content.split("\n").forEach((line, i) => {
    const m = CHECK_RE.exec(line);
    if (!m) return void text.push(line);
    flush();
    out.push({ type: "check", line: i, done: m[2] !== " ", text: m[3] });
  });
  flush();
  return out;
}

/** 그 줄의 체크를 켜거나 끈 본문. 그 줄이 체크 줄이 아니면 null (그사이 본문이 바뀐 경우) */
export function setCheck(content: string, line: number, done: boolean): string | null {
  const lines = content.split("\n");
  if (!CHECK_RE.test(lines[line] ?? "")) return null;
  lines[line] = lines[line].replace(/\[[ xX]\]/, done ? "[x]" : "[ ]");
  return lines.join("\n");
}

/** 목록 미리보기·검색·공유 글에 쓰는 모양: "- [ ] 우유" → "☐ 우유", "- [x] 우유" → "☑ 우유" */
export function plainChecks(content: string): string {
  return content.replace(/^([ \t]*)[-*] \[([ xX])\](?: |(?=\r?$))/gm, (_m, indent: string, mark: string) => `${indent}${mark === " " ? "☐" : "☑"} `);
}

export interface TextEdit {
  value: string;
  caret: number;
}

/** "체크" 버튼: 커서가 있는 줄(여러 줄을 골랐으면 그 줄들)을 체크 줄로 바꾼다. 이미 모두 체크 줄이면 보통 글로 되돌린다 */
export function toggleChecklist(value: string, from: number, to: number): TextEdit {
  const start = value.lastIndexOf("\n", from - 1) + 1;
  // 줄바꿈까지 끌어 골랐으면(끝이 다음 줄 첫머리) 다음 줄은 넣지 않는다
  if (to > from && value[to - 1] === "\n") to--;
  const endAt = value.indexOf("\n", Math.max(from, to));
  const end = endAt < 0 ? value.length : endAt;
  const lines = value.slice(start, end).split("\n");
  const targets = lines.length > 1 ? lines.filter((l) => l.trim()) : lines;
  const off = targets.every((l) => CHECK_RE.test(l));
  const next = lines
    .map((l) => {
      if (off) return l.replace(CHECK_RE, "$1$3");
      if (CHECK_RE.test(l) || (lines.length > 1 && !l.trim())) return l;
      return l.replace(/^([ \t]*)/, "$1- [ ] ");
    })
    .join("\n");
  return { value: value.slice(0, start) + next + value.slice(end), caret: Math.max(start, to + next.length - (end - start)) };
}

/**
 * 체크 줄에서 줄을 바꾸면 다음 줄도 체크 줄로 시작하고, 빈 체크 줄에서 줄을 바꾸면 목록을 끝낸다.
 * 키보드 이벤트가 아니라 "줄바꿈 하나가 늘어난 값"으로 본다 — 휴대폰 자판은 Enter를 알려 주지 않는 것이 많다
 * @returns 바꿀 것이 없으면 null
 */
export function continueChecklist(prev: string, next: string, caret: number): TextEdit | null {
  const grew = next.length - prev.length;
  if (grew < 1 || grew > 2 || next[caret - 1] !== "\n" || next.split("\n").length !== prev.split("\n").length + 1) return null;
  const start = next.lastIndexOf("\n", caret - 2) + 1;
  const m = CHECK_RE.exec(next.slice(start, caret - 1));
  if (!m) return null;
  if (!m[3].trim()) return { value: next.slice(0, start) + next.slice(caret), caret: start };
  const mark = `${m[1]}- [ ] `;
  return { value: next.slice(0, caret) + mark + next.slice(caret), caret: caret + mark.length };
}
