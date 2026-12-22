-- 메모 위치를 퍼센트로도 적기 + 외부 메모를 책 메모로 옮기기 (커넥터용 함수)
-- 전제: supabase-migration-journal.sql, supabase-migration-book-memo-strict.sql까지 적용 완료
-- 적용: Supabase 대시보드 → SQL Editor → 이 파일 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- ⚠️ 앱·커넥터 코드를 배포하기 전에 먼저 실행한다 (예전 코드는 이 SQL을 실행한 뒤에도 그대로 동작한다)
-- ⚠️ 8번(book-memo-tags)·9번(journal)·10번(book-memo-strict) 파일을 나중에 다시 실행했다면 이 파일도 다시 실행한다.
--    (8·10번은 입력이 다른 예전 mcp_add_book_memo를 하나 더 만들어 책 메모 저장이 막히고, 9번은 검색 결과에서 percent가 빠진다)
-- ⚠️ 7번(claude-connector)을 다시 실행했다면 9번 → 이 파일 순서로 다시 실행한다. 7번의 예전 검색·연결 함수에는 일기 제외가 없어서
--    그대로 두면 커넥터로 일기가 보이고, 이 파일만 다시 실행하면 연결 함수(mcp_link_memos)는 고쳐지지 않는다.
--
-- 바뀌는 점
--   1) reading_notes.percent: 전자책처럼 쪽수가 없을 때 위치를 0~100 정수(%)로 적는다. 쪽수와 퍼센트는 둘 중 하나만.
--   2) connector_book_for_memo(): 커넥터가 책을 고르는 규칙(10번 파일의 규칙 그대로)을 함수 하나로 모았다 — 메모 추가와 이동이 같이 쓴다
--   3) mcp_add_book_memo: p_percent 추가 (안 보내면 예전과 같다)
--   4) mcp_move_memo_to_book: 외부 메모를 책 메모로 옮긴다. 같은 행의 소속만 바꾸므로 id·저장 시각·태그·연결이 그대로 남는다
--      커넥터에는 되돌리는 기능이 없으므로, 제목이 똑같거나 id일 때만 옮긴다 (제목 일부만 맞으면 그 책 이름을 알려 주고 멈춘다)
--   5) mcp_search_memos: 결과에 percent 추가 + 책 제목은 본인 책일 때만
BEGIN;

-- ─── 1. 퍼센트 칸 ─────────────────────────────────────────
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS percent smallint;
ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_percent_check;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_percent_check CHECK (
  percent IS NULL OR (percent BETWEEN 0 AND 100 AND page IS NULL AND source = 'book')
);

-- ─── 2. 메모를 붙일 책 고르기 (내부 전용) ─────────────────
-- 본인 책 중에서 딱 한 권으로 정해질 때만 그 책을 돌려주고, 아니면 22023 오류를 낸다.
--   1) p_book이 책 id(uuid) 모양이면 그 id의 책만 본다 (없으면 제목으로 다시 찾지 않는다)
--   2) 제목이 정확히 같은 책 (띄어쓰기·대소문자 무시)
--   3) 2)가 한 권도 없을 때만, 제목에 p_book이 들어 있는 책
-- 위치(쪽수·퍼센트)도 여기서 확인한다.
CREATE OR REPLACE FUNCTION connector_book_for_memo(p_uid uuid, p_book text, p_page int, p_percent int)
RETURNS books
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  -- btrim은 빈칸만 떼므로 탭·줄바꿈까지 떼려고 정규식을 쓴다 (id 앞뒤에 줄바꿈이 붙어도 id로 알아보게)
  v_query text := regexp_replace(coalesce(p_book, ''), '^\s+|\s+$', '', 'g');
  v_key text := lower(regexp_replace(coalesce(p_book, ''), '\s+', '', 'g'));
  v_book_id uuid;
  v_count int := 0;
  v_exact boolean := false;
  v_candidates text;
  v_book books;
