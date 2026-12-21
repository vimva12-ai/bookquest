// 이 파일이 하는 일: "오늘" 날짜(로컬 YYYY-MM-DD)를 돌려주는 훅 — 자정이 지나거나 앱으로 돌아오면 새 날짜로 바뀐다
"use client";

import { useEffect, useState } from "react";
import { toLocalDateStr } from "@/lib/date";

export function useToday(): string {
  const [today, setToday] = useState(() => toLocalDateStr());
  useEffect(() => {
    const update = () => setToday(toLocalDateStr()); // 같은 값이면 React가 다시 그리지 않는다
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const timer = setTimeout(update, nextMidnight.getTime() - now.getTime());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [today]);
  return today;
}
