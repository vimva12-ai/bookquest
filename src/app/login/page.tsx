// 이 파일이 하는 일: 구글 로그인 버튼이 있는 로그인 페이지 (클라이언트 컴포넌트)
// force-dynamic: 로그인 상태에 따라 달라지므로 정적 생성 불가
"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { BookMark } from "@/components/ui/Icon";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleGoogleLogin() {
    setLoading(true);
    setFailed(false);
    try {
      // Supabase 클라이언트는 브라우저에서만 생성 (클릭 시점에 초기화)
      const { error } = await getSupabaseBrowserClient().auth.signInWithOAuth({
        provider: "google",
        options: {
          // 로그인 후 돌아올 주소 — Supabase 대시보드 허용 URL에도 추가해야 함
          redirectTo: `${location.origin}/auth/callback`,
        },
      });
      if (error) throw error;
      // 잘 되면 구글 화면으로 넘어가므로 여기서 setLoading(false)를 하지 않는다
    } catch {
      setFailed(true);
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col bg-paper px-[var(--pad)] pb-[calc(28px+env(safe-area-inset-bottom))] pt-[calc(28px+env(safe-area-inset-top))]">
      <p className="flex items-center gap-2.5 text-[17px] font-semibold">
        <BookMark size={28} />
        Book Quest
      </p>

      <div className="my-auto py-10">
        <h1 className="text-[34px] leading-[1.35] tracking-[-0.055em]">
          읽은 만큼,
          <br />
          남긴 만큼 자라요
        </h1>
        <p className="mt-4 leading-[1.75] text-muted">
          읽은 쪽수와 떠오른 생각을 남기면
          <br />
          하루의 기록이 되고, 캐릭터가 함께 성장해요.
        </p>
      </div>

      {failed && <p role="alert" className="mb-3 text-danger">로그인 화면을 열지 못했어요. 잠시 뒤 다시 눌러 주세요.</p>}
      <button type="button" onClick={handleGoogleLogin} disabled={loading} className="bq-outline min-h-[56px] w-full">
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
          <path fill="#FF3D00" d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
          <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
          <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
        </svg>
        {loading ? "구글로 이동하고 있어요…" : "Google로 시작하기"}
      </button>
      <p className="mt-4 text-center text-[13px] leading-[1.7] text-muted">
        로그인 시 서비스 이용약관 및 개인정보처리방침에 동의하게 됩니다.
      </p>
    </main>
  );
}
