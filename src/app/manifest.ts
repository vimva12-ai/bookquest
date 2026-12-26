// 이 파일이 하는 일: 웹 앱 매니페스트(/manifest.webmanifest) — 홈 화면 설치·안드로이드 앱(TWA) 아이콘과 이름
// 아이콘은 scripts/build-app-icons.py로 만든다.
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Book Quest — RPG 독서 기록",
    short_name: "Book Quest",
    description: "읽은 책과 남긴 생각을 하루의 흐름으로 보고, 읽을수록 캐릭터가 성장하는 독서 기록 앱",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "ko",
    background_color: "#f5f5f2",
    theme_color: "#f5f5f2",
    // 휴대폰의 "공유" 목록에 앱을 띄운다 (홈 화면에 설치한 크롬 앱. 안드로이드 APK는 strings.xml의 share_target이 따로 있다)
    share_target: {
      action: "/share",
      method: "POST",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
