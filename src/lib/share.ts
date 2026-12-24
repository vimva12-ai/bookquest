// 이 파일이 하는 일: 글을 휴대폰 공유 창으로 보내기. 공유 창이 없거나 막히면 클립보드에 복사한다
// 버튼을 누른 핸들러에서 바로 불러야 한다 (브라우저는 사용자가 누른 직후에만 공유 창을 열어 준다)

/** closed: 공유 창을 그냥 닫았거나 이미 열려 있음 → 복사하지 않고 안내도 띄우지 않는다 */
export type ShareResult = "shared" | "closed" | "copied" | "failed";

export async function shareText(text: string): Promise<ShareResult> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && (e.name === "AbortError" || e.name === "InvalidStateError")) return "closed";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