BEGIN
  IF v_key = '' THEN
    RAISE EXCEPTION 'book is required (title or id from list_books)' USING ERRCODE = '22023';
  END IF;
  IF p_page IS NOT NULL AND p_percent IS NOT NULL THEN
    RAISE EXCEPTION 'use either page or percent, not both' USING ERRCODE = '22023';
  END IF;
  IF p_page IS NOT NULL AND (p_page < 1 OR p_page > 99999) THEN
    RAISE EXCEPTION 'page must be a positive number' USING ERRCODE = '22023';
  END IF;
  IF p_percent IS NOT NULL AND (p_percent < 0 OR p_percent > 100) THEN
    RAISE EXCEPTION 'percent must be between 0 and 100' USING ERRCODE = '22023';
  END IF;

  IF v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    -- 1) 책 id로 지정: 그 id의 책만 본다
    SELECT b.id INTO v_book_id FROM books b WHERE b.user_id = p_uid AND b.id = v_query::uuid;
    IF v_book_id IS NULL THEN
      RAISE EXCEPTION 'no book in the library has the id "%". Call list_books to see the books.', v_query
        USING ERRCODE = '22023';
    END IF;
  ELSE
    -- 2) 제목이 정확히 같은 책
    SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
      FROM books b
     WHERE b.user_id = p_uid AND lower(regexp_replace(b.title, '\s+', '', 'g')) = v_key;
    v_exact := v_count > 0;

    -- 3) 정확히 같은 제목이 없을 때만: 제목에 들어 있는 책
    IF v_count = 0 THEN
      SELECT count(*), min(b.id::text)::uuid INTO v_count, v_book_id
        FROM books b
       WHERE b.user_id = p_uid AND strpos(lower(regexp_replace(b.title, '\s+', '', 'g')), v_key) > 0;
    END IF;

    IF v_count = 0 THEN
      RAISE EXCEPTION 'no book in the library matches "%". Call list_books to see the titles.', v_query
        USING ERRCODE = '22023';
    END IF;

    IF v_count > 1 THEN
      -- 여러 권이 맞으면 고르지 않는다. 후보는 같은 단계에서 맞은 책들 (읽는 중인 책 먼저, 최근에 추가한 순, 5권까지)
      SELECT string_agg(t.title, ', ') INTO v_candidates
        FROM (
          SELECT b.title FROM books b
           WHERE b.user_id = p_uid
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

  SELECT * INTO v_book FROM books WHERE id = v_book_id AND user_id = p_uid;
  IF v_book.id IS NULL THEN
    -- 책을 고른 직후에 지워진 경우
    RAISE EXCEPTION 'no book in the library matches "%". Call list_books to see the titles.', v_query
      USING ERRCODE = '22023';
  END IF;
  IF p_page IS NOT NULL AND v_book.total_pages > 0 AND p_page > v_book.total_pages THEN
    RAISE EXCEPTION 'page % is beyond "%" (% pages)', p_page, v_book.title, v_book.total_pages USING ERRCODE = '22023';
  END IF;
  RETURN v_book;
END;
$$;

-- p_uid를 그대로 믿는 함수라 밖에서 부를 수 있으면 남의 서재를 볼 수 있다 → 아래 mcp_* 함수 안에서만 쓴다
REVOKE ALL ON FUNCTION connector_book_for_memo(uuid, text, int, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION connector_book_for_memo(uuid, text, int, int) FROM anon, authenticated;

-- ─── 3. 책 메모 추가 (퍼센트 추가) ────────────────────────
-- 입력이 하나 늘면 "다른 함수"가 되므로, 예전 것을 지우지 않으면 두 개가 남아 API가 어느 쪽인지 못 정한다
DROP FUNCTION IF EXISTS mcp_add_book_memo(text, text, text, int, text);

CREATE OR REPLACE FUNCTION mcp_add_book_memo(
  p_token text,
  p_book text,
  p_content text,
  p_page int DEFAULT NULL,
  p_source_app text DEFAULT 'claude',
  p_percent int DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
  v_content text := btrim(coalesce(p_content, ''));
  v_app text := left(coalesce(nullif(btrim(p_source_app), ''), 'claude'), 30);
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

  v_book := connector_book_for_memo(v_uid, p_book, p_page, p_percent);

  INSERT INTO reading_notes (user_id, book_id, content, page, percent, is_public, source, source_app)
  VALUES (v_uid, v_book.id, v_content, p_page, p_percent, false, 'book', v_app)
  RETURNING * INTO v_note;

  RETURN json_build_object(
    'id', v_note.id,
    'content', v_note.content,
    'book_id', v_book.id,
    'book_title', v_book.title,
    'page', v_note.page,
    'percent', v_note.percent,
    'created_at', v_note.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION mcp_add_book_memo(text, text, text, int, text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mcp_add_book_memo(text, text, text, int, text, int) TO anon, authenticated;

-- ─── 4. 외부 메모 → 책 메모로 옮기기 ──────────────────────
-- 외부 메모만 옮긴다. 일기는 "없는 메모"와 같은 오류로 답해 있다는 것 자체가 드러나지 않게 하고,
-- 이미 책 메모인 것은 옮기지 않고 어느 책에 있는지 알려 준다 (응답을 못 받아 다시 부른 경우에도 안전하다)
CREATE OR REPLACE FUNCTION mcp_move_memo_to_book(
  p_token text,
  p_memo_id uuid,
  p_book text,
  p_page int DEFAULT NULL,
  p_percent int DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := connector_user_id(p_token);
  v_key text := lower(regexp_replace(coalesce(p_book, ''), '\s+', '', 'g'));
  v_book books;
  v_note reading_notes;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'invalid connector token' USING ERRCODE = '28000';
  END IF;

  -- SECURITY DEFINER는 RLS를 우회하므로 소유권을 직접 확인한다. FOR UPDATE: 두 곳에서 동시에 옮겨도 한 번만 된다
  SELECT * INTO v_note FROM reading_notes
   WHERE id = p_memo_id AND user_id = v_uid AND source <> 'journal'
   FOR UPDATE;
  IF v_note.id IS NULL THEN
    RAISE EXCEPTION 'memo not found' USING ERRCODE = '22023';
  END IF;
  IF v_note.source = 'book' THEN
    RAISE EXCEPTION 'memo is already on the book "%"', (SELECT title FROM books WHERE id = v_note.book_id AND user_id = v_uid)
      USING ERRCODE = '22023';
  END IF;

  v_book := connector_book_for_memo(v_uid, p_book, p_page, p_percent);

  -- 제목 일부만 맞은 책이면 옮기지 않고 확인을 받는다 (서재에 "이방인 해설서"만 있을 때 "이방인"으로 옮기면 엉뚱한 책으로 간다)
  IF v_key <> v_book.id::text AND v_key <> lower(regexp_replace(v_book.title, '\s+', '', 'g')) THEN
    RAISE EXCEPTION 'no book has exactly that title; the closest is "%" (id %). Nothing was moved. Ask the user if this is the book, then pass its id.', v_book.title, v_book.id
      USING ERRCODE = '22023';
  END IF;

  UPDATE reading_notes
     SET source = 'book', book_id = v_book.id, page = p_page, percent = p_percent
   WHERE id = v_note.id
  RETURNING * INTO v_note;

  RETURN json_build_object(
    'id', v_note.id,
    'content', v_note.content,
    'book_id', v_book.id,
    'book_title', v_book.title,
    'page', v_note.page,
    'percent', v_note.percent,
    'created_at', v_note.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION mcp_move_memo_to_book(text, uuid, text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mcp_move_memo_to_book(text, uuid, text, int, int) TO anon, authenticated;

-- ─── 5. 메모 검색 결과에 퍼센트 ───────────────────────────
-- 9번(journal) 파일의 정의에 n.percent와 책 주인 확인을 더했다 (일기 제외 규칙 그대로)
CREATE OR REPLACE FUNCTION mcp_search_memos(p_token text, p_query text DEFAULT NULL, p_limit int DEFAULT 10)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
        SELECT n.id, n.content, n.source, n.source_app, n.page, n.percent, n.created_at,
               b.title AS book_title,
               (SELECT count(*)
                  FROM note_links l
                  JOIN reading_notes o ON o.id = CASE WHEN l.note_a = n.id THEN l.note_b ELSE l.note_a END
                 WHERE (l.note_a = n.id OR l.note_b = n.id) AND o.source <> 'journal') AS link_count
          FROM reading_notes n
          LEFT JOIN books b ON b.id = n.book_id AND b.user_id = v_uid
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

REVOKE ALL ON FUNCTION mcp_search_memos(text, text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mcp_search_memos(text, text, int) TO anon, authenticated;

COMMIT;

-- 새 칸·함수를 API가 바로 알아보게 한다
NOTIFY pgrst, 'reload schema';
