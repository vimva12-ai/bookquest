-- 메모·일기 도구: 고정 · 휴지통(30일) · 동시 수정 알림 · 사진
-- 전제: supabase-migration-memo-move-percent.sql(11번)까지 적용 완료
-- 적용: Supabase 대시보드 → SQL Editor → 이 파일 전체를 붙여 넣고 Run. 여러 번 실행해도 안전하다.
-- ⚠️ 앱 코드를 배포하기 전에 먼저 실행한다. 예전 코드는 실행한 뒤에도 그대로 동작한다
--    (예전 코드로 지운 메모도 휴지통에 담긴다). 새 코드는 실행하기 전이면 고정·사진·휴지통을 숨긴다.
--
-- 바뀌는 점
--   1) reading_notes.pinned_at: 맨 위에 고정한 시각 (NULL = 고정 안 함)
--   2) reading_notes.rev: 글·기분·사진이 바뀔 때마다 1씩 오르는 번호. 화면은 "내가 열었을 때의 번호 그대로일 때만" 고쳐서
--      다른 기기에서 먼저 고친 글을 덮어쓰지 않는다. 태그·고정·공개·위치만 바뀌면 오르지 않는다
--   3) reading_notes.photos: 붙인 사진의 Storage 경로 (버킷 note-photos)
--   4) note_trash: 지운 메모·일기. 지우는 코드가 어디에 있든(앱·책 삭제·대시보드) 트리거가 담는다.
--      지운 메모가 reading_notes에 남지 않으므로 목록·커넥터·AI·퀘스트는 고칠 것이 없다
--   5) restore_note(): 되돌리기 / empty_note_trash(): 완전히 지우기 (30일 지난 것 또는 고른 것)
--   6) Storage 비공개 버킷 note-photos + 본인 폴더만 쓰는 정책 + unused_note_photos(): 오래(90일) 아무 데도 안 붙은 사진 찾기
BEGIN;

-- ─── 1. reading_notes 새 칸 ───────────────────────────────
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS rev integer NOT NULL DEFAULT 1;
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS photos text[] NOT NULL DEFAULT '{}';

-- 화면에서는 6장까지만 붙인다. 휴지통의 일기를 새 일기에 이어 붙이면 늘어날 수 있어 넉넉하게 30장까지 받는다
ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_photos_check;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_photos_check CHECK (cardinality(photos) <= 30);
-- 일기는 하루에 하나라 고정하지 않는다
ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_pinned_check;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_pinned_check CHECK (pinned_at IS NULL OR source <> 'journal');

-- 사진 경로는 "본인 폴더의 정해진 파일 이름"만 받는다 (남의 사진 경로나 이상한 글자를 적어 두지 못하게)
CREATE OR REPLACE FUNCTION check_note_photos()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM unnest(NEW.photos) AS p
     WHERE p IS NULL OR p !~ ('^' || NEW.user_id || '/[0-9a-f-]{36}_[0-9]{1,5}x[0-9]{1,5}\.jpg$')
  ) THEN
    RAISE EXCEPTION 'invalid photo path' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reading_notes_check_photos ON reading_notes;
CREATE TRIGGER reading_notes_check_photos BEFORE INSERT OR UPDATE OF photos ON reading_notes
  FOR EACH ROW EXECUTE FUNCTION check_note_photos();

-- rev는 여기서만 바꾼다 (화면이 보낸 rev 값은 무시된다)
CREATE OR REPLACE FUNCTION bump_note_rev()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.rev := OLD.rev + CASE
    WHEN (NEW.content, NEW.mood, NEW.photos) IS DISTINCT FROM (OLD.content, OLD.mood, OLD.photos) THEN 1 ELSE 0
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reading_notes_bump_rev ON reading_notes;
CREATE TRIGGER reading_notes_bump_rev BEFORE UPDATE ON reading_notes
  FOR EACH ROW EXECUTE FUNCTION bump_note_rev();

