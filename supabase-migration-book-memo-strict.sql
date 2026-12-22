-- 커넥터 책 메모: 책을 딱 한 권으로 정할 수 있을 때만 저장한다
-- 전제: supabase-migration-book-memo-tags.sql 적용 완료 (mcp_add_book_memo를 같은 입력·출력으로 다시 정의한다)
-- 적용: Supabase 대시보드 → SQL Editor → 이 파일 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
--
-- 바뀌는 점 (입력·출력 모양과 실행 권한은 그대로):
--   예전: 제목에 p_book이 들어 있는 책이 여러 권이어도 그중 "읽는 중"이 한 권이면 그 책에 저장했다.
--         → "사피엔스 1"(완독)·"사피엔스 2"(읽는 중)가 있을 때 "사피엔스"라고 하면 묻지 않고 2권에 저장됐다.
--         또 p_book이 책 id 모양인데 그 id의 책이 없으면 그 글자를 제목으로 다시 찾았다.
--   지금: 책 찾는 순서 (모두 본인 책만)
--     1) p_book이 책 id(uuid) 모양이면 그 id의 책만 본다. 없으면 저장하지 않는다 (제목으로 다시 찾지 않는다)
--     2) 제목이 정확히 같은 책 (띄어쓰기·대소문자 무시)
--     3) 2)가 한 권도 없을 때만, 제목에 p_book이 들어 있는 책
--     2)나 3)에서 딱 한 권이면 그 책에 저장한다. 여러 권이면 저장하지 않고 후보 제목을 담아 오류(22023)로 알려 준다
--       → 모델이 사용자에게 묻거나 list_books로 정확한 제목/id를 확인해 다시 부르게 한다
--   커넥터에는 메모를 고치거나 지우는 도구가 없어서, 엉뚱한 책에 저장되는 것보다 한 번 되묻는 편이 낫다.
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
  -- btrim은 빈칸만 떼므로 탭·줄바꿈까지 떼려고 정규식을 쓴다 (id 앞뒤에 줄바꿈이 붙어도 id로 알아보게)
  v_query text := regexp_replace(coalesce(p_book, ''), '^\s+|\s+$', '', 'g');
  v_key text := lower(regexp_replace(coalesce(p_book, ''), '\s+', '', 'g'));
  v_content text := btrim(coalesce(p_content, ''));
  v_app text := left(coalesce(nullif(btrim(p_source_app), ''), 'claude'), 30);
  v_book_id uuid;
  v_count int := 0;
  v_exact boolean := false;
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

  IF v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    -- 1) 책 id로 지정: 그 id의 책만 본다
    SELECT b.id INTO v_book_id FROM books b WHERE b.user_id = v_uid AND b.id = v_query::uuid;
    IF v_book_id IS NULL THEN
      RAISE EXCEPTION 'no book in the library has the id "%". Call list_books to see the books, or save it with add_memo without a book.', v_query
        USING ERRCODE = '22023';
    END IF;
  ELSE
    -- 2) 제목이 정확히 같은 책
    SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
      FROM books b
     WHERE b.user_id = v_uid AND lower(regexp_replace(b.title, '\s+', '', 'g')) = v_key;
    v_exact := v_count > 0;

    -- 3) 정확히 같은 제목이 없을 때만: 제목에 들어 있는 책
    IF v_count = 0 THEN
      SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
        FROM books b
       WHERE b.user_id = v_uid AND strpos(lower(regexp_replace(b.title, '\s+', '', 'g')), v_key) > 0;
    END IF;

    IF v_count = 0 THEN
      RAISE EXCEPTION 'no book in the library matches "%". Call list_books to see the titles, or save it with add_memo without a book.', v_query
        USING ERRCODE = '22023';
    END IF;

    IF v_count > 1 THEN
      -- 여러 권이 맞으면 고르지 않는다. 후보는 같은 단계에서 맞은 책들 (읽는 중인 책 먼저, 최근에 추가한 순, 5권까지)
      SELECT string_agg(t.title, ', ') INTO v_candidates
        FROM (
          SELECT b.title FROM books b
           WHERE b.user_id = v_uid
             AND CASE WHEN v_exact
                      THEN lower(regexp_replace(b.title, '\s+', '', 'g')) = v_key
                      ELSE strpos(lower(regexp_replace(b.title, '\s+', '', 'g')), v_key) > 0
                 END
           ORDER BY (b.status = 'reading') DESC, b.created_at DESC
           LIMIT 5
        ) t;
      RAISE EXCEPTION 'several books match "%": %. Ask the user which one, or call list_books and pass the exact title or id.', v_query, v_candidates
        USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT * INTO v_book FROM books WHERE id = v_book_id AND user_id = v_uid;
  IF v_book.id IS NULL THEN
    -- 책을 고른 직후에 지워진 경우
    RAISE EXCEPTION 'no book in the library matches "%". Call list_books to see the titles, or save it with add_memo without a book.', v_query
      USING ERRCODE = '22023';
  END IF;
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
