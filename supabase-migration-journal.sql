-- 하루 기록(일기) + AI 주간 회고
-- Supabase 대시보드 → SQL Editor에 붙여 넣고 Run. 여러 번 실행해도 안전하다 (IF NOT EXISTS / DROP ... IF EXISTS)
-- 앞선 마이그레이션(memo-links, claude-connector, book-memo-tags)이 먼저 적용돼 있어야 한다
--
-- 1) 일기는 reading_notes에 source='journal'로 저장한다
--    → 자동 태그·[[링크]]·note_links·연결 지도를 메모와 똑같이 쓴다
--    record_date = 그 일기의 날짜(로컬 YYYY-MM-DD), mood = 기분 1~5 (선택)
--    하루에 하나 (UNIQUE (user_id, record_date) — 책·외부 메모는 record_date가 NULL이라 걸리지 않는다)
-- 2) 일기는 절대 공개되지 않는다
--    · CHECK로 is_public=false 강제 + 공개 메모 읽기 정책이 있는 DB에서는 그 정책에서도 일기 제외 (이중 보호)
--    · Claude·피클 커넥터 함수(SECURITY DEFINER = RLS 무시)가 일기를 읽거나 잇지 못하게 막는다
-- 3) weekly_reviews: 주(월요일 시작)마다 AI 회고 1개를 저장해 다시 쓴다 (같은 주는 AI를 다시 부르지 않음)
-- 4) users.journal_ai: 일기 본문을 AI에 보낼지 (계정 설정, 기본 켜짐)
-- 5) weekly_review_attempts + reserve_weekly_review(): AI 회고를 하루 6번까지만 (무료 한도 지키기)

-- ─── 1. reading_notes에 일기 칸 ───────────────────────────
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS record_date date;
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS mood smallint;

ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_source_check;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_source_check CHECK (
  (source = 'book' AND book_id IS NOT NULL AND record_date IS NULL AND mood IS NULL)
  OR (source = 'external' AND book_id IS NULL AND record_date IS NULL AND mood IS NULL)
  OR (source = 'journal' AND book_id IS NULL AND record_date IS NOT NULL AND is_public = false)
);

ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_mood_check;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_mood_check CHECK (mood IS NULL OR mood BETWEEN 1 AND 5);

ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_journal_day_key;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_journal_day_key UNIQUE (user_id, record_date);

-- 공개 메모 읽기 정책이 "이미 있는 DB에서만" 일기를 빼도록 고친다.
-- 없는 DB에 새로 만들지 않는다 — 새로 만들면 공개로 표시한 메모가 다른 사람에게 열린다.
-- (운영 DB에는 2026-12-22 기준 이 정책이 없다. 메모는 "본인 메모만 접근" 정책으로 본인만 읽는다)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'reading_notes' AND policyname = 'Public notes are readable'
  ) THEN
    ALTER POLICY "Public notes are readable" ON reading_notes USING (is_public = true AND source <> 'journal');
  END IF;
END
$$;

-- ─── 2. 커넥터 함수에서 일기 제외 ─────────────────────────
-- 메모 검색: 일기 제외 + 연결 개수에서도 일기와의 연결은 세지 않는다 (일기가 있다는 것 자체가 드러나지 않게)
CREATE OR REPLACE FUNCTION mcp_search_memos(p_token text, p_query text DEFAULT NULL, p_limit int DEFAULT 10)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
  v_query text := lower(btrim(coalesce(p_query, '')));
  v_limit int := greatest(1, least(coalesce(p_limit, 10), 50));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'invalid connector token' USING ERRCODE = '28000';
  END IF;

  RETURN coalesce((
    SELECT json_agg(row_to_json(t))
      FROM (
        SELECT n.id, n.content, n.source, n.source_app, n.page, n.created_at,
               b.title AS book_title,
               (SELECT count(*)
                  FROM note_links l
                  JOIN reading_notes o ON o.id = CASE WHEN l.note_a = n.id THEN l.note_b ELSE l.note_a END
                 WHERE (l.note_a = n.id OR l.note_b = n.id) AND o.source <> 'journal') AS link_count
          FROM reading_notes n
          LEFT JOIN books b ON b.id = n.book_id
         WHERE n.user_id = v_uid
           AND n.source <> 'journal'
           AND (v_query = ''
                OR position(v_query IN lower(n.content)) > 0
                OR position(v_query IN lower(coalesce(b.title, ''))) > 0)
         ORDER BY n.created_at DESC
         LIMIT v_limit
      ) t
  ), '[]'::json);
END;
$$;