-- ─── 2. 휴지통 ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS note_trash (
  id         uuid PRIMARY KEY,                       -- 지운 메모의 id 그대로 (되돌리면 [[링크]]가 다시 이어진다)
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  note       jsonb NOT NULL,                         -- 지운 줄 전체
  links      uuid[] NOT NULL DEFAULT '{}',           -- 직접 이어져 있던 메모들
  book_title text,                                   -- 책까지 지워졌을 때 보여 줄 제목
  photos     text[] NOT NULL DEFAULT '{}',
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS note_trash_user_idx ON note_trash (user_id, deleted_at);

ALTER TABLE note_trash ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "본인 휴지통 보기" ON note_trash;
DROP POLICY IF EXISTS "본인 휴지통 지우기" ON note_trash;
CREATE POLICY "본인 휴지통 보기" ON note_trash FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "본인 휴지통 지우기" ON note_trash FOR DELETE USING (auth.uid() = user_id);
-- 넣고 고치는 것은 아래 트리거·함수만 한다
REVOKE ALL ON note_trash FROM anon, authenticated;
GRANT SELECT, DELETE ON note_trash TO authenticated;

-- 메모가 지워지기 직전에 휴지통에 담는다
CREATE OR REPLACE FUNCTION keep_deleted_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid := OLD.id;
  v_note jsonb := to_jsonb(OLD);
BEGIN
  -- 계정을 지우는 중이면 담지 않는다 (담으면 없는 사용자를 가리켜 계정 삭제가 실패한다)
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = OLD.user_id) THEN
    RETURN OLD;
  END IF;

  -- 같은 id가 이미 휴지통에 있으면(답을 못 받은 저장을 지운 뒤 다시 보낸 경우) 먼저 있던 글을 덮지 않고 새 id로 따로 담는다
  IF EXISTS (SELECT 1 FROM public.note_trash t WHERE t.id = OLD.id) THEN
    v_id := gen_random_uuid();
    v_note := jsonb_set(v_note, '{id}', to_jsonb(v_id));
  END IF;

  INSERT INTO public.note_trash (id, user_id, note, links, book_title, photos, deleted_at)
  VALUES (
    v_id,
    OLD.user_id,
    v_note,
    ARRAY(
      SELECT CASE WHEN l.note_a = OLD.id THEN l.note_b ELSE l.note_a END
        FROM public.note_links l
       WHERE l.user_id = OLD.user_id AND (l.note_a = OLD.id OR l.note_b = OLD.id)
    ),
    (SELECT b.title FROM public.books b WHERE b.id = OLD.book_id AND b.user_id = OLD.user_id),
    OLD.photos,
    now()
  );
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS reading_notes_keep_deleted ON reading_notes;
CREATE TRIGGER reading_notes_keep_deleted BEFORE DELETE ON reading_notes
  FOR EACH ROW EXECUTE FUNCTION keep_deleted_note();

-- 책을 지우면 그 책의 메모는 ON DELETE CASCADE로 지워지는데, 그때는 책이 이미 없어서 제목을 알 수 없다.
-- 책이 아직 있을 때 메모를 먼저 지워 휴지통에 제목이 남게 한다
CREATE OR REPLACE FUNCTION delete_book_notes_first()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.reading_notes WHERE book_id = OLD.id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS books_delete_notes_first ON books;
CREATE TRIGGER books_delete_notes_first BEFORE DELETE ON books
  FOR EACH ROW EXECUTE FUNCTION delete_book_notes_first();

