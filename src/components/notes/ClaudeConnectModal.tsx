// 이 파일이 하는 일: Claude 커넥터 연결 안내 + 연결 토큰 발급/삭제 창 (설정에서 연다)
// 원문 토큰은 발급 직후 한 번만 보여주고, DB(connector_tokens)에는 SHA-256 해시만 저장한다 (src/lib/connector-tokens.ts)
// 토큰 목록에는 안드로이드 위젯 토큰("Android 위젯")도 함께 보인다
"use client";

import { useEffect, useRef, useState } from "react";
import { NoteToast } from "@/components/notes/NoteToast";
import { Sheet } from "@/components/ui/kit";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { createConnectorToken } from "@/lib/connector-tokens";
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
  const creatingRef = useRef(false); // 연달아 눌러도 토큰이 둘 생기지 않게
  const [deleting, setDeleting] = useState<ConnectorToken | null>(null); // 지울지 물어보는 중인 토큰
  const [busy, setBusy] = useState(false);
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
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    const raw = await createConnectorToken(userId, "Claude").finally(() => {
      creatingRef.current = false;
      setCreating(false);
    });
    if (!raw) {
      setMessage("토큰을 만들지 못했어요");
      return;
    }
    setNewToken(raw);
    setTokens(await fetchTokens(userId));
  }

  async function handleDelete() {
    if (!deleting) return;
    setBusy(true);
    const { error } = await getSupabaseBrowserClient().from("connector_tokens").delete().eq("id", deleting.id);
    setBusy(false);
    setDeleting(null);
    if (error) {
      setMessage("삭제하지 못했어요");
      return;
    }
    setTokens(await fetchTokens(userId));
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`${label} 복사했어요`);
    } catch {
      setMessage("복사하지 못했어요. 직접 선택해서 복사해 주세요");
    }
  }

  const code = "rounded-sm bg-wash px-1";

  return (
    <Sheet title="Claude 연결" variant="full" z={60} onClose={onClose}>
      <p className="text-muted">Claude에서 말한 메모가 노트로 들어와요.</p>

      {/* 1. 토큰 발급 */}
      <section className="mt-5 border-t border-line py-5">
        <h3 className="mb-3 text-[17px]">1. 연결 토큰 만들기</h3>
        {newToken ? (
          <>
            <p className="mb-2 text-[14px] text-gold">이 토큰은 지금 한 번만 보여요. 복사해서 Claude에 붙여 넣으세요.</p>
            <code className="block bg-wash p-3 text-[14px] break-all select-all">{newToken}</code>
            <div className="mt-3 grid gap-2">
              <button type="button" onClick={() => copy(`Bearer ${newToken}`, "헤더 값을")} className="bq-btn">
                헤더 값 복사 (Bearer 포함)
              </button>
              <button type="button" onClick={() => copy(newToken, "토큰만")} className="bq-outline">
                토큰만 복사
              </button>
            </div>
          </>
        ) : (
          <button type="button" onClick={handleCreate} disabled={creating} className="bq-btn w-full">
            {creating ? "만드는 중…" : "새 연결 토큰 만들기"}
          </button>
        )}
      </section>

      {/* 2. Claude 설정 안내 */}
      <section className="border-t border-line py-5">
        <h3 className="mb-3 text-[17px]">2. Claude에 커넥터 추가</h3>
        <ol className="flex list-decimal flex-col gap-3 pl-5 leading-[1.7]">
          <li>
            Claude 설정 → 커넥터 → <b>커스텀 커넥터 추가</b>
          </li>
          <li>
            서버 URL (누르면 복사)
            <button
              type="button"
              onClick={() => copy(mcpUrl, "서버 URL을")}
              className="block min-h-11 text-left break-all text-accent underline underline-offset-4"
            >
              {mcpUrl}
            </button>
          </li>
          <li>
            <b>요청 헤더(Request headers)</b>에 이름 <code className={code}>Authorization</code>, 값은 위에서 복사한{" "}
            <code className={code}>Bearer bq_…</code> (안 보이면 <b>고급(Advanced)</b>을 펼치세요)
            <p className="mt-1.5 text-[13px] text-muted">
              인증 방식에서 <b>API 키</b>를 고르고 “Authorization: Bearer”로 보내게 했다면, Bearer 없이 <b>토큰만</b> 넣으세요. 인증
              설정은 추가한 뒤엔 못 바꿔서, 틀렸으면 커넥터를 지우고 다시 추가해야 해요.
            </p>
          </li>
          <li>Claude에게 “이거 북퀘스트에 메모해줘”라고 말해 보세요</li>
        </ol>
      </section>

      {/* 3. 발급된 토큰 목록 (안드로이드 위젯 토큰도 함께) */}
      <section className="border-t border-line pt-5">
        <h3 className="mb-1 text-[17px]">연결된 토큰</h3>
        {tokens.length === 0 ? (
          <p className="py-3 text-muted">아직 없어요</p>
        ) : (
          tokens.map((t) => (
            <div key={t.id} className="flex min-h-[72px] items-center justify-between gap-3 border-b border-hair py-2">
              <div className="min-w-0">
                <p className="font-semibold">
                  {t.label} <span className="font-normal text-muted">…{t.token_hint}</span>
                </p>
                <p className="text-[13px] text-muted">
                  만든 날 {formatNoteDate(t.created_at)} · 마지막 사용 {t.last_used_at ? formatNoteDate(t.last_used_at) : "없음"}
                </p>
              </div>
              <button type="button" onClick={() => setDeleting(t)} className="bq-link flex-none justify-end text-danger">
                삭제
              </button>
            </div>
          ))
        )}
        <p className="mt-3 text-[13px] text-muted">토큰을 삭제하면 그 토큰을 쓰는 연결이 바로 끊겨요.</p>
      </section>

      {deleting && (
        <Sheet title="연결을 끊을까요?" variant="confirm" z={65} busy={busy} onClose={() => setDeleting(null)}>
          <p className="text-muted">
            {deleting.label} …{deleting.token_hint} 토큰을 지우면 이 토큰을 쓰는 연결이 바로 끊겨요.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setDeleting(null)} disabled={busy} className="bq-outline">
              취소
            </button>
            <button type="button" onClick={handleDelete} disabled={busy} className="bq-btn-danger">
              연결 끊기
            </button>
          </div>
        </Sheet>
      )}

      {message && <NoteToast>{message}</NoteToast>}
    </Sheet>
  );
}
