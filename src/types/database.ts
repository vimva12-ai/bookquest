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
  streak: number;
  last_read_date: string | null;
  created_at: string;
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

export interface UserAchievement {
  id: string;
  user_id: string;
  achievement_id: string;
  achieved_at: string;
}

export interface UserQuest {
  id: string;
  user_id: string;
  quest_type: "daily" | "weekly" | "monthly";
  quest_id: string;
  progress: number;
  total: number;
  completed: boolean;
  period_start: string;
  created_at: string;
}

// 메모 출처: 'book' = 책 정보(MemoModal)에서 작성, 'external' = 외부 앱·노트 탭에서 추가
export type NoteSource = "book" | "external";

export interface ReadingNote {
  id: string;
  user_id: string;
  book_id: string | null;   // 외부 메모는 null
  content: string;
  page: number | null;
  is_public: boolean;
  source: NoteSource;
  source_app: string | null; // 외부 메모를 보낸 앱 ('manual' | 'claude' | 'pickle' | ...)
  created_at: string;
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
