// 이 파일이 하는 일: 메모 화면의 짧은 알림 — 어느 창이 열려 있어도 그 위에 보이게 body 바로 아래에 그린다
"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Toast } from "@/components/ui/kit";

export function NoteToast({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(<Toast z={90}>{children}</Toast>, document.body);
}
