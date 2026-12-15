// 이 파일이 하는 일: 안드로이드 홈 화면 위젯 연결 창
// 위젯을 처음 누르면 앱이 /?widget-connect=1 로 열리고 이 창이 뜬다.
// "연결하기" → 위젯 전용 토큰 발급 → intent 주소로 앱의 위젯 설정 화면에 토큰을 넘긴다 (토큰은 화면에 보이지 않음)
"use client";

import { useState } from "react";
import { createConnectorToken } from "@/lib/connector-tokens";
import { widgetSetupIntentUrl } from "@/lib/android-app";

interface Props {
  userId: string;
  onClose: () => void;
}

export function WidgetConnectModal({ userId, onClose }: Props) {
  const [state, setState] = useState<"idle" | "working" | "sent" | "error">("idle");

  async function handleConnect() {
    setState("working");
    const token = await createConnectorToken(userId, "Android 위젯");
    if (!token) {
      setState("error");
      return;
    }
    setState("sent");
    window.location.href = widgetSetupIntentUrl(token);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white dark:bg-[#242B24] rounded-2xl shadow-xl w-full max-w-sm p-5 flex flex-col gap-3 text-center">
        <p className="text-3xl">📱</p>
        <h2 className="text-base font-bold text-gray-800 dark:text-gray-100">홈 화면 위젯 연결</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
          위젯이 읽는 중인 책을 보여 주려면 이 계정과 연결해야 해요.
          <br />
          연결용 토큰은 노트 탭 → 🤖 Claude 연결의 토큰 목록에 &ldquo;Android 위젯&rdquo;으로 보이고, 거기서 끊을 수 있어요.
        </p>
        {state === "sent" ? (
          <p className="text-xs text-[#3D5A3E] dark:text-[#6BA368]">
            위젯에 연결 정보를 보냈어요. 홈 화면에서 위젯을 확인해 보세요.
          </p>
        ) : state === "error" ? (
          <p className="text-xs text-[#B85C4A]">연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.</p>
        ) : null}
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-gray-100 dark:bg-[#1A1F1A] text-gray-600 dark:text-gray-300 text-sm font-medium"
          >
            닫기
          </button>
          <button
            onClick={handleConnect}
            disabled={state === "working"}
            className="flex-1 py-2.5 rounded-xl bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-50 text-white text-sm font-medium"
          >
            {state === "working" ? "연결 중..." : state === "sent" ? "다시 연결" : "연결하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
