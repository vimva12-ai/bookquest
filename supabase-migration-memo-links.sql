-- 메모 분류(책 메모 / 외부 메모) + 메모 간 링크
-- ⚠️ 이 SQL을 Supabase SQL Editor에서 먼저 실행한 뒤 앱 코드를 배포해야 한다.
--    (코드가 reading_notes.source / note_links를 조회하므로 순서가 바뀌면 메모 퀘스트·링크가 동작하지 않음)
-- 여러 번 실행해도 안전하도록 IF NOT EXISTS / DROP ... IF EXISTS로 작성

-- ── 1) 외부 메모는 책이 없으므로 book_id NULL 허용 ─────────────
ALTER TABLE reading_notes ALTER COLUMN book_id DROP NOT NULL;

-- ── 2) 메모 출처 ─────────────────────────────────────────────
-- source: 'book' = 책 정보(MemoModal)에서 쓴 메모, 'external' = 외부 앱·노트 탭에서 온 메모
-- 기존 메모는 DEFAULT로 전부 'book'이 된다 → 기존 책 메모 저장 코드는 수정 불필요
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'book';
-- source_app: 외부 메모를 보낸 앱 ('manual' = 노트 탭에서 직접 입력, 이후 'claude' / 'pickle' / 'shortcut' 등)
ALTER TABLE reading_notes ADD COLUMN IF NOT EXISTS source_app text;

-- 책 메모는 book_id 필수, 외부 메모는 book_id 없음
ALTER TABLE reading_notes DROP CONSTRAINT IF EXISTS reading_notes_source_check;
ALTER TABLE reading_notes ADD CONSTRAINT reading_notes_source_check CHECK (
  (source = 'book' AND book_id IS NOT NULL)
  OR (source = 'external' AND book_id IS NULL)
);

CREATE INDEX IF NOT EXISTS reading_notes_user_source_idx ON reading_notes (user_id, source);

-- ── 3) 메모 간 링크 (방향 없음) ───────────────────────────────
-- 같은 쌍이 (A,B)/(B,A)로 중복 저장되지 않도록 항상 note_a < note_b 순서로 저장한다
-- (클라이언트 src/lib/notes.ts의 orderPair가 정렬)
CREATE TABLE IF NOT EXISTS note_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  note_a     uuid NOT NULL REFERENCES reading_notes(id) ON DELETE CASCADE,
  note_b     uuid NOT NULL REFERENCES reading_notes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT note_links_order CHECK (note_a < note_b),
  CONSTRAINT note_links_unique UNIQUE (note_a, note_b)
);

-- note_a 조회는 UNIQUE 인덱스가 담당, note_b·user_id는 별도 인덱스
CREATE INDEX IF NOT EXISTS note_links_note_b_idx ON note_links (note_b);
CREATE INDEX IF NOT EXISTS note_links_user_idx ON note_links (user_id);

-- ── 4) RLS: 본인 링크만, 그리고 양쪽 메모 모두 본인 소유일 때만 생성 가능 ──
ALTER TABLE note_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "본인 메모 링크만 접근" ON note_links;
CREATE POLICY "본인 메모 링크만 접근" ON note_links
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM reading_notes n WHERE n.id = note_a AND n.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM reading_notes n WHERE n.id = note_b AND n.user_id = auth.uid())
  );
