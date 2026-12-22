-- 메모 태그 + 커넥터로 책 메모 저장
-- 전제: supabase-migration-claude-connector.sql 적용 완료 (connector_user_id 함수 필요)
-- 적용: Supabase 대시보드 → SQL Editor → 이 파일 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.

-- ─── 1) 메모 태그 칸 ─────────────────────────────────────────────
-- NULL = 아직 자동 태그를 안 붙임(앱이 노트 화면을 열 때 /api/notes/tags로 채운다)
-- '{}' = 붙일 태그가 없음. 태그는 # 없이 저장한다. 같은 태그를 가진 메모끼리 앱에서 "같은 태그 메모"로 이어 보여 준다.
-- 기존 RLS가 그대로 적용된다: 본인 메모는 읽기·쓰기, 공개 메모(is_public)는 누구나 읽기 → 공개 메모의 태그도 함께 공개된다.
-- (그래서 /api/notes/tags는 공개 메모에 비공개 메모에서 쓰던 태그를 후보로 주지 않는다)
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS tags text[];

-- ─── 2) 커넥터(Claude·피클 등)에서 "이 책 몇 쪽에 이 메모 기록해줘" → 그 책의 책 메모로 저장 ───
-- 책 찾는 순서 (모두 본인 책만):
--   1) p_book이 책 id(uuid)면 그 책
--   2) 제목이 정확히 같은 책 (띄어쓰기·대소문자 무시)
--   3) 제목에 p_book이 들어 있는 책 — 하나면 그 책, 여러 권이면 그중 "읽는 중"이 한 권일 때만 그 책
--   못 찾거나 여러 권이면 저장하지 않고 후보 제목을 담아 오류(22023)로 알려 준다
--      → 모델이 list_books로 정확한 제목/id를 확인해 다시 부르게 한다
-- 주의: 이 함수는 supabase-migration-book-memo-strict.sql이 다시 정의한다 (여러 권이면 "읽는 중"인 책을 고르지 않는다).
--       이 파일을 다시 실행하면 예전 동작으로 돌아가니, 그 뒤에 strict 파일도 다시 실행할 것.
CREATE OR REPLACE FUNCTION mcp_add_book_memo(
  p_token text,
  p_book text,
  p_content text,
  p_page int DEFAULT NULL,
  p_source_app text DEFAULT 'claude'
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
  v_query text := btrim(coalesce(p_book, ''));
  v_key text := lower(regexp_replace(btrim(coalesce(p_book, '')), '\s+', '', 'g'));
  v_content text := btrim(coalesce(p_content, ''));
  v_app text := left(coalesce(nullif(btrim(p_source_app), ''), 'claude'), 30);
  v_book_id uuid;
  v_count int;
  v_candidates text;
  v_book books;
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
  IF v_key = '' THEN
    RAISE EXCEPTION 'book is required (title or id from list_books)' USING ERRCODE = '22023';
  END IF;
  IF p_page IS NOT NULL AND (p_page < 1 OR p_page > 99999) THEN
    RAISE EXCEPTION 'page must be a positive number' USING ERRCODE = '22023';
  END IF;

  -- 1) 책 id
  IF v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT b.id INTO v_book_id FROM books b WHERE b.user_id = v_uid AND b.id = v_query::uuid;
  END IF;

  -- 2) 제목이 정확히 같은 책
  IF v_book_id IS NULL THEN
    SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
      FROM books b
     WHERE b.user_id = v_uid AND lower(regexp_replace(b.title, '\s+', '', 'g')) = v_key;
    IF v_count <> 1 THEN v_book_id := NULL; END IF;
  END IF;

  -- 3) 제목에 들어 있는 책
  IF v_book_id IS NULL AND (v_count IS NULL OR v_count = 0) THEN
    SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
      FROM books b
     WHERE b.user_id = v_uid AND strpos(lower(regexp_replace(b.title, '\s+', '', 'g')), v_key) > 0;
    IF v_count > 1 THEN
      -- 여러 권이면 "읽는 중"인 책이 딱 한 권일 때만 그 책
      SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
        FROM books b
       WHERE b.user_id = v_uid AND b.status = 'reading'
         AND strpos(lower(regexp_replace(b.title, '\s+', '', 'g')), v_key) > 0;
      IF v_count <> 1 THEN
        v_book_id := NULL;
        v_count := 2; -- 여러 권 일치로 처리
      END IF;
    ELSIF v_count = 0 THEN
      v_book_id := NULL;
    END IF;
  END IF;

  IF v_book_id IS NULL THEN
    SELECT string_agg(t.title, ', ') INTO v_candidates
      FROM (
        SELECT b.title FROM books b
         WHERE b.user_id = v_uid AND strpos(lower(regexp_replace(b.title, '\s+', '', 'g')), v_key) > 0
         ORDER BY (b.status = 'reading') DESC, b.created_at DESC
         LIMIT 5
      ) t;
    IF v_candidates IS NOT NULL THEN
      RAISE EXCEPTION 'several books match "%": %. Ask the user which one, or call list_books and pass the exact title or id.', v_query, v_candidates
        USING ERRCODE = '22023';
    END IF;
    RAISE EXCEPTION 'no book in the library matches "%". Call list_books to see the titles, or save it with add_memo without a book.', v_query
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_book FROM books WHERE id = v_book_id;
  IF p_page IS NOT NULL AND v_book.total_pages > 0 AND p_page > v_book.total_pages THEN
    RAISE EXCEPTION 'page % is beyond "%" (% pages)', p_page, v_book.title, v_book.total_pages USING ERRCODE = '22023';
  END IF;

  INSERT INTO reading_notes (user_id, book_id, content, page, is_public, source, source_app)
  VALUES (v_uid, v_book.id, v_content, p_page, false, 'book', v_app)
  RETURNING * INTO v_note;

  RETURN json_build_object(
    'id', v_note.id,
    'content', v_note.content,
    'book_id', v_book.id,
    'book_title', v_book.title,
    'page', v_note.page,
    'created_at', v_note.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION mcp_add_book_memo(text, text, text, int, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mcp_add_book_memo(text, text, text, int, text) TO anon, authenticated;
