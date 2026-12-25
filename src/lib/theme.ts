// 이 파일이 하는 일: 밝은/어두운 화면 바꾸기 — <html>의 .dark와 주소창 색, localStorage('bq-theme')를 함께 바꾼다
export const THEME_COLORS = { light: "#f5f5f2", dark: "#171817" } as const;

export function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? THEME_COLORS.dark : THEME_COLORS.light);
  try {
    localStorage.setItem("bq-theme", dark ? "dark" : "light");
  } catch {
    // 저장이 막힌 브라우저 — 이번에만 적용된다
  }
}
