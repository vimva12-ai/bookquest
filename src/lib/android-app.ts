// 이 파일이 하는 일: 안드로이드 앱(TWA, 저장소의 android/ 폴더)과 웹이 함께 쓰는 값
// 패키지 이름을 바꾸면 android/app/build.gradle의 applicationId와 assetlinks 지문도 같이 맞춰야 한다.

export const ANDROID_PACKAGE = "com.bookquest.app";

/** 앱 서명 키(~/.android/bookquest/bookquest-release.jks)의 SHA-256 지문 */
export const ANDROID_SHA256_CERT_FINGERPRINTS = [
  "AC:DE:59:06:F8:97:1E:82:DB:62:1B:74:7C:DF:21:AA:A2:64:44:5F:23:3E:2D:46:B6:3F:53:4F:4C:5C:35:1C",
];

/** 위젯이 이 주소(?widget-connect=1)로 앱을 열면 위젯 연결 창이 뜬다 */
export const WIDGET_CONNECT_PARAM = "widget-connect";

/** 토큰을 안드로이드 앱의 위젯 설정 화면으로 넘기는 intent 주소 (Chrome이 앱을 직접 연다) */
export function widgetSetupIntentUrl(token: string): string {
  return `intent://widget-setup?token=${encodeURIComponent(token)}#Intent;scheme=bookquest;package=${ANDROID_PACKAGE};end`;
}