-- ─── 3. 되돌리기 ──────────────────────────────────────────
-- 같은 id·쓴 시각·태그·고정으로 되돌리고, 남아 있는 메모와의 연결을 다시 만든다.
--   - 책이 지워졌으면 외부 메모로 되돌리고 본문 끝에 「책 제목」 p.98을 적는다
--   - 그날 새로 쓴 일기가 있으면 23505 오류를 낸다. p_merge = true면 새 일기 뒤에 이어 붙인다 (기분은 새 일기의 것을 남긴다)
-- 돌려주는 값: { id, source, merged, book_gone }
CREATE OR REPLACE FUNCTION restore_note(p_id uuid, p_merge boolean DEFAULT false)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  t public.note_trash;
  n public.reading_notes;
  v_id uuid;
  v_merged boolean := false;
  v_book_gone boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  -- 이어져 있던 두 메모를 동시에 되돌려도 서로를 놓치지 않게 한 사람의 되돌리기는 차례로 한다
  PERFORM pg_advisory_xact_lock(hashtextextended('note-trash:' || v_uid, 0));
  DELETE FROM public.note_trash WHERE id = p_id AND user_id = v_uid RETURNING * INTO t;
  IF t.id IS NULL THEN
    RAISE EXCEPTION 'not in trash' USING ERRCODE = 'P0002';
  END IF;
  n := jsonb_populate_record(NULL::public.reading_notes, t.note);
  v_id := n.id;

  IF p_merge AND n.source = 'journal' THEN
    UPDATE public.reading_notes r
       SET content = concat_ws(E'\n\n', nullif(btrim(r.content), ''), nullif(btrim(n.content), '')),
           mood = coalesce(r.mood, n.mood),
           photos = r.photos || coalesce(n.photos, '{}'),
           -- 두 태그를 합친다. 둘 다 아직 없으면(NULL) 그대로 두어 AI가 채우게 한다
           tags = CASE WHEN r.tags IS NULL AND n.tags IS NULL THEN NULL ELSE
             ARRAY(SELECT x FROM unnest(coalesce(r.tags, '{}') || coalesce(n.tags, '{}')) WITH ORDINALITY AS u(x, i) GROUP BY x ORDER BY min(i))
           END
     WHERE r.user_id = v_uid AND r.source = 'journal' AND r.record_date = n.record_date
    RETURNING r.id INTO v_id;
    v_merged := FOUND;
    v_id := coalesce(v_id, n.id);
  END IF;

  IF NOT v_merged THEN
    IF n.source = 'journal' AND EXISTS (
      SELECT 1 FROM public.reading_notes r WHERE r.user_id = v_uid AND r.source = 'journal' AND r.record_date = n.record_date
    ) THEN
      RAISE EXCEPTION 'journal exists' USING ERRCODE = '23505';
    END IF;
    -- 같은 id의 메모가 다시 만들어져 있으면 새 id로 되돌린다
    IF EXISTS (SELECT 1 FROM public.reading_notes r WHERE r.id = n.id) THEN
      n.id := gen_random_uuid();
      v_id := n.id;
    END IF;
    IF n.source = 'book' AND NOT EXISTS (SELECT 1 FROM public.books b WHERE b.id = n.book_id AND b.user_id = v_uid) THEN
      v_book_gone := true;
      n.content := concat_ws(E'\n\n', nullif(btrim(n.content), ''),
        nullif(concat_ws(' ', '「' || t.book_title || '」', 'p.' || n.page, n.percent || '%'), ''));
      n.source := 'external';
      n.source_app := coalesce(n.source_app, 'manual');
      n.book_id := NULL;
      n.page := NULL;
      n.percent := NULL;
      n.is_public := false;
    END IF;
    INSERT INTO public.reading_notes
      (id, user_id, book_id, content, page, percent, is_public, source, source_app, tags, record_date, mood, created_at, pinned_at, rev, photos)
    VALUES
      (n.id, v_uid, n.book_id, n.content, n.page, n.percent, n.is_public, n.source, n.source_app, n.tags, n.record_date, n.mood,
       n.created_at, n.pinned_at, coalesce(n.rev, 1), coalesce(n.photos, '{}'));
  END IF;

  INSERT INTO public.note_links (user_id, note_a, note_b)
  SELECT v_uid, least(v_id, o.id), greatest(v_id, o.id)
    FROM public.reading_notes o
   WHERE o.id = ANY (t.links) AND o.user_id = v_uid AND o.id <> v_id
  ON CONFLICT (note_a, note_b) DO NOTHING;
  -- 이어져 있던 상대도 휴지통에 있으면, 나중에 그 메모를 되돌릴 때 이어지게 적어 둔다
  UPDATE public.note_trash
     SET links = array_append(links, v_id)
   WHERE user_id = v_uid AND id = ANY (t.links) AND NOT (v_id = ANY (links));

  RETURN json_build_object('id', v_id, 'source', n.source, 'merged', v_merged, 'book_gone', v_book_gone);
END;
$$;

