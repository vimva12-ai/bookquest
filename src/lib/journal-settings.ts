// 이 파일이 하는 일: "일기 본문을 AI(자동 태그·주간 회고)에 보내도 되는지" 설정 읽기/쓰기 — users.journal_ai (계정 단위)
// - 기기마다 따로가 아니라 계정에 저장한다. 폰에서 끄면 PC에서도 꺼진다.
// - 서버(/api/notes/tags, /api/review/weekly)가 이 값을 직접 읽어 지킨다. 화면이 보내는 값은 참고만 한다.
// - 읽지 못하면 "꺼짐"으로 본다 (모르면 보내지 않는다).
// - 끄면: 일기는 자동 태그 대상에서 빠지고, 주간 회고에는 일기 본문·일기 태그 없이 기분·숫자만 보낸다.
// supabase 클라이언트는 호출하는 쪽에서 넘겨받는다 (브라우저·서버 둘 다 쓴다 — Critical Rules #2)
interface SettingsClient {
  // supabase-js 클라이언트 (브라우저·서버 타입이 달라 필요한 모양만 적는다)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
}

/** 저장된 설정. 읽지 못했으면 null — 설정 화면이 "꺼짐"과 "모름"을 구분해 보여 주는 데 쓴다 */
export async function readJournalAi(supabase: SettingsClient, userId: string): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.from("users").select("journal_ai").eq("id", userId).maybeSingle();
    if (error || !data) return null;
    return (data as { journal_ai?: unknown }).journal_ai === true;
  } catch {
    return null;
  }
}

/** 일기 본문을 보내도 되는지. 읽지 못했으면 보내지 않는다(false) */
export async function fetchJournalAi(supabase: SettingsClient, userId: string): Promise<boolean> {
  return (await readJournalAi(supabase, userId)) === true;
}

/** 저장에 성공하면 true */
export async function saveJournalAi(supabase: SettingsClient, userId: string, on: boolean): Promise<boolean> {
  try {
    const { data, error } = await supabase.from("users").update({ journal_ai: on }).eq("id", userId).select("id");
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}
