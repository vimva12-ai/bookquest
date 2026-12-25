// 이 파일이 하는 일: 전체 앱을 감싸는 루트 레이아웃 — 글꼴·다크모드 초기화 포함
import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_KR } from "next/font/google";
import "./globals.css";
import { ThemeScript } from "@/components/ui/ThemeScript";

// 글꼴 파일은 빌드할 때 받아 우리 주소에서 보낸다 (구글에 접속하지 않음). 한글은 글자 묶음별로 나뉘어 있어
// 화면에 나온 글자가 든 묶음만 받는다. 굵기는 두 가지만 쓴다 — 늘리면 CSS가 굵기마다 약 13KB(gzip)씩 커진다
const plex = IBM_Plex_Sans_KR({
  weight: ["400", "600"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plex",
});

export const metadata: Metadata = {
  title: "Book Quest — RPG 독서 기록",
  description: "읽은 책과 남긴 생각을 하루의 흐름으로 보고, 읽을수록 캐릭터가 성장하는 독서 기록 앱",
  applicationName: "Book Quest",
  // 아이콘은 src/app/favicon.ico·apple-icon.png·manifest.ts (scripts/build-app-icons.py로 생성)
  appleWebApp: { title: "Book Quest" },
};

// 손가락으로 확대할 수 있게 둔다 (예전에는 막혀 있었다).
// 입력할 때 저절로 확대되지 않게 입력칸 글자는 16px 이상으로 쓴다
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f5f2", // 어두운 화면이면 ThemeScript·설정이 바꾼다
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" className={plex.variable} suppressHydrationWarning>
      <head>
        {/* 다크모드 깜빡임 방지 — 페이지 로드 전에 실행 */}
        <ThemeScript />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
