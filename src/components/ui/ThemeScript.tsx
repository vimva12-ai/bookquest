// 이 파일이 하는 일: 다크모드 깜빡임 방지 — <head>에 인라인 스크립트로 주입
// localStorage의 'bq-theme' 값을 읽어 <html>에 .dark 클래스를 즉시 부여하고, 휴대폰 주소창 색도 맞춘다
import { THEME_COLORS } from "@/lib/theme";

export function ThemeScript() {
  const script = `
    (function() {
      try {
        if (localStorage.getItem('bq-theme') !== 'dark') return;
        document.documentElement.classList.add('dark');
        var paint = function() {
          var m = document.querySelector('meta[name="theme-color"]');
          if (m) m.setAttribute('content', '${THEME_COLORS.dark}');
        };
        paint();
        document.addEventListener('DOMContentLoaded', paint);
      } catch(e) {}
    })();
  `;
  // dangerouslySetInnerHTML — 의도적인 인라인 스크립트 (FOUC 방지 외 다른 용도 없음)
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
