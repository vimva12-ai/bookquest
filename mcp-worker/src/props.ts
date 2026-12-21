// 이 파일이 하는 일: 연결된 사용자 정보(props)와 허용 계정 확인
// props는 연결이 끝날 때 토큰에 묶여 KV에 암호화 저장되고, /mcp 요청마다 다시 꺼내진다.

export interface Props extends Record<string, unknown> {
  email: string;
  sub: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** 로그인한 Google 이메일이 ALLOWED_EMAIL과 같은지 (대소문자·앞뒤 공백 무시). 설정이 비어 있으면 아무도 허용하지 않는다 */
export function isAllowedEmail(email: unknown, allowed: string | undefined): boolean {
  if (typeof email !== "string" || !email.trim() || !allowed?.trim()) return false;
  return normalizeEmail(email) === normalizeEmail(allowed);
}

/** 로그용: "someone@gmail.com" → "so***@gmail.com" */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}
