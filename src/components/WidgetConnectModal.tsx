// 이 파일이 하는 일: 안드로이드 홈 화면 위젯 연결 창
// 위젯을 처음 누르면 앱이 /?widget-connect=1 로 열리고 이 창이 뜬다.
// "연결하기" → 위젯 전용 토큰 발급 → intent 주소로 앱의 위젯 설정 화면에 토큰을 넘긴다 (토큰은 화면에 보이지 않음)
"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/kit";
import { createConnectorToken } from "@/lib/connector-tokens";
import { widgetSetupIntentUrl } from "@/lib/android-app";
import { useSingleRun } from "@/lib/single-run";

interface Props {
  userId: string;
  onClose: () => void;
}

export function WidgetConnectModal({ userId, onClose }: Props) {
  const [state, setState] = useState<"idle" | "working" | "sent" | "error">("idle");

  const once = useSingleRun();

  async function connect() {
    setState("working");
    const token = await createConnectorToken(userId, "Android 위젯").catch(() => null);
    if (!token) {
      setState("error");
      return;
    }
    setState("sent");
    window.location.href = widgetSetupIntentUrl(token);
  }

  return (
    <Sheet title="홈 화면 위젯 연결" onClose={onClose} busy={state === "working"}>
      <p className="leading-[1.75]">위젯이 읽는 중인 책을 보여 주려면 이 계정과 연결해야 해요.</p>
      <p className="mt-1 leading-[1.75] text-muted">
        연결을 끊으려면 설정 → Claude 연결의 목록에서 &ldquo;Android 위젯&rdquo;을 지우면 돼요.
      </p>
      <p aria-live="polite" className="min-h-[44px] pt-3">
        {state === "sent" && <span className="text-accent">위젯에 연결 정보를 보냈어요. 홈 화면에서 위젯을 확인해 보세요.</span>}
        {state === "error" && <span className="text-danger">연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.</span>}
      </p>
      <div className="mt-2 flex gap-2.5">
        <button type="button" onClick={onClose} disabled={state === "working"} className="bq-outline flex-1">
          닫기
        </button>
        <button type="button" onClick={() => void once(connect)} disabled={state === "working"} className="bq-btn flex-1">
          {state === "working" ? "연결하고 있어요…" : state === "sent" ? "다시 연결" : "연결하기"}
        </button>
      </div>
    </Sheet>
  );
}
