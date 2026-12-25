// 이 파일이 하는 일: "오늘" 날짜(로컬 YYYY-MM-DD)를 돌려주는 훅 — 자정이 지나거나 앱으로 돌아오면 새 날짜로 바뀐다
// - serverToday: 서버가 첫 화면을 그릴 때 쓴 날짜(AppShell이 page.tsx에서 받는다).
//   브라우저가 서버가 그린 화면을 이어받는 순간(hydration)에는 서버와 같은 값을 쓰고, 그 직후 브라우저의 실제 오늘로 바뀐다.
//   서버(UTC)와 브라우저(한국 시간)의 날짜가 달라도 "서버와 화면이 다르다"는 React 오류(#418)가 나지 않는다.
// - 서버에서 그려지지 않는 화면(기록 탭 등)은 인자 없이 쓴다.
"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_TIME_ZONE, localDateOfInstant, todayInTimeZone, toLocalDateStr } from "@/lib/date";

function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 다음 자정(5초 뒤)에 알리고, 그다음 자정을 다시 예약한다
  const arm = () => {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    timer = setTimeout(() => {
      onChange();
      arm();
    }, nextMidnight.getTime() - now.getTime());
  };
  arm();
  // 앱을 오래 열어 두었다 돌아온 경우 (타이머가 밀렸을 수 있다)
  document.addEventListener("visibilitychange", onChange);
  window.addEventListener("focus", onChange);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onChange);
    window.removeEventListener("focus", onChange);
  };
}

const getToday = () => toLocalDateStr(); // 같은 날이면 같은 글자라 React가 다시 그리지 않는다

const never = () => () => {};
const seoulDateOf = (value: string) => todayInTimeZone(DEFAULT_TIME_ZONE, new Date(value)) ?? localDateOfInstant(value);

/**
 * 시각(created_at 등)을 날짜로 바꾸는 함수를 돌려준다 — 서버에서 그려지는 첫 화면용.
 * 화면을 이어받는 순간에는 서버와 같은 한국 날짜를, 그 직후에는 기기 시간대의 날짜를 쓴다 (해외에서도 #418 오류가 나지 않게)
 */
export function useDateOfInstant(): (value: string) => string {
  const ready = useSyncExternalStore(never, () => true, () => false);
  return ready ? localDateOfInstant : seoulDateOf;
}

export function useToday(serverToday?: string): string {
  return useSyncExternalStore(subscribe, getToday, () => serverToday ?? getToday());
}
