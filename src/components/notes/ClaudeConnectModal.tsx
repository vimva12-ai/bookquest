// 이 파일이 하는 일: Claude 커넥터 연결 안내 + 연결 토큰 발급/삭제 모달 (노트 탭)
// 원문 토큰은 발급 직후 한 번만 보여주고, DB(connector_tokens)에는 SHA-256 해시만 저장한다
"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatNoteDate } from "@/lib/notes";

interface ConnectorToken {
  id: string;
  label: string;
  token_hint: string;
  created_at: string;
  last_used_at: string | null;
}

interface Props {
  userId: string;
  onClose: () => void;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fetchTokens(userId: string): Promise<ConnectorToken[]> {
  const { data } = await getSupabaseBrowserClient()
    .from("connector_tokens")
    .select("id, label, token_hint, created_at, last_used_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  return (data as ConnectorToken[]) || [];
}

export function ClaudeConnectModal({ userId, onClose }: Props) {
  const [origin] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));
  const [tokens, setTokens] = useState<ConnectorToken[]>([]);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const mcpUrl = `${origin}/api/mcp`;

  useEffect(() => {
    let cancelled = false;
    fetchTokens(userId).then((list) => {
      if (!cancelled) setTokens(list);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 2500);
    return () => clearTimeout(t);
  }, [message]);

  async function handleCreate() {
    setCreating(true);
    const raw = `bq_${base64Url(crypto.getRandomValues(new Uint8Array(32)))}`;
    const { error } = await getSupabaseBrowserClient()
      .from("connector_tokens")
      .insert({ user_id: userId, token_hash: await sha256Hex(raw), token_hint: raw.slice(-4), label: "Claude" });
    setCreating(false);
    if (error) {
      setMessage("토큰을 만들지 못했어요");
      return;
    }
    setNewToken(raw);
    setTokens(await fetchTokens(userId));
  }

  async function handleDelete(id: string) {
    const { error } = await getSupabaseBrowserClient().from("connector_tokens").delete().eq("id", id);
    setDeleteConfirmId(null);
    if (error) {
      setMessage("삭제하지 못했어요");
      return;
    }
    setTokens(await fetchTokens(userId));
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`📋 ${label} 복사됨`);
    } catch {
      setMessage("복사하지 못했어요. 직접 선택해서 복사해 주세요");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 dark:bg-black/50"
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-md max-h-[85vh] bg-white dark:bg-[#242B24] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 pt-4 pb-2 border-b border-gray-100 dark:border-gray-800">
          <div>
            <h2 className="font-bold text-gray-800 dark:text-gray-100 text-sm">🤖 Claude 연결</h2>
            <p className="text-xs text-gray-400 dark:text-gray-500">Claude에서 말한 메모가 외부 메모로 들어와요</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-lg ml-2">
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 scrollbar-hide flex flex-col gap-4 text-xs text-gray-600 dark:text-gray-300">
          {/* 1. 토큰 발급 */}
          <section>
            <p className="font-semibold text-gray-800 dark:text-gray-100 mb-1.5">1. 연결 토큰 만들기</p>
            {newToken ? (
              <div className="rounded-xl border border-[#C4933F]/40 bg-[#C4933F]/10 p-2.5">
                <p className="text-[11px] text-[#8A6420] dark:text-[#E0B866] mb-1.5">
                  ⚠️ 이 토큰은 지금 한 번만 보여요. 복사해서 Claude에 붙여넣으세요.
                </p>
                <code className="block break-all text-[11px] bg-white dark:bg-[#1A1F1A] rounded-lg px-2 py-1.5 select-all">
                  {newToken}
                </code>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => copy(`Bearer ${newToken}`, "헤더 값")}
                    className="py-1.5 rounded-lg bg-[#3D5A3E] text-white font-medium"
                  >
                    헤더 값 복사 (Bearer 포함)
                  </button>
                  <button
                    onClick={() => copy(newToken, "토큰")}
                    className="py-1.5 rounded-lg bg-white dark:bg-[#1A1F1A] text-[#3D5A3E] dark:text-[#6BA368] font-medium"
                  >
                    토큰만 복사
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={handleCreate}
                disabled={creating}
                className="w-full py-2 rounded-xl bg-[#3D5A3E] hover:bg-[#2D4A2E] disabled:opacity-50 text-white font-medium transition-colors"
              >
                {creating ? "만드는 중..." : "새 연결 토큰 만들기"}
              </button>
            )}
          </section>

          {/* 2. Claude 설정 안내 */}
          <section>
            <p className="font-semibold text-gray-800 dark:text-gray-100 mb-1.5">2. Claude에 커넥터 추가</p>
            <ol className="list-decimal pl-4 flex flex-col gap-1 leading-relaxed">
              <li>Claude 설정 → 커넥터 → <b>커스텀 커넥터 추가</b></li>
              <li className="break-all">
                서버 URL:{" "}
                <button onClick={() => copy(mcpUrl, "URL")} className="underline text-[#3D5A3E] dark:text-[#6BA368]">
                  {mcpUrl}
                </button>
              </li>
              <li>
                <b>요청 헤더(Request headers)</b>에 이름{" "}
                <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">Authorization</code>, 값은 위에서 복사한{" "}
                <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">Bearer bq_…</code> (안 보이면 <b>고급(Advanced)</b>을 펼치세요)
                <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
                  인증 방식에서 <b>API 키</b>를 고르고 &ldquo;Authorization: Bearer&rdquo;로 보내게 했다면, Bearer 없이 <b>토큰만</b> 넣으세요.
                  인증 설정은 추가한 뒤엔 못 바꿔서, 틀렸으면 커넥터를 지우고 다시 추가해야 해요.
                </p>
              </li>
              <li>Claude에게 &ldquo;이거 북퀘스트에 메모해줘&rdquo;라고 말해 보세요</li>
            </ol>
          </section>

          {/* 3. 발급된 토큰 목록 */}
          <section>
            <p className="font-semibold text-gray-800 dark:text-gray-100 mb-1.5">연결된 토큰</p>
            {tokens.length === 0 ? (
              <p className="text-gray-400">아직 없어요</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {tokens.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-lg bg-gray-50 dark:bg-[#1A1F1A] px-2.5 py-2">
                    <div className="min-w-0">
                      <p className="text-gray-700 dark:text-gray-200">
                        {t.label} <span className="text-gray-400">…{t.token_hint}</span>
                      </p>
                      <p className="text-[10px] text-gray-400">
                        만든 날 {formatNoteDate(t.created_at)} · 마지막 사용{" "}
                        {t.last_used_at ? formatNoteDate(t.last_used_at) : "없음"}
                      </p>
                    </div>
                    {deleteConfirmId === t.id ? (
                      <div className="flex gap-1 flex-shrink-0">
                        <button
                          onClick={() => handleDelete(t.id)}
                          className="text-[10px] px-2 py-0.5 rounded-lg bg-[#B85C4A] text-white"
                        >
                          연결 끊기
                        </button>
                        <button onClick={() => setDeleteConfirmId(null)} className="text-[10px] px-2 py-0.5 text-gray-400">
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setDeleteConfirmId(t.id)}
                        className="text-[10px] px-2 py-0.5 rounded-lg text-[#B85C4A] hover:bg-[#B85C4A]/10 flex-shrink-0"
                      >
                        삭제
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <p className="text-[10px] text-gray-400 mt-1.5">토큰을 삭제하면 그 토큰을 쓰는 Claude 연결이 바로 끊겨요.</p>
          </section>
        </div>

        {message && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[70] bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-800 text-xs px-4 py-2 rounded-full shadow-lg whitespace-nowrap">
            {message}
          </div>
        )}
      </div>
    </div>
  );
}
