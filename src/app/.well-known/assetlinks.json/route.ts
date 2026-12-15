// 이 파일이 하는 일: 안드로이드 앱(TWA)이 이 사이트를 주소창 없이 띄울 수 있게 하는 Digital Asset Links 파일
// 패키지 이름·지문은 src/lib/android-app.ts. 미들웨어 BYPASS_PATHS의 "/.well-known/" 덕분에 로그인 없이 받을 수 있다.
import { ANDROID_PACKAGE, ANDROID_SHA256_CERT_FINGERPRINTS } from "@/lib/android-app";

export function GET() {
  return Response.json(
    [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: ANDROID_PACKAGE,
          sha256_cert_fingerprints: ANDROID_SHA256_CERT_FINGERPRINTS,
        },
      },
    ],
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
