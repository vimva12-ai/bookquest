// 이 파일이 하는 일: Supabase DB 테이블과 1:1 대응하는 TypeScript 타입 정의

// 장르 ID — 4가지 스탯과 연결됨
export type Genre = "wisdom" | "empathy" | "insight" | "creation";

// 책 상태
export type BookStatus = "reading" | "complete" | "wishlist";

// 장비 부위 ID
export type EquipmentSlot = "helmet" | "armor" | "cloak" | "weapon" | "shield" | "boots";

// 장비 등급 ID
export type EquipmentTier =
  | "iron"
  | "bronze"
  | "silver"
  | "gold"
  | "platinum"
  | "master"
  | "challenger";

// ─── 테이블 타입 ───────────────────────────────────────

export interface UserProfile {
  id: string;
  nickname: string;
  level: number;
  exp: number;
  gold: number;
  selected_title_id: string;
  // 마지막으로 읽은 날(last_read_date)까지 이어진 연속 일수 — 페이지를 기록할 때 AppShell.saveStreak가 다시 세어 저장한다.
  // ⚠️ 화면·칭호·업적에 이 값을 그대로 쓰지 말 것: 그 뒤로 쉬어도 줄지 않는다. readingStreak(logs, today)로 센다 (src/lib/reading/streak.ts)
  streak: number;
  last_read_date: string | null;
  created_at: string;
  journal_ai?: boolean; // 일기 본문을 AI(자동 태그·주간 회고)에 보낼지 — 계정 설정 (journal 마이그레이션 전에는 없음)
}

export interface UserStats {
  user_id: string;
  wisdom: number;
  empathy: number;
  insight: number;
  creation: number;
}

export interface Book {
  id: string;
  user_id: string;
  title: string;
  author: string;
  genre: Genre;
  total_pages: number;
  read_pages: number;
  status: BookStatus;
  completed_at: string | null;
  created_at: string;
  // 카카오 API 연동 후 추가된 컬럼
  isbn?: string | null;
  publisher?: string | null;
  cover_url?: string | null;
  description?: string | null;
  // 완독 목표 날짜
  target_date?: string | null;
}

// 커뮤니티 페이지 정보 (ISBN 기준 공유)
export interface CommunityBookInfo {
  isbn: string;
  title: string;
  total_pages: number;
  page_entries: Array<{ pages: number; count: number }>;
  contributor_count: number;
  created_at: string;
  updated_at: string;
}

export interface ReadingLog {
  id: string;
  user_id: string;
  book_id: string | null;  // 책 삭제 시 null로 변경됨 (SET NULL)
  genre: Genre | null;     // 스탯 계산에 사용 (책 삭제 후에도 유지)
  date: string;
  pages_read: number;
  from_page: number;
  to_page: number;
  created_at: string;
}

export interface UserEquipment {
  user_id: string;
  helmet: EquipmentTier | null;
  armor: EquipmentTier | null;
  cloak: EquipmentTier | null;
  weapon: EquipmentTier | null;
  shield: EquipmentTier | null;
  boots: EquipmentTier | null;
}

export interface UserTitle {
  id: string;
  user_id: string;
  title_id: string;
  unlocked_at: string;
}

// 메모 출처: 'book' = 책 정보(MemoModal)에서 작성, 'external' = 외부 앱·노트 탭에서 추가,
// 'journal' = 기록 탭의 하루 기록(일기). 일기는 비공개 고정 + 커넥터에서 보이지 않는다 (supabase-migration-journal.sql)
export type NoteSource = "book" | "external" | "journal";

export interface ReadingNote {
  id: string;
  user_id: string;
  book_id: string | null;   // 외부 메모는 null
  content: string;
  page: number | null;
  // 전자책 위치(0~100 정수). page와 둘 중 하나만. supabase-migration-memo-move-percent.sql 적용 전에는 칸이 없어 undefined
  percent?: number | null;
  is_public: boolean;
  source: NoteSource;
  source_app: string | null; // 외부 메모를 보낸 앱 ('manual' | 'claude' | 'pickle' | ...)
  // 자동/직접 태그 (# 없이). supabase-migration-book-memo-tags.sql 적용 전에는 칸이 없어 undefined
  tags?: string[] | null;
  // 일기만: 그 일기의 날짜(로컬 YYYY-MM-DD)와 기분 1~5. supabase-migration-journal.sql 적용 전에는 칸이 없어 undefined
  record_date?: string | null;
  mood?: number | null;
  // 아래 셋은 supabase-migration-memo-tools.sql 적용 전에는 칸이 없어 undefined
  pinned_at?: string | null; // 맨 위에 고정한 시각
  rev?: number; // 글·기분·사진이 바뀔 때마다 DB가 1씩 올린다. 열었을 때의 rev 그대로일 때만 고쳐서 다른 기기의 글을 덮지 않는다
  photos?: string[]; // 붙인 사진의 Storage 경로 (src/lib/note-photos.ts)
  created_at: string;
}

// 지운 메모·일기 (note_trash). 메모를 지우면 DB 트리거가 넣는다. 30일이 지나면 완전히 지운다
export interface TrashedNote {
  id: string;
  user_id: string;
  note: ReadingNote;
  links: string[];
  book_title: string | null;
  photos: string[];
  deleted_at: string;
}

// AI 주간 회고 (weekly_reviews). 주(월요일 시작)마다 1개
export interface WeeklyReviewContent {
  summary: string;
  highlights: { date: string | null; text: string }[];
  moodTrend: string | null;
  keywords: string[];
  suggestion: string;
}

export interface WeeklyReview {
  user_id: string;
  week_start: string;
  content: WeeklyReviewContent;
  facts: unknown;
  model: string | null;
  created_at: string;
  updated_at: string;
}

// 메모 간 링크 (방향 없음). 항상 note_a < note_b 순서로 저장
export interface NoteLink {
  id: string;
  user_id: string;
  note_a: string;
  note_b: string;
  created_at: string;
}

// ─── 앱 내부에서 쓰는 복합 타입 ─────────────────────────

// 캐릭터 탭 전체 데이터
export interface CharacterData {
  profile: UserProfile;
  stats: UserStats;
  equipment: UserEquipment;
  titles: UserTitle[];
}