-- ─── 4. 완전히 지우기 ─────────────────────────────────────
-- p_ids가 없으면 30일 지난 것만(서버 시계 기준 — 기기 시계가 틀려도 일찍 지우지 않게), 있으면 그것만 지운다.
-- p_seen = 화면이 보고 있던 것 중 가장 늦게 지운 시각. 그 뒤에 휴지통에 들어온 것은 지우지 않는다
--   (화면을 열어 둔 사이 다른 기기에서 되돌려 고친 뒤 다시 지운 메모는 id가 같아도 화면에서 본 글이 아니다)
-- 지운 줄의 사진 경로를 돌려준다 → 화면이 Storage에서 파일을 지운다
CREATE OR REPLACE FUNCTION empty_note_trash(p_ids uuid[] DEFAULT NULL, p_seen timestamptz DEFAULT NULL)
RETURNS text[]
LANGUAGE sql
SET search_path = ''
AS $$
  WITH gone AS (
    DELETE FROM public.note_trash
     WHERE user_id = auth.uid()
       AND CASE WHEN p_ids IS NULL THEN deleted_at < now() - interval '30 days' ELSE id = ANY (p_ids) AND deleted_at <= coalesce(p_seen, now()) END
    RETURNING photos
  )
  SELECT coalesce(array_agg(p), '{}') FROM gone, unnest(gone.photos) AS p;
$$;

REVOKE ALL ON FUNCTION restore_note(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION empty_note_trash(uuid[], timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION restore_note(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION empty_note_trash(uuid[], timestamptz) TO authenticated;

-- ─── 5. 사진 보관함 (비공개) ──────────────────────────────
-- 파일 이름: {계정 id}/{uuid}_{가로}x{세로}.jpg, 목록용 작은 그림은 같은 이름 끝에 _s.jpg
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('note-photos', 'note-photos', false, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 메모·일기·휴지통에 붙어 있는 사진인지 (작은 그림은 큰 그림의 이름으로 본다)
CREATE OR REPLACE FUNCTION note_photo_in_use(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.reading_notes r
                  WHERE r.user_id = auth.uid() AND regexp_replace(p_name, '_s\.jpg$', '.jpg') = ANY (r.photos))
      OR EXISTS (SELECT 1 FROM public.note_trash t
                  WHERE t.user_id = auth.uid() AND regexp_replace(p_name, '_s\.jpg$', '.jpg') = ANY (t.photos));
$$;
REVOKE ALL ON FUNCTION note_photo_in_use(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION note_photo_in_use(text) TO authenticated;

-- 올린 지 90일이 넘었는데 메모·휴지통 어디에도 없는 파일 — 쓰다 만 메모의 사진, 메모에서 뺀 사진, 지우다 실패한 사진.
-- 화면은 사진을 빼도 파일을 바로 지우지 않고(다른 탭의 임시 저장이나 되돌리기에서 아직 쓸 수 있다) 여기서 나온 것만 치운다
-- (쓰다 만 글은 기기에만 있어서 DB가 알 수 없다 → 넉넉히 90일을 두고, 화면은 자기 기기의 임시 저장에 든 사진을 빼고 지운다)
CREATE OR REPLACE FUNCTION unused_note_photos()
RETURNS text[]
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(array_agg(f.name), '{}') FROM (
    SELECT o.name FROM storage.objects o
     WHERE o.bucket_id = 'note-photos'
       AND (storage.foldername(o.name))[1] = auth.uid()::text
       AND o.created_at < now() - interval '90 days'
       AND NOT public.note_photo_in_use(o.name)
     LIMIT 200
  ) f;
$$;
REVOKE ALL ON FUNCTION unused_note_photos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION unused_note_photos() TO authenticated;

DROP POLICY IF EXISTS "본인 메모 사진 보기" ON storage.objects;
DROP POLICY IF EXISTS "본인 메모 사진 올리기" ON storage.objects;
DROP POLICY IF EXISTS "안 쓰는 메모 사진 지우기" ON storage.objects;
CREATE POLICY "본인 메모 사진 보기" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'note-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "본인 메모 사진 올리기" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'note-photos' AND (storage.foldername(name))[1] = auth.uid()::text);
-- 아직 메모나 휴지통에 붙어 있는 사진은 화면이 실수로 지우려 해도 지워지지 않는다
CREATE POLICY "안 쓰는 메모 사진 지우기" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'note-photos' AND (storage.foldername(name))[1] = auth.uid()::text AND NOT public.note_photo_in_use(name));

COMMIT;

-- 새 칸·함수를 API가 바로 알아보게 한다
NOTIFY pgrst, 'reload schema';
