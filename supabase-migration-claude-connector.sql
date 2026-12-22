-- Claude 커넥터(원격 MCP 서버 /api/mcp) 연동
-- 전제: supabase-migration-memo-links.sql 적용 완료 (reading_notes.source / note_links 필요)
-- 여러 번 실행해도 안전하도록 작성
-- ⚠️ 단, 9번(supabase-migration-journal.sql)을 적용한 뒤에 이 파일을 다시 실행하면 커넥터로 일기가 보이게 된다
--    (여기 있는 mcp_search_memos·mcp_link_memos는 일기를 모르는 예전 정의). 그때는 바로 9번 → 11번(memo-move-percent) 순서로 다시 실행한다.
--
-- 구조:
--   사용자가 노트 탭에서 "Claude 연결 토큰"을 만들면 원문 토큰은 한 번만 화면에 보여주고
--   DB에는 SHA-256 해시만 저장한다. Claude는 커넥터 설정의 Authorization 헤더로 토큰을 보내고,
--   /api/mcp는 anon 키로 아래 mcp_* 함수를 호출한다. 함수가 토큰 해시로 사용자를 찾아
--   그 사용자 데이터만 읽고 쓴다 (SECURITY DEFINER — service role 키 불필요).

-- ── 1) 연결 토큰 ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS connector_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,          -- sha256(원문 토큰) hex
  token_hint   text NOT NULL,                 -- 원문 마지막 4자리 (목록 표시용)
  label        text NOT NULL DEFAULT 'Claude',
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS connector_tokens_user_idx ON connector_tokens (user_id);

ALTER TABLE connector_tokens ENABLE ROW LEVEL SECURITY;

-- 본인 토큰만 조회/생성/삭제 (수정은 불필요 — last_used_at은 함수가 갱신)
DROP POLICY IF EXISTS "본인 연결 토큰 조회" ON connector_tokens;
DROP POLICY IF EXISTS "본인 연결 토큰 생성" ON connector_tokens;
DROP POLICY IF EXISTS "본인 연결 토큰 삭제" ON connector_tokens;
CREATE POLICY "본인 연결 토큰 조회" ON connector_tokens FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "본인 연결 토큰 생성" ON connector_tokens FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "본인 연결 토큰 삭제" ON connector_tokens FOR DELETE USING (auth.uid() = user_id);

-- ── 2) 토큰 → 사용자 (내부 전용, 외부 실행 권한 없음) ───────────
CREATE OR REPLACE FUNCTION connector_user_id(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
BEGIN
  IF p_token IS NULL OR length(p_token) < 20 OR length(p_token) > 200 THEN
    RETURN NULL;
  END IF;
  UPDATE connector_tokens
     SET last_used_at = now()
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  RETURNING user_id INTO v_uid;
  RETURN v_uid;
END;
$$;

REVOKE ALL ON FUNCTION connector_user_id(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION connector_user_id(text) FROM anon, authenticated;

-- ── 3) MCP 도구용 함수 (anon 실행 가능, 토큰 필수) ─────────────
-- 토큰이 틀리면 SQLSTATE 28000(invalid_authorization_specification) 예외

-- 연결 확인
CREATE OR REPLACE FUNCTION mcp_check_token(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF connector_user_id(p_token) IS NULL THEN
    RAISE EXCEPTION 'invalid connector token' USING ERRCODE = '28000';
  END IF;
  RETURN true;
END;
$$;

-- 외부 메모 추가 (책과 무관한 메모 → source 'external')
CREATE OR REPLACE FUNCTION mcp_add_memo(p_token text, p_content text, p_source_app text DEFAULT 'claude')
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
  v_content text := btrim(coalesce(p_content, ''));
  v_app text := left(coalesce(nullif(btrim(p_source_app), ''), 'claude'), 30);
  v_note reading_notes;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'invalid connector token' USING ERRCODE = '28000';
  END IF;
  IF v_content = '' THEN
    RAISE EXCEPTION 'content is empty' USING ERRCODE = '22023';
  END IF;
  IF length(v_content) > 5000 THEN
    RAISE EXCEPTION 'content is longer than 5000 characters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO reading_notes (user_id, book_id, content, page, is_public, source, source_app)
  VALUES (v_uid, NULL, v_content, NULL, false, 'external', v_app)
  RETURNING * INTO v_note;

  RETURN json_build_object('id', v_note.id, 'content', v_note.content, 'created_at', v_note.created_at);
END;
$$;

-- 메모 검색 (책 메모 + 외부 메모). p_query가 비면 최신순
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
               (SELECT count(*) FROM note_links l WHERE l.note_a = n.id OR l.note_b = n.id) AS link_count
          FROM reading_notes n
          LEFT JOIN books b ON b.id = n.book_id
         WHERE n.user_id = v_uid
           AND (v_query = ''
                OR position(v_query IN lower(n.content)) > 0
                OR position(v_query IN lower(coalesce(b.title, ''))) > 0)
         ORDER BY n.created_at DESC
         LIMIT v_limit
      ) t
  ), '[]'::json);
END;
$$;

-- 책 목록
CREATE OR REPLACE FUNCTION mcp_list_books(p_token text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'invalid connector token' USING ERRCODE = '28000';
  END IF;

  RETURN coalesce((
    SELECT json_agg(row_to_json(t))
      FROM (
        SELECT b.id, b.title, b.author, b.status, b.read_pages, b.total_pages
          FROM books b
         WHERE b.user_id = v_uid
         ORDER BY b.created_at DESC
      ) t
  ), '[]'::json);
END;
$$;

-- 메모 두 개 연결 (이미 연결돼 있으면 그대로 성공)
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
   WHERE id IN (p_memo_a, p_memo_b) AND user_id = v_uid;
  IF v_owned <> 2 THEN
    RAISE EXCEPTION 'memo not found' USING ERRCODE = '22023';
  END IF;

  INSERT INTO note_links (user_id, note_a, note_b)
  VALUES (v_uid, least(p_memo_a, p_memo_b), greatest(p_memo_a, p_memo_b))
  ON CONFLICT (note_a, note_b) DO NOTHING;

  RETURN json_build_object('linked', true, 'memo_a', p_memo_a, 'memo_b', p_memo_b);
END;
$$;

REVOKE ALL ON FUNCTION mcp_check_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION mcp_add_memo(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION mcp_search_memos(text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION mcp_list_books(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION mcp_link_memos(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mcp_check_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION mcp_add_memo(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION mcp_search_memos(text, text, int) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION mcp_list_books(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION mcp_link_memos(text, uuid, uuid) TO anon, authenticated;