-- 메모 잇기: 일기는 잇지 못한다 (없는 메모와 같은 오류)
CREATE OR REPLACE FUNCTION mcp_link_memos(p_token text, p_memo_a uuid, p_memo_b uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
  v_owned int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'invalid connector token' USING ERRCODE = '28000';
  END IF;
  IF p_memo_a IS NULL OR p_memo_b IS NULL OR p_memo_a = p_memo_b THEN
    RAISE EXCEPTION 'two different memo ids are required' USING ERRCODE = '22023';
  END IF;

  -- SECURITY DEFINER는 RLS를 우회하므로 소유권을 직접 확인
  SELECT count(*) INTO v_owned
    FROM reading_notes
   WHERE id IN (p_memo_a, p_memo_b) AND user_id = v_uid AND source <> 'journal';
  IF v_owned <> 2 THEN
    RAISE EXCEPTION 'memo not found' USING ERRCODE = '22023';
  END IF;

  INSERT INTO note_links (user_id, note_a, note_b)
  VALUES (v_uid, least(p_memo_a, p_memo_b), greatest(p_memo_a, p_memo_b))
  ON CONFLICT (note_a, note_b) DO NOTHING;

  RETURN json_build_object('linked', true, 'memo_a', p_memo_a, 'memo_b', p_memo_b);
END;
$$;

-- CREATE OR REPLACE는 기존 권한을 유지하지만, 처음 만드는 DB를 위해 다시 적어 둔다
REVOKE ALL ON FUNCTION mcp_search_memos(text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION mcp_link_memos(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mcp_search_memos(text, text, int) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION mcp_link_memos(text, uuid, uuid) TO anon, authenticated;

-- ─── 3. 주간 회고 ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS weekly_reviews (
  user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  week_start  date NOT NULL,                 -- 그 주 월요일
  content     jsonb NOT NULL,                -- AI 회고 {summary, highlights, moodTrend, keywords, suggestion}
  facts       jsonb,                         -- 만들 때 쓴 숫자 요약 (독서량·기분 등)
  model       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week_start)
);

ALTER TABLE weekly_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "본인 주간 회고만 접근" ON weekly_reviews;
CREATE POLICY "본인 주간 회고만 접근" ON weekly_reviews
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Supabase는 보통 새 테이블 권한을 자동으로 주지만, 설정이 달라도 동작하도록 적어 둔다 (행 접근은 위 RLS가 본인 것으로 제한)
GRANT SELECT, INSERT, UPDATE, DELETE ON weekly_reviews TO authenticated;

-- ─── 4. 일기를 AI에 보낼지 (계정 설정) ────────────────────
-- 기기마다 따로가 아니라 계정에 저장한다 → 폰에서 끄면 PC에서도 꺼진다. 서버(자동 태그·주간 회고)가 이 값을 직접 확인한다.
-- 기본은 켜짐. 끄면 일기 본문·일기 태그는 AI로 가지 않는다 (회고에는 기분·숫자만).
ALTER TABLE users ADD COLUMN IF NOT EXISTS journal_ai boolean NOT NULL DEFAULT true;

-- ─── 5. AI 회고 사용 횟수 (무료 한도 지키기) ──────────────
-- AI를 부르기 직전에 서버가 reserve_weekly_review()로 "한 번 쓴다"고 적는다. 실패한 시도도 센다.
-- 정책이 없으므로 화면(브라우저)에서는 이 표를 읽거나 고칠 수 없고, 아래 함수만 쓴다.
CREATE TABLE IF NOT EXISTS weekly_review_attempts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  week_start  date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS weekly_review_attempts_user_idx ON weekly_review_attempts (user_id, created_at);
ALTER TABLE weekly_review_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON weekly_review_attempts FROM anon, authenticated;
REVOKE ALL ON SEQUENCE weekly_review_attempts_id_seq FROM anon, authenticated;

-- 돌려주는 값: {"ok": true} 또는 {"ok": false, "reason": "cooldown" | "busy" | "daily", ...}
--  · cooldown: 같은 주 회고를 만든 지 30분이 안 됨 (wait_min = 남은 분)
--  · busy:     같은 주를 1분 안에 또 요청함 (두 창에서 동시에 누른 경우 등)
--  · daily:    최근 24시간에 6번을 다 씀
-- 같은 사용자의 요청은 한 줄로 세워(advisory lock) 확인하므로 동시에 눌러도 횟수가 새지 않는다.
CREATE OR REPLACE FUNCTION reserve_weekly_review(p_week_start date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_last  timestamptz;
  v_count int;
  c_cooldown    CONSTANT interval := interval '30 minutes';
  c_max_per_day CONSTANT int := 6;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_week_start IS NULL THEN
    RAISE EXCEPTION 'week_start required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('weekly_review:' || v_uid::text, 0));

  DELETE FROM public.weekly_review_attempts WHERE user_id = v_uid AND created_at < now() - interval '7 days';

  SELECT updated_at INTO v_last FROM public.weekly_reviews WHERE user_id = v_uid AND week_start = p_week_start;
  IF v_last IS NOT NULL AND v_last > now() - c_cooldown THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'cooldown',
      'wait_min', GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_last + c_cooldown - now())) / 60)::int));
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.weekly_review_attempts
     WHERE user_id = v_uid AND week_start = p_week_start AND created_at > now() - interval '1 minute'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'busy');
  END IF;

  SELECT count(*) INTO v_count FROM public.weekly_review_attempts
   WHERE user_id = v_uid AND created_at > now() - interval '24 hours';
  IF v_count >= c_max_per_day THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'daily', 'max', c_max_per_day);
  END IF;

  INSERT INTO public.weekly_review_attempts (user_id, week_start) VALUES (v_uid, p_week_start);
  RETURN jsonb_build_object('ok', true, 'used', v_count + 1, 'max', c_max_per_day);
END;
$$;

REVOKE ALL ON FUNCTION reserve_weekly_review(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION reserve_weekly_review(date) FROM anon;
GRANT EXECUTE ON FUNCTION reserve_weekly_review(date) TO authenticated;

-- 새 함수·칸을 API가 바로 알아보게 한다 (보통 자동으로 되지만 확실히 해 둔다)
NOTIFY pgrst, 'reload schema';
