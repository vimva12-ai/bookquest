// 이 파일이 하는 일: 전체 앱 UI 셸 — 화면 이동(다섯 메뉴·상세 화면·뒤로), 상태 관리, 게임 로직 연결
"use client";

import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { BottomNav, type TabId } from "@/components/ui/BottomNav";
import { Toast } from "@/components/ui/kit";
import { TodayTab } from "@/components/today/TodayTab";
import { LibraryTab } from "@/components/tabs/LibraryTab";
import { BookDetail } from "@/components/library/BookDetail";
import { ReadingLogSheet } from "@/components/library/ReadingLogSheet";
import { RewardSheet } from "@/components/library/RewardSheet";
import type { RecordView } from "@/components/tabs/RecordTab";
import {
  addUnpaid,
  readPendingLog,
  readUnpaid,
  removeUnpaid,
  updateUnpaid,
  writePendingLog,
  type Money,
  type PendingLog,
} from "@/lib/game/unpaid";
import { trySave } from "@/lib/supabase/try-save";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { SHARED_SLOT, addToDraft } from "@/components/notes/memo-draft";
import { moveShared, rememberUser } from "@/lib/shared-note";
import { getLevelFromExp } from "@/lib/game/exp";
import { toLocalDateStr } from "@/lib/date";
import { useToday } from "@/components/record/useToday";
import { statsFromLogs, tierIndex } from "@/lib/game/stats";
import { loadAllBookNotes, loadAllLogs } from "@/lib/reading/load-logs";
import { latestRun, longestStreak, readDatesOf, readingStreak } from "@/lib/reading/streak";
import { readingReward, type RecordedReading, type RecordResult } from "@/lib/reading/progress";
import { createSerialQueue } from "@/lib/serial-queue";
import { withTimeout } from "@/lib/supabase/fetch-all";
import { useBackEntries } from "@/lib/back-stack";
import {
  buildTitleContext,
  getNewlyUnlockedTitles,
} from "@/lib/game/titles";
import {
  generateQuests,
  applyQuestProgress,
  DEFAULT_USER_READING_STATS,
} from "@/lib/game/quests";
import type { AchievementStats } from "@/lib/game/achievements";
import type {
  Book,
  CharacterData,
  EquipmentSlot,
  EquipmentTier,
  ReadingLog,
  ReadingNote,
  UserEquipment,
} from "@/types/database";

// 첫 화면은 항상 "오늘"이라 다른 화면은 첫 화면 JS에서 뺀다 (통계의 Recharts, 노트의 d3-force가 특히 무겁다).
// 대신 첫 화면이 뜬 뒤 미리 받아 두어(아래 useEffect) 메뉴를 누를 때는 기다리지 않게 한다.
const loadNotesTab = () => import("@/components/tabs/NotesTab");
const loadRecordTab = () => import("@/components/tabs/RecordTab");
const loadAdventureTab = () => import("@/components/tabs/AdventureTab");
const loadShopTab = () => import("@/components/tabs/ShopTab");
const loadAchievementsTab = () => import("@/components/tabs/AchievementsTab");
const loadStatsTab = () => import("@/components/tabs/StatsTab"); // RecordTab이 나중에 불러오는 것을 미리 받아 둔다
const loadMemoModal = () => import("@/components/tabs/MemoModal");
const loadNoteViewer = () => import("@/components/notes/NoteViewer");
const loadQuickMemo = () => import("@/components/notes/QuickMemo");
const loadUndoDelete = () => import("@/components/notes/UndoDelete");
const loadSettings = () => import("@/components/ui/SettingsSheet");
const loadWidgetConnect = () => import("@/components/WidgetConnectModal");

function ScreenLoading() {
  return (
    <div className="animate-pulse pt-6" aria-busy="true">
      <p className="sr-only">불러오는 중…</p>
      <div className="h-7 w-28 bg-wash" />
      <div className="mt-8 h-40 bg-wash" />
    </div>
  );
}
const NotesTab = dynamic(() => loadNotesTab().then((m) => m.NotesTab), { loading: ScreenLoading });
const RecordTab = dynamic(() => loadRecordTab().then((m) => m.RecordTab), { loading: ScreenLoading });
const AdventureTab = dynamic(() => loadAdventureTab().then((m) => m.AdventureTab), { loading: ScreenLoading });
const ShopTab = dynamic(() => loadShopTab().then((m) => m.ShopTab), { loading: ScreenLoading });
const AchievementsTab = dynamic(() => loadAchievementsTab().then((m) => m.AchievementsTab), { loading: ScreenLoading });
// 창은 loading을 꼭 준다 — 없으면 처음 열 때 받아 오는 동안 화면 전체가 loading.tsx(뼈대 화면)로 바뀐다
const nothingYet = () => null; // (next/dynamic의 설정은 { } 로 바로 적어야 한다 — 변수로 넘기면 빌드 오류)
const MemoModal = dynamic(() => loadMemoModal().then((m) => m.MemoModal), { loading: nothingYet });
const NoteViewer = dynamic(() => loadNoteViewer().then((m) => m.NoteViewer), { loading: nothingYet });
const QuickMemo = dynamic(() => loadQuickMemo().then((m) => m.QuickMemo), { loading: nothingYet });
const UndoDelete = dynamic(() => loadUndoDelete().then((m) => m.UndoDelete), { loading: nothingYet });
const SettingsSheet = dynamic(() => loadSettings().then((m) => m.SettingsSheet), { loading: nothingYet });
const WidgetConnectModal = dynamic(() => loadWidgetConnect().then((m) => m.WidgetConnectModal), { loading: nothingYet });

// ─── 화면 이동 ───────────────────────────────────────────
// 화면을 차례로 쌓아 둔다: 맨 아래는 항상 "오늘", 맨 위가 지금 보이는 화면. 휴대폰 "뒤로"는 맨 위 하나를 걷어 낸다.
type Route =
  | { screen: "today" }
  | { screen: "library" }
  | { screen: "book"; bookId: string }
  // date: 일기에서 볼 날짜 (null = 오늘). pushed: 메뉴가 아니라 다른 화면의 버튼으로 들어왔다 → "뒤로" 버튼을 보여 준다
  | { screen: "record"; view: RecordView; date: string | null; pushed?: boolean }
  | { screen: "notes"; view: "list" }
  | { screen: "notes"; view: "map" }
  | { screen: "adventure" }
  | { screen: "shop"; slot?: EquipmentSlot }
  | { screen: "achievements" };

const TAB_OF: Record<Route["screen"], TabId> = {
  today: "today",
  library: "library",
  book: "library",
  record: "record",
  notes: "notes",
  adventure: "adventure",
  shop: "adventure",
  achievements: "adventure",
};

function firstRouteOf(tab: TabId): Route {
  if (tab === "record") return { screen: "record", view: "journal", date: null };
  if (tab === "notes") return { screen: "notes", view: "list" };
  return { screen: tab };
}

const SAVE_TIMEOUT_MS = 15_000; // 사용자가 기다리는 저장 요청 하나의 제한 시간
const LOCK_WAIT_MS = 30_000; // 다른 창이 저장을 끝내기를 기다리는 시간
const AFTER_SAVE_WAIT_MS = 6_000; // 저장 뒤 능력치·칭호 계산을 기다리는 시간. 넘으면 결과 화면 없이 뒤에서 마저 한다

interface Props {
  initialCharacter: CharacterData;
  initialBooks: Book[];
  initialLogs: ReadingLog[];
  /** false면 initialLogs가 전부가 아니다 (Supabase 응답 한도를 넘었거나 조회 실패) → 화면이 뜬 뒤 나머지를 이어서 받는다 */
  initialLogsComplete?: boolean;
  userId: string;
  /** 안드로이드 위젯이 /?widget-connect=1 로 앱을 열었을 때 true */
  openWidgetConnect?: boolean;
  /** 서버가 첫 화면을 그릴 때 쓴 "오늘"(YYYY-MM-DD) — useToday가 화면을 이어받을 때 같은 값을 쓴다 */
  serverToday?: string;
}

export function AppShell({
  initialCharacter,
  initialBooks,
  initialLogs,
  initialLogsComplete = true,
  userId,
  openWidgetConnect = false,
  serverToday,
}: Props) {
  const supabase = getSupabaseBrowserClient();
  // 화면에 그리는 "오늘"은 이 값만 쓴다 (서재의 N일 남음, 오늘의 퀘스트). 자정이 지나면 저절로 바뀐다
  const today = useToday(serverToday);
  const [character, setCharacter] = useState(initialCharacter);
  const [books, setBooks] = useState(initialBooks);
  const [logs, setLogs] = useState(initialLogs);
  // logs가 이 사용자의 기록 "전부"인지. 첫 화면에는 최근 것만 왔을 수 있다 (Supabase 응답 한도 — CLAUDE.md Critical Rules #7)
  const [logsComplete, setLogsComplete] = useState(initialLogsComplete);
  const [notes, setNotes] = useState<ReadingNote[]>([]);
  const [widgetConnectOpen, setWidgetConnectOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loggingBookId, setLoggingBookId] = useState<string | null>(null); // 쪽수 입력 창
  const [recorded, setRecorded] = useState<RecordedReading | null>(null); // 능력치 상승·완독·레벨 업 화면
  const [memoOpen, setMemoOpen] = useState<{ bookId: string; startWriting: boolean } | null>(null);
  const [viewer, setViewer] = useState<{ kind: "note"; id: string } | { kind: "book"; bookId: string } | null>(null);
  const [quickSlot, setQuickSlot] = useState<string | null>(null); // 빠른 메모·공유받은 글 창 (임시 저장 칸 이름)
  const [toast, setToast] = useState<{ text: string; sub?: string } | null>(null);

  // 저장하는 동안 화면이 다시 그려져도 항상 최신 값으로 계산하려고 ref로도 들고 있는다
  const characterRef = useRef(initialCharacter);
  const booksRef = useRef(initialBooks);
  useEffect(() => {
    characterRef.current = character;
    booksRef.current = books;
  }, [character, books]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  // 안드로이드 위젯이 /?widget-connect=1 로 열었을 때: 주소에서 그 표시를 먼저 떼고 창을 연다.
  // (창을 연 뒤나 닫을 때 떼면 "뒤로"용으로 쌓은 기록 아래에 원래 주소가 남아, 새로고침할 때마다 창이 다시 뜬다)
  useEffect(() => {
    if (!openWidgetConnect) return;
    const timer = setTimeout(() => {
      window.history.replaceState(window.history.state, "", window.location.pathname);
      setWidgetConnectOpen(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [openWidgetConnect]);

  // 다른 앱에서 "공유"로 보낸 글(/share가 적어 둔 것)이 있으면 메모 창에 넣어 연다 — 저장은 직접 누른다
  useEffect(() => {
    const timer = setTimeout(() => {
      rememberUser(userId);
      const { moved, failed } = moveShared(userId, (text) => addToDraft(userId, SHARED_SLOT, text));
      if (moved > 0) setQuickSlot(SHARED_SLOT);
      if (failed > 0) setToast({ text: "공유받은 글을 넣지 못했어요. 기기의 저장 공간을 비우고 앱을 다시 열어 주세요" });
    }, 0);
    return () => clearTimeout(timer);
  }, [userId]);
  // 휴지통의 30일 지난 기록과 어디에도 붙지 않은 사진 치우기 (첫 화면이 다 뜬 뒤에, 새로고침 전까지 한 번)
  useEffect(() => {
    const timer = setTimeout(() => void import("@/lib/note-trash").then((m) => m.cleanOldTrash()).catch(() => {}), 8000);
    return () => clearTimeout(timer);
  }, []);

  // ── 화면 이동 ──
  const [routes, setRoutes] = useState<Route[]>([{ screen: "today" }]);
  const route = routes[routes.length - 1];
  const scrolls = useRef<number[]>([]); // 화면 깊이별로 마지막에 보던 스크롤 위치
  const open = useCallback((next: Route) => {
    scrolls.current[scrolls.current.length] = window.scrollY;
    setRoutes((prev) => [...prev, next]);
  }, []);
  const back = useCallback(() => setRoutes((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev)), []);
  const goTab = useCallback((tab: TabId) => {
    // 지금 보고 있는 메뉴를 다시 누르면 그 메뉴의 첫 화면 맨 위로
    scrolls.current = tab === "today" ? [] : [0];
    setRoutes(tab === "today" ? [{ screen: "today" }] : [{ screen: "today" }, firstRouteOf(tab)]);
    window.scrollTo(0, 0);
  }, []);
  // 기록 화면 안에서 보기(일기·타임라인…)나 날짜를 바꾼다 — 새 화면을 쌓지 않는다
  const updateRecord = useCallback((change: { view?: RecordView; date?: string | null }) => {
    setRoutes((prev) => prev.map((r, i) => (i === prev.length - 1 && r.screen === "record" ? { ...r, ...change } : r)));
  }, []);
  useBackEntries(routes.length - 1, back, true);

  // 새 화면을 열면 맨 위부터, 뒤로 오면 보던 자리로
  const depthRef = useRef(1);
  useLayoutEffect(() => {
    const cameBack = routes.length < depthRef.current;
    const wentIn = routes.length > depthRef.current;
    depthRef.current = routes.length;
    if (wentIn) window.scrollTo(0, 0);
    else if (cameBack) {
      window.scrollTo(0, scrolls.current[routes.length - 1] ?? 0);
      scrolls.current.length = routes.length - 1;
    }
  }, [routes]);

  const openBook = useCallback((bookId: string) => open({ screen: "book", bookId }), [open]);
  const openLog = useCallback((book: Book) => setLoggingBookId(book.id), []);
  const openMemo = useCallback((book: Book, startWriting = false) => setMemoOpen({ bookId: book.id, startWriting }), []);
  const openStats = useCallback(() => open({ screen: "record", view: "stats", date: null, pushed: true }), [open]);
  const openDay = useCallback(
    (date: string) => open({ screen: "record", view: "journal", date: date >= today ? null : date, pushed: true }),
    [open, today]
  );
  const openShop = useCallback((slot?: EquipmentSlot) => open({ screen: "shop", slot }), [open]);
  const openAchievements = useCallback(() => open({ screen: "achievements" }), [open]);

  // 첫 화면이 뜬 뒤 다른 화면 코드를 미리 받아 둔다 (첫 화면 로딩과 겹치지 않게 조금 늦춤)
  useEffect(() => {
    const timer = setTimeout(() => {
      // 미리 받기는 실패해도 괜찮다(오프라인·배포 직후 등) — 탭을 열 때 다시 받는다
      for (const load of [
        loadMemoModal, loadRecordTab, loadStatsTab, loadNotesTab, loadNoteViewer, loadQuickMemo,
        loadAdventureTab, loadShopTab, loadAchievementsTab, loadSettings,
      ]) {
        (load() as Promise<unknown>).catch(() => {});
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  // 책 목록 새로고침 — 늦게 도착한 옛 목록이 최신 목록이나 방금 저장한 쪽수를 되돌리지 않게 순서를 확인한다
  const booksRequestRef = useRef(0); // 조회를 시작한 순서
  const booksAppliedRef = useRef(0); // 화면에 반영한 조회의 순서
  const bookWritesRef = useRef(0); // 이 화면에서 책 위치를 저장한 횟수
  const refreshBooks = useCallback(async () => {
    for (let tries = 0; tries < 5; tries++) {
      const request = ++booksRequestRef.current;
      const writes = bookWritesRef.current;
      // 시간 제한을 둔다 — 저장을 마무리하면서 기다리는 곳이 있어서, 답이 안 오면 다음 저장까지 막힌다
      const res = await trySave<Book>(
        (signal) =>
          supabase.from("books").select("*").eq("user_id", userId).order("created_at", { ascending: false }).abortSignal(signal),
        SAVE_TIMEOUT_MS
      );
      if (res.state !== "done" || request < booksAppliedRef.current) return;
      const data = res.rows;
      if (writes !== bookWritesRef.current) continue; // 받는 사이에 쪽수를 저장했다 → 다시 받는다
      booksAppliedRef.current = request;
      booksRef.current = data;
      setBooks(data);
      return;
    }
  }, [supabase, userId]);

  // 독서 기록 새로고침 (퀘스트 진행도 갱신용) — Supabase 응답 한도(기본 1000줄)를 넘어도 끝까지 받는다.
  // 전부 받았을 때만 화면에 반영하고 그 목록을 돌려준다. 전부 받지 못했으면 null (화면은 그대로 둔다)
  const logsRequestRef = useRef(0); // 조회를 시작한 순서
  const logsAppliedRef = useRef(0); // 화면에 반영한 조회의 순서
  const refreshLogs = useCallback(async (): Promise<ReadingLog[] | null> => {
    const request = ++logsRequestRef.current;
    const all = await loadAllLogs(supabase, userId);
    // 더 늦게 시작한 조회가 이미 화면에 반영됐으면, 늦게 끝난 옛 결과로 덮어쓰지 않는다
    if (all && request > logsAppliedRef.current) {
      logsAppliedRef.current = request;
      setLogs(all);
      setLogsComplete(true);
    }
    return all;
  }, [supabase, userId]);

  // 첫 화면에 온 기록이 전부가 아니면(한도를 넘어 최근 것만 왔거나 조회 실패) 나머지를 이어서 받는다.
  // 그것도 실패하면 앱으로 돌아오거나 인터넷이 다시 연결될 때 다시 시도한다 (전부 받으면 더 시도하지 않는다)
  useEffect(() => {
    if (logsComplete) return;
    refreshLogs();
    const retry = () => {
      if (document.visibilityState === "visible") refreshLogs();
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [logsComplete, refreshLogs]);

  // 메모 새로고침 (퀘스트 연동용) — 책 메모만 집계. 외부 메모는 퀘스트·EXP에 반영하지 않음.
  // 응답 한도(기본 1000줄)를 넘어도 끝까지 받는다. 전부 받지 못했으면 화면은 그대로 둔다
  const notesRequestRef = useRef(0); // 조회를 시작한 순서
  const notesAppliedRef = useRef(0); // 화면에 반영한 조회의 순서
  const refreshNotes = useCallback(async () => {
    const request = ++notesRequestRef.current;
    const all = await loadAllBookNotes(supabase, userId);
    // 더 늦게 시작한 조회가 이미 화면에 반영됐으면, 늦게 끝난 옛 결과로 덮어쓰지 않는다
    if (all && request > notesAppliedRef.current) {
      notesAppliedRef.current = request;
      setNotes(all);
    }
  }, [supabase, userId]);

  // 초기 메모 로드
  useEffect(() => { refreshNotes(); }, [refreshNotes]);

  // 스탯 다시 계산해 저장 (reading_logs를 장르별로 더한다).
  // ⚠️ 반드시 "전부 받은" 기록(refreshLogs가 돌려준 목록)만 넘길 것 — 일부만으로 계산하면 스탯이 줄어든 채 저장된다
  const saveStats = useCallback(async (allLogs: ReadingLog[]): Promise<boolean> => {
    const newStats = statsFromLogs(allLogs);
    // 시간 제한을 둔다 — 응답이 오지 않는 저장 하나가 차례를 기다리는 다음 기록 처리를 계속 막지 않게
    let saved = false;
    try {
      const { error } = await withTimeout(
        async (signal) => await supabase.from("user_stats").update(newStats).eq("user_id", userId).abortSignal(signal)
      );
      saved = !error;
    } catch {
      // 시간 초과 — 저장됐는지 알 수 없다
    }
    // 저장을 확인하지 못했으면 화면도 바꾸지 않는다 (화면과 DB가 어긋나지 않게). 다음에 기록할 때 다시 계산된다
    if (!saved) return false;
    setCharacter((prev) => ({ ...prev, stats: { ...prev.stats, ...newStats } }));
    return true;
  }, [supabase, userId]);

  // 연속 독서 일수를 다시 세어 저장 (users.streak = 마지막으로 읽은 날까지 이어진 날 수, users.last_read_date = 그 마지막 날).
  // 예전처럼 저장된 값에 +1 하지 않는다 — 하루를 건너뛰어도 끊기지 않고 계속 올라갔다. 기록 날짜로 처음부터 다시 센다.
  // 화면은 이 저장값이 아니라 readingStreak(logs, today)로 그린다 (저장값은 "마지막으로 읽은 날" 기준이라 그 뒤로 쉬어도 줄지 않는다).
  // ⚠️ saveStats와 같다 — 반드시 "전부 받은" 기록만 넘길 것
  const saveStreak = useCallback(async (allLogs: ReadingLog[]) => {
    const { lastReadDate, days } = latestRun(readDatesOf(allLogs));
    let saved = false;
    try {
      const { error } = await withTimeout(
        async (signal) =>
          await supabase
            .from("users")
            .update({ streak: days, last_read_date: lastReadDate })
            .eq("id", userId)
            .abortSignal(signal)
      );
      saved = !error;
    } catch {
      // 시간 초과 — 저장됐는지 알 수 없다
    }
    if (!saved) return;
    setCharacter((prev) => ({ ...prev, profile: { ...prev.profile, streak: days, last_read_date: lastReadDate } }));
  }, [supabase, userId]);

  // 기록 직후 처리(기록 전부 다시 받기 → 스탯·연속 독서 저장)는 한 번에 하나씩 차례로 한다.
  // 연달아 기록하면 두 처리가 겹쳐서, 먼저 시작해 늦게 끝난 쪽(새 기록이 빠진 합계)이 스탯을 덮어쓸 수 있기 때문이다.
  // 전부 받은 기록과 스탯 저장 여부를 돌려준다 (전부 받지 못했으면 null)
  const [inOrder] = useState(createSerialQueue);
  const syncLogsAndStats = useCallback(
    () =>
      inOrder(async () => {
        // 기록을 한 번만 전부 받아 화면(퀘스트·연속 독서)과 스탯 계산에 같이 쓴다.
        // 전부 받지 못했으면(null) 스탯·연속 독서는 건드리지 않는다 — 다음에 기록할 때 다시 계산된다
        const allLogs = await refreshLogs();
        if (!allLogs) return null;
        const [statsSaved] = await Promise.all([saveStats(allLogs), saveStreak(allLogs)]);
        return { allLogs, statsSaved };
      }),
    [inOrder, refreshLogs, saveStats, saveStreak]
  );

  // 칭호 자동 해금 체크 — 새로 얻은 칭호 id를 돌려준다
  const checkAndUnlockTitles = useCallback(
    async (allLogs: ReadingLog[]): Promise<string[]> => {
      const now = characterRef.current;
      const myBooks = booksRef.current;
      const month = toLocalDateStr().slice(0, 7);
      const ctx = buildTitleContext(
        now.profile,
        { ...now.stats, ...statsFromLogs(allLogs) },
        myBooks.filter((b) => b.status === "complete").length,
        new Set(myBooks.map((b) => b.genre)).size,
        allLogs.reduce((sum, l) => sum + (l.date.startsWith(month) ? l.pages_read : 0), 0),
        // "30일 연속 독서" 칭호는 가장 길게 이어 읽은 날 수로 본다
        longestStreak(readDatesOf(allLogs))
      );
      const newIds = getNewlyUnlockedTitles(ctx, ["apprentice", ...now.titles.map((t) => t.title_id)]);
      if (newIds.length === 0) return [];

      const { error } = await withTimeout(
        async (signal) =>
          await supabase
            .from("user_titles")
            // 다른 기기에서 먼저 받은 칭호가 섞여 있어도 나머지는 저장되게, 겹치는 줄만 건너뛴다
            .upsert(newIds.map((id) => ({ user_id: userId, title_id: id })), { onConflict: "user_id,title_id", ignoreDuplicates: true })
            .abortSignal(signal)
      );
      if (error) return []; // 다음에 기록할 때 다시 확인한다
      const { data: updatedTitles } = await supabase.from("user_titles").select("*").eq("user_id", userId);
      if (updatedTitles) {
        characterRef.current = { ...characterRef.current, titles: updatedTitles };
        setCharacter((prev) => ({ ...prev, titles: updatedTitles }));
      }
      return newIds;
    },
    [supabase, userId]
  );

  const showEquipment = useCallback((change: Partial<UserEquipment>) => {
    characterRef.current = { ...characterRef.current, equipment: { ...characterRef.current.equipment, ...change } };
    setCharacter((prev) => ({ ...prev, equipment: { ...prev.equipment, ...change } }));
  }, []);

  // ─── 저장 도구 ───
  // 모두 "보내기 전에 적어 두고(src/lib/game/unpaid.ts) → 보내고 → 확인되면 지운다". 중간에 끊기거나 새로고침해도 이어서 마무리한다

  // 창을 여러 개 열어 두었어도 기록·구매·마무리는 한 번에 하나만 한다 (진행 중인 것을 다른 창이 "끊긴 것"으로 보지 않게)
  const [localQueue] = useState(createSerialQueue);
  const locked = useCallback(
    <T,>(run: () => Promise<T>): Promise<T> =>
      navigator.locks
        ? (navigator.locks.request(`bq-save:${userId}`, { signal: AbortSignal.timeout(LOCK_WAIT_MS) }, run) as Promise<T>)
        : localQueue(run),
    [userId, localQueue]
  );

  const showMoney = useCallback(({ exp, gold }: Money) => {
    const values = { exp, gold, level: getLevelFromExp(exp) };
    characterRef.current = { ...characterRef.current, profile: { ...characterRef.current.profile, ...values } };
    setCharacter((prev) => ({ ...prev, profile: { ...prev.profile, ...values } }));
  }, []);
  const readMoney = useCallback(async (): Promise<Money | null> => {
    const res = await trySave<Money>(
      (signal) => supabase.from("users").select("exp, gold").eq("id", userId).abortSignal(signal),
      SAVE_TIMEOUT_MS
    );
    const fresh = res.state === "done" ? (res.rows[0] ?? null) : null;
    if (fresh) showMoney(fresh);
    return fresh;
  }, [supabase, userId, showMoney]);
  const readEquipment = useCallback(async (): Promise<UserEquipment | null> => {
    const res = await trySave<UserEquipment>(
      (signal) => supabase.from("user_equipment").select("*").eq("user_id", userId).abortSignal(signal),
      SAVE_TIMEOUT_MS
    );
    const fresh = res.state === "done" ? (res.rows[0] ?? null) : null;
    if (fresh) showEquipment(fresh);
    return fresh;
  }, [supabase, userId, showEquipment]);

  // 경험치·골드 바꾸기 — "내가 알고 있는 값 그대로일 때만" 저장한다. 다른 기기에서 그사이 기록·구매를 했으면 0줄이 되므로,
  // 최신 값을 다시 읽어 그 위에 더한다 (예전에는 화면이 알던 값에 더해 덮어써서 다른 기기에서 얻은 보상이 사라질 수 있었다).
  // 보내기 전에 그 값을 onTry로 알린다 → 부르는 쪽이 적어 두면, 답을 못 받아도 다시 읽은 값과 대조해 이미 됐는지 알 수 있다.
  // refused: 할 수 없는 변경(골드 부족). failed: 저장을 확인하지 못했다
  const changeProfile = useCallback(
    async (
      change: (now: Money) => Money | null,
      onTry: (tried: Money[]) => void,
      triedBefore: Money[] = []
    ): Promise<"done" | "refused" | "failed"> => {
      let tried = triedBefore;
      const note = (next: Money[]) => {
        tried = next;
        onTry(next);
      };
      const already = (now: Money) => tried.some((t) => t.exp === now.exp && t.gold === now.gold);

      // 화면 값이 아니라 지금 DB 값에서 시작한다 — 다른 창에서 이미 받은 보상을 내 것으로 잘못 알지 않게
      const first = await readMoney();
      if (!first) return "failed";
      if (already(first)) return "done";
      let now: Money = first;
      for (let attempt = 0; attempt < 3; attempt++) {
        const next = change(now);
        if (!next) return "refused";
        const from = now;
        const without = tried;
        note([...tried, { exp: next.exp, gold: next.gold }]);
        const res = await trySave<{ id: string }>(
          (signal) =>
            supabase
              .from("users")
              .update({ exp: next.exp, gold: next.gold, level: getLevelFromExp(next.exp) })
              .eq("id", userId)
              .eq("exp", from.exp)
              .eq("gold", from.gold)
              .select("id")
              .abortSignal(signal),
          SAVE_TIMEOUT_MS
        );
        if (res.state === "done" && res.rows.length > 0) {
          showMoney(next);
          return "done";
        }
        if (res.state !== "unknown") note(without); // 저장되지 않은 것이 확실하다
        const fresh = await readMoney();
        if (!fresh) return "failed";
        if (already(fresh)) return "done";
        now = fresh;
      }
      return "failed";
    },
    [supabase, userId, readMoney, showMoney]
  );

  // 적어 둔 독서 기록 마무리 (locked 안에서만).
  // landed: 책 위치까지 저장돼 있다 → 보상을 줄 것으로 옮겨 적는다. removed: 저장되지 않아서 기록을 지웠다. unsure: 확인하지 못했다.
  // keep: 저장되지 않았어도 지우지 않고 적어 둔 채로 waiting을 돌려준다 — 답을 막 못 받은 요청은 뒤늦게 저장될 수 있어서,
  // 바로 지우면 그 기록이 다시 생기거나(중복) 책 위치만 바뀐다. 같은 것을 다시 누르면 같은 id로 이어서 하고, 아니면 나중에 정리한다
  const settleLog = useCallback(async (keep = false): Promise<"none" | "landed" | "removed" | "waiting" | "unsure"> => {
    const log = readPendingLog(userId);
    if (!log) return "none";
    let landed = log.landed;
    if (landed === undefined) {
      const at = await trySave<{ read_pages: number }>(
        (signal) => supabase.from("books").select("read_pages").eq("id", log.bookId).abortSignal(signal),
        SAVE_TIMEOUT_MS
      );
      if (at.state !== "done") return "unsure";
      landed = (at.rows[0]?.read_pages ?? 0) >= log.to;
      if (landed) {
        // 다른 기기가 같은 자리에서 먼저 기록한 것일 수 있다 → 같은 쪽에서 시작한 다른 기록이 있으면 내 것이 아니다
        const other = await trySave<{ id: string }>(
          (signal) =>
            supabase
              .from("reading_logs")
              .select("id")
              .eq("book_id", log.bookId)
              .eq("from_page", log.from + 1)
              .gte("date", log.date)
              .neq("id", log.id)
              .limit(1)
              .abortSignal(signal),
          SAVE_TIMEOUT_MS
        );
        if (other.state !== "done") return "unsure";
        landed = other.rows.length === 0;
      }
    }
    if (landed) {
      addUnpaid(userId, { exp: log.reward.exp, gold: log.reward.gold, tried: [] });
    } else {
      if (keep) return "waiting";
      const removed = await trySave(
        (signal) => supabase.from("reading_logs").delete().eq("id", log.id).abortSignal(signal),
        SAVE_TIMEOUT_MS
      );
      if (removed.state !== "done") return "unsure";
    }
    writePendingLog(userId, null);
    return landed ? "landed" : "removed";
  }, [supabase, userId]);

  // 지난번에 끝내지 못한 기록을 마무리하고 화면(책·기록·능력치)도 맞춘다 (locked 안에서만)
  const recoverLog = useCallback(
    async (keep = false) => {
      const result = await settleLog(keep);
      if (result === "landed" || result === "removed") {
        await refreshBooks();
        void syncLogsAndStats().then((synced) => synced && checkAndUnlockTitles(synced.allLogs)).catch(() => {});
      }
      return result;
    },
    [settleLog, refreshBooks, syncLogsAndStats, checkAndUnlockTitles]
  );

  // 적어 둔 경험치·골드를 차례로 준다 (locked 안에서만). 모두 끝났으면 true. quiet: 방금 한 일이라 따로 알리지 않을 것
  const settleItems = useCallback(
    async (quiet?: string): Promise<boolean> => {
      const got: Money = { exp: 0, gold: 0 };
      let onlyRefund = true;
      let finished = true;
      for (const item of readUnpaid(userId)) {
        if (item.unless) {
          const { slot, tier } = item.unless;
          const now = await readEquipment();
          if (!now) {
            finished = false;
            break;
          }
          const owned = now[slot];
          // 이 장비가 저장돼 있었다 (그 뒤에 더 좋은 것으로 바꿨을 수도 있다) → 산 것이므로 골드를 돌려주지 않는다
          if (owned && tierIndex(owned) >= tierIndex(tier)) {
            removeUnpaid(userId, item.id);
            continue;
          }
        }
        if (item.taken) {
          const now = await readMoney();
          if (!now) {
            finished = false;
            break;
          }
          if (!item.taken.some((t) => t.exp === now.exp && t.gold === now.gold)) {
            removeUnpaid(userId, item.id); // 골드가 빠지지 않았다
            continue;
          }
          updateUnpaid(userId, item.id, { taken: undefined });
        }
        const paid = await changeProfile(
          (now) => ({ exp: now.exp + item.exp, gold: now.gold + item.gold }),
          (tried) => updateUnpaid(userId, item.id, { tried }),
          item.tried
        );
        if (paid !== "done") {
          finished = false;
          break;
        }
        removeUnpaid(userId, item.id);
        if (item.id === quiet) continue;
        got.exp += item.exp;
        got.gold += item.gold;
        if (!item.refund) onlyRefund = false;
      }
      if (got.exp > 0 || got.gold > 0) {
        setToast({
          text: onlyRefund ? "구매하지 못한 골드를 돌려 드렸어요" : "저장하지 못했던 보상을 넣었어요",
          sub: [got.exp > 0 && `+${got.exp} EXP`, got.gold > 0 && `+${got.gold} G`].filter(Boolean).join(" · "),
        });
      }
      return finished;
    },
    [userId, readEquipment, readMoney, changeProfile]
  );

  // 앱을 열 때·돌아올 때·인터넷이 다시 연결될 때 마무리하지 못한 저장을 이어서 한다
  const settle = useCallback(async () => {
    if (!readPendingLog(userId) && readUnpaid(userId).length === 0) return;
    await locked(async () => {
      if ((await recoverLog()) !== "unsure") await settleItems();
    }).catch(() => {}); // 다른 창이 오래 붙들고 있으면 다음에 한다
  }, [userId, locked, recoverLog, settleItems]);
  const settleLater = useCallback(() => setTimeout(() => void settle(), 20_000), [settle]);
  useEffect(() => {
    const retry = () => {
      if (document.visibilityState === "visible") void settle();
    };
    retry();
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [settle]);

  // 쪽수 기록 — 독서 기록 저장 → 책 위치 저장 → 경험치·골드 → 능력치·연속 독서·칭호 순서로 한다.
  // 앞 단계가 저장된 것을 확인한 뒤에만 다음으로 간다 (예전에는 저장에 실패해도 보상이 주어졌다).
  const saveReading = useCallback(
    async (bookId: string, toPage: number, targetDate: string | null) => {
      const offline = { ok: false as const, message: "저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요." };

      // 0. 지난번에 확인하지 못한 기록부터 마무리한다. 그게 지금 누른 것과 같으면, 저장돼 있었을 때는 보상만 주고
      //    아니었을 때는 같은 id로 이어서 한다 (두 번 기록되지 않게)
      const date = toLocalDateStr();
      const earlier = readPendingLog(userId);
      const seen = booksRef.current.find((b) => b.id === bookId);
      const again =
        earlier !== null &&
        earlier.bookId === bookId &&
        earlier.from === seen?.read_pages &&
        earlier.genre === seen.genre &&
        earlier.to === Math.min(toPage, seen.total_pages) &&
        earlier.date === date;
      const settled = await recoverLog(again);
      if (settled === "unsure") return offline;
      const book = booksRef.current.find((b) => b.id === bookId);
      if (!book) return { ok: false as const, message: "서재에서 이 책을 찾지 못했어요." };
      const to = Math.min(toPage, book.total_pages);
      if (settled === "landed" && earlier?.bookId === bookId && earlier.to === to) {
        const rewardSaved = await settleItems(readUnpaid(userId).at(-1)?.id);
        const { id: logId, from, reward } = earlier;
        return { ok: true as const, book: { ...book, read_pages: from }, logId, to, reward, rewardSaved };
      }

      const reward = readingReward(book, to, booksRef.current);
      if (reward.pages <= 0) return { ok: false as const, message: `${book.read_pages}쪽보다 뒤의 위치를 적어 주세요.` };

      // 1. 독서 기록 (genre 포함 — 책을 지워도 능력치가 남게)
      const resumed = settled === "waiting" && earlier ? earlier.id : null;
      const log: PendingLog = { id: resumed ?? crypto.randomUUID(), bookId, genre: book.genre, from: book.read_pages, to, date, reward };
      writePendingLog(userId, log);
      const inserted = await trySave(
        (signal) =>
          supabase
            .from("reading_logs")
            .insert({
              id: log.id,
              user_id: userId,
              book_id: book.id,
              genre: book.genre,
              date: log.date,
              pages_read: reward.pages,
              from_page: book.read_pages + 1,
              to_page: to,
            })
            .abortSignal(signal),
        SAVE_TIMEOUT_MS
      );
      // 23505 = 같은 id가 이미 있다 → 지난번에 답만 못 받았고 저장은 됐다
      const exists = inserted.state === "rejected" && inserted.code === "23505";
      if (inserted.state !== "done" && !exists) {
        if (inserted.state === "rejected" && !resumed) {
          writePendingLog(userId, null);
        } else {
          writePendingLog(userId, { ...log, landed: false }); // 책 위치는 아직 보내지 않았다 → 이어서 하지 않으면 지울 기록
          settleLater();
        }
        return offline;
      }

      // 2. 책 위치 — 내가 본 책 그대로일 때만 (다른 기기에서 먼저 기록했거나 전체 쪽수·상태를 고쳤으면 0줄)
      const values: Partial<Book> = {
        read_pages: to,
        status: reward.completes ? "complete" : "reading",
        completed_at: reward.completes ? new Date().toISOString() : null,
        target_date: reward.completes ? null : targetDate,
      };
      const moved = await trySave<{ id: string }>(
        (signal) =>
          supabase
            .from("books")
            .update(values)
            .eq("id", book.id)
            .eq("read_pages", book.read_pages)
            .eq("total_pages", book.total_pages)
            .eq("status", book.status)
            .select("id")
            .abortSignal(signal),
        SAVE_TIMEOUT_MS
      );
      if (moved.state !== "unknown") writePendingLog(userId, { ...log, landed: moved.state === "done" && moved.rows.length > 0 });
      const result = await settleLog(moved.state === "unknown"); // 답을 못 받았으면 여기서 지금 위치를 읽어 확인한다
      if (result !== "landed") {
        if (result !== "removed") settleLater();
        void refreshBooks();
        return moved.state === "done" && moved.rows.length === 0
          ? { ok: false as const, message: "다른 기기에서 이 책이 바뀌었어요. 바뀐 내용을 확인하고 다시 적어 주세요." }
          : offline;
      }
      bookWritesRef.current++;
      const nextBooks = booksRef.current.map((b) => (b.id === book.id ? { ...b, ...values } : b));
      booksRef.current = nextBooks;
      setBooks(nextBooks);

      // 3. 경험치·골드 (settleLog가 줄 것으로 적어 두었다)
      const rewardSaved = await settleItems(readUnpaid(userId).at(-1)?.id);
      if (!rewardSaved) settleLater();
      return { ok: true as const, book, logId: log.id, to, reward, rewardSaved };
    },
    [supabase, userId, refreshBooks, settleLog, recoverLog, settleItems, settleLater]
  );

  const recordingRef = useRef(false);
  const recordReading = useCallback(
    async (bookId: string, toPage: number, targetDate: string | null): Promise<RecordResult> => {
      if (recordingRef.current) return { ok: false, message: "앞의 기록을 저장하고 있어요. 잠시만 기다려 주세요." };
      recordingRef.current = true;
      try {
        const levelBefore = characterRef.current.profile.level;
        const saved = await locked(() => saveReading(bookId, toPage, targetDate));
        if (!saved.ok) return saved;
        const { book, logId, to, reward, rewardSaved } = saved;

        // 4. 능력치·연속 독서·칭호 — 기록을 전부 다시 받아 처음부터 센다. 오래 걸리면 기다리지 않고 뒤에서 마저 한다
        const after = (async () => {
          const synced = await syncLogsAndStats();
          // 전부 받지 못했으면 칭호 판단을 미룬다 — 칭호는 한 번 주면 DB에 남으므로 확인하지 못한 기록으로 주지 않는다
          if (!synced) return null;
          const { allLogs, statsSaved } = synced;
          const newTitleIds = await checkAndUnlockTitles(allLogs).catch(() => [] as string[]);
          return {
            // 능력치를 저장하지 못했으면 올랐다고 하지 않는다 (다음에 기록할 때 다시 계산된다)
            stat: statsSaved
              ? {
                  before: statsFromLogs(allLogs.filter((l) => l.id !== logId))[book.genre],
                  after: statsFromLogs(allLogs)[book.genre],
                }
              : null,
            newTitleIds,
          };
        })().catch(() => null);
        const done = await Promise.race([
          after,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), AFTER_SAVE_WAIT_MS)),
        ]);

        return {
          ok: true,
          book,
          from: book.read_pages,
          to,
          reward,
          rewardSaved,
          stat: done?.stat ?? null,
          level: { before: levelBefore, after: characterRef.current.profile.level },
          newTitleIds: done?.newTitleIds ?? [],
        };
      } finally {
        recordingRef.current = false;
      }
    },
    [locked, saveReading, syncLogsAndStats, checkAndUnlockTitles]
  );

  // 저장을 마친 뒤: 능력치 상승·레벨 업·완독·새 칭호면 결과 화면을, 평소 기록이면 짧은 알림만 보여 준다
  const handleRecorded = useCallback((result: RecordedReading) => {
    setLoggingBookId(null);
    const big =
      result.reward.completes ||
      result.level.after > result.level.before ||
      (result.stat !== null && result.stat.after > result.stat.before) ||
      result.newTitleIds.length > 0;
    if (big) setRecorded(result);
    else
      setToast({
        text: `${result.reward.pages}쪽을 기록했어요`,
        sub: result.rewardSaved ? `+${result.reward.exp} EXP · +${result.reward.gold} G` : "보상은 연결되면 넣어 드려요",
      });
  }, []);

  // 칭호 선택
  const handleTitleChange = useCallback(
    async (titleId: string) => {
      const before = characterRef.current.profile.selected_title_id;
      const show = (id: string) =>
        setCharacter((prev) => ({ ...prev, profile: { ...prev.profile, selected_title_id: id } }));
      show(titleId);
      const { error } = await supabase.from("users").update({ selected_title_id: titleId }).eq("id", userId);
      if (error) {
        show(before);
        setToast({ text: "칭호를 바꾸지 못했어요" });
      }
    },
    [supabase, userId]
  );

  // 장비 구매 — 골드를 빼고 장비를 저장한다. 골드를 빼기 전에 "돌려줄 골드"로 적어 두고, 장비가 저장되면 지운다
  // → 어디서 끊겨도 다음에 장비가 있으면 산 것으로, 없으면 골드를 돌려주는 것으로 마무리된다. 성공하면 true
  const purchase = useCallback(
    async (slot: EquipmentSlot, tier: EquipmentTier, price: number): Promise<boolean> => {
      if ((await recoverLog()) === "unsure" || !(await settleItems())) return false; // 앞에 마무리하지 못한 것부터
      const before = characterRef.current.equipment[slot];
      // 방금 마무리하면서 지난번 구매가 실은 됐던 것을 알았을 수 있다 → 골드를 또 빼지 않는다
      if (tierIndex(before) >= tierIndex(tier)) return before === tier;
      const id = addUnpaid(userId, { exp: 0, gold: price, tried: [], unless: { slot, tier }, taken: [], refund: true });
      let sent = false; // 답을 못 받은 저장이 있는지
      const paid = await changeProfile(
        (now) => (now.gold >= price ? { exp: now.exp, gold: now.gold - price } : null),
        (taken) => {
          sent = taken.length > 0;
          updateUnpaid(userId, id, { taken });
        }
      );
      if (paid !== "done") {
        if (sent) settleLater();
        else removeUnpaid(userId, id);
        return false;
      }
      updateUnpaid(userId, id, { taken: undefined }); // 이제 골드가 빠진 것은 확실하다

      // 내가 본 장비 그대로일 때만 바꾼다 — 다른 기기에서 더 좋은 장비를 샀으면 그것을 낮은 등급으로 덮지 않게
      const saved = await trySave<UserEquipment>((signal) => {
        const update = supabase.from("user_equipment").update({ [slot]: tier }).eq("user_id", userId);
        return (before ? update.eq(slot, before) : update.is(slot, null)).select("*").abortSignal(signal);
      }, SAVE_TIMEOUT_MS);
      if (saved.state === "done" && saved.rows[0]) {
        removeUnpaid(userId, id);
        showEquipment(saved.rows[0]);
        return true;
      }
      if (saved.state !== "unknown") {
        updateUnpaid(userId, id, { unless: undefined }); // 저장되지 않은 것이 확실하다 → 조건 없이 돌려준다
        await readEquipment();
      }
      if (!(await settleItems(id))) settleLater();
      return saved.state === "unknown" && characterRef.current.equipment[slot] === tier; // 답만 못 받았고 저장은 됐을 때
    },
    [supabase, userId, changeProfile, recoverLog, settleItems, settleLater, showEquipment, readEquipment]
  );
  const purchasingRef = useRef(false);
  const handleEquipmentPurchase = useCallback(
    async (slot: EquipmentSlot, tier: EquipmentTier, price: number): Promise<boolean> => {
      if (purchasingRef.current) return false; // 한 번에 하나만 — 값이 두 번 빠지지 않게
      purchasingRef.current = true;
      try {
        return await locked(() => purchase(slot, tier, price));
      } finally {
        purchasingRef.current = false;
      }
    },
    [locked, purchase]
  );

  // 가장 길게 이어 읽은 날 수 — 저장된 값(users.streak)이 아니라 기록 날짜로 직접 센다 (src/lib/reading/streak.ts).
  // 연속 독서 업적은 이 값으로 본다: "지금" 연속 일수로 보면 하루 쉬는 순간 달성한 업적이 사라진다.
  // logs가 전부가 아닐 때(logsComplete = false)는 실제보다 적게 나올 수 있다 — 업적 탭이 그동안 "불러오는 중"으로 보여 준다
  const bestStreak = useMemo(() => longestStreak(readDatesOf(logs)), [logs]);

  // 업적 통계 계산
  const achievementStats = useMemo((): AchievementStats => {
    const completed = books.filter((b) => b.status === "complete");
    const totalPagesRead = books.reduce((sum, b) => sum + b.read_pages, 0);
    const allSlots = ["helmet", "armor", "cloak", "weapon", "shield", "boots"] as EquipmentSlot[];
    const equippedTiers = allSlots.map((s) => character.equipment[s]).filter(Boolean) as EquipmentTier[];
    const allIron = equippedTiers.length === 6 && equippedTiers.every((t) => t === "iron");
    const sameGradeSet =
      equippedTiers.length === 6 &&
      equippedTiers.every((t) => t === equippedTiers[0]) &&
      equippedTiers[0] !== "iron";

    return {
      totalBooks: books.length,
      completedBooks: completed.length,
      totalPagesRead,
      streak: bestStreak,
      loginStreak: bestStreak, // 접속 기록은 따로 없어서 연속 독서와 같은 값을 쓴다
      hasReadingLog: totalPagesRead > 0,
      hasFirstComplete: completed.length > 0,
      hasFirstEquip: equippedTiers.length > 0,
      allIron,
      sameGradeSet,
      level: character.profile.level,
      genresRead: new Set(books.map((b) => b.genre)).size,
      maxStatValue: Math.max(
        character.stats.wisdom,
        character.stats.empathy,
        character.stats.insight,
        character.stats.creation
      ),
      memoCount: notes.length, // 책 메모만 (외부 메모·일기 제외)
    };
  }, [books, character, bestStreak, notes]);

  // 퀘스트 생성 (시드 기반, 날짜 고정) + 진행도 계산
  const quests = useMemo(
    () => applyQuestProgress(
      generateQuests(books, DEFAULT_USER_READING_STATS, today, logs),
      logs,
      books,
      notes,
      today,
    ),
    [books, logs, notes, today]
  );

  const streakNow = useMemo(() => readingStreak(logs, today).current, [logs, today]);

  const loggingBook = loggingBookId ? books.find((b) => b.id === loggingBookId) : undefined;
  const memoBook = memoOpen ? books.find((b) => b.id === memoOpen.bookId) : undefined;
  // 상세 화면을 여는 동안에도 그 아래 화면을 숨긴 채 남겨 둔다 — 돌아왔을 때 검색어·필터가 그대로 있게
  const kept = (screen: Route["screen"]) => routes.some((r) => r.screen === screen);
  const shown = (screen: Route["screen"]) => ({ hidden: route.screen !== screen });
  const notesRoute = routes.findLast((r) => r.screen === "notes");
  const shopRoute = routes.findLast((r) => r.screen === "shop");

  return (
    <div className="mx-auto min-h-dvh max-w-[480px] bg-paper px-[var(--pad)] pt-[env(safe-area-inset-top)] pb-[calc(var(--nav-h)+32px)]">
      <main>
        {/* 오늘은 항상 맨 아래에 있다 */}
        <div {...shown("today")}>
          <TodayTab
            active={route.screen === "today" && !memoOpen && !viewer && !quickSlot && !settingsOpen}
            userId={userId}
            books={books}
            logs={logs}
            logsComplete={logsComplete}
            bookNotes={notes}
            profile={character.profile}
            streak={streakNow}
            quests={quests}
            today={today}
            onOpenBook={openBook}
            onLog={openLog}
            onMemo={openMemo}
            onQuickMemo={setQuickSlot}
            onOpenNote={(id) => setViewer({ kind: "note", id })}
            onOpenLibrary={() => goTab("library")}
            onOpenRecord={(view) => open({ screen: "record", view, date: null, pushed: true })}
            onOpenStats={openStats}
            onOpenAdventure={() => goTab("adventure")}
            onOpenShop={() => openShop()}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>

        {kept("library") && (
          <div {...shown("library")}>
            <LibraryTab
              books={books}
              logs={logs}
              today={today}
              userId={userId}
              onOpenBook={openBook}
              onBooksChange={refreshBooks}
              onToast={(text) => setToast({ text })}
            />
          </div>
        )}

        {/* 책 상세와 기록은 여러 번 쌓일 수 있다 (타임라인 → 책 → 통계) — 하나씩 따로 두어, 돌아왔을 때 펼친 목록·필터·위치가 그대로 있게 */}
        {routes.map((r, i) => {
          const hidden = i !== routes.length - 1;
          if (r.screen === "book")
            return (
              <div key={`${i}-${r.bookId}`} hidden={hidden}>
                <BookDetail
                  book={books.find((b) => b.id === r.bookId)}
                  logs={logs}
                  bookNotes={notes}
                  today={today}
                  onBack={back}
                  onLog={openLog}
                  onMemo={openMemo}
                  onOpenNote={(id) => setViewer({ kind: "note", id })}
                  onReadNotes={(bookId) => setViewer({ kind: "book", bookId })}
                  onOpenStats={openStats}
                  onBooksChange={refreshBooks}
                  onDeleted={() => {
                    void refreshBooks();
                    void refreshNotes(); // 책과 함께 지워진 메모가 오늘 화면·메모 수에 남지 않게
                  }}
                  onToast={(text) => setToast({ text })}
                />
              </div>
            );
          if (r.screen === "record")
            return (
              <div key={`${i}-record`} hidden={hidden}>
                <RecordTab
                  userId={userId}
                  books={books}
                  logs={logs}
                  titles={character.titles}
                  today={today}
                  view={r.view}
                  onViewChange={(view) => updateRecord({ view })}
                  date={r.date}
                  onDateChange={(date) => updateRecord({ date })}
                  onOpenBook={openBook}
                  onAddBook={() => goTab("library")}
                  onMemoChange={refreshNotes}
                  active={!hidden}
                  onBack={r.pushed ? back : undefined}
                />
              </div>
            );
          return null;
        })}

        {notesRoute?.screen === "notes" && (
          <div {...shown("notes")}>
            <NotesTab
              userId={userId}
              books={books}
              onMemoChange={refreshNotes}
              view={notesRoute.view}
              onOpenMap={() => open({ screen: "notes", view: "map" })}
              onBack={back}
              onOpenBook={openBook}
              onOpenDay={openDay}
            />
          </div>
        )}

        {kept("adventure") && (
          <div {...shown("adventure")}>
            <AdventureTab
              data={character}
              quests={quests}
              achievements={achievementStats}
              logsComplete={logsComplete}
              today={today}
              onTitleChange={handleTitleChange}
              onOpenShop={openShop}
              onOpenAchievements={openAchievements}
            />
          </div>
        )}

        {shopRoute?.screen === "shop" && (
          <div {...shown("shop")}>
            <ShopTab
              gold={character.profile.gold}
              equipment={character.equipment}
              initialSlot={shopRoute.slot}
              onBack={back}
              onPurchase={handleEquipmentPurchase}
            />
          </div>
        )}

        {route.screen === "achievements" && (
          <AchievementsTab stats={achievementStats} logsComplete={logsComplete} onBack={back} />
        )}
      </main>

      <BottomNav activeTab={TAB_OF[route.screen]} onChange={goTab} />

      {loggingBook && (
        <ReadingLogSheet
          book={loggingBook}
          books={books}
          logs={logs}
          logsComplete={logsComplete}
          today={today}
          onClose={() => setLoggingBookId(null)}
          onSave={recordReading}
          onRecorded={handleRecorded}
        />
      )}

      {recorded && (
        <RewardSheet
          result={recorded}
          equipment={character.equipment}
          onMemo={() => {
            const bookId = recorded.book.id;
            setRecorded(null);
            setMemoOpen({ bookId, startWriting: true });
          }}
          onClose={() => setRecorded(null)}
        />
      )}

      {memoOpen && memoBook && (
        <MemoModal
          book={memoBook}
          userId={userId}
          books={books}
          startWriting={memoOpen.startWriting}
          onClose={() => setMemoOpen(null)}
          onMemoCountChange={refreshNotes}
        />
      )}

      {viewer && (
        <NoteViewer userId={userId} books={books} open={viewer} onClose={() => setViewer(null)} onMemoChange={refreshNotes} onOpenDay={(date) => {
          setViewer(null);
          openDay(date);
        }} />
      )}

      {quickSlot && (
        <QuickMemo key={quickSlot} userId={userId} books={books} slot={quickSlot} onNotice={(text) => setToast({ text })} onClose={() => setQuickSlot(null)} />
      )}

      {settingsOpen && <SettingsSheet userId={userId} books={books} onRestored={refreshNotes} onClose={() => setSettingsOpen(false)} />}

      <UndoDelete onChange={refreshNotes} />

      {widgetConnectOpen && <WidgetConnectModal userId={userId} onClose={() => setWidgetConnectOpen(false)} />}

      {toast && (
        <Toast z={quickSlot ? 90 : 45}>
          <b className="min-w-0">{toast.text}</b>
          {toast.sub && <span className="flex-none text-[13px]">{toast.sub}</span>}
        </Toast>
      )}
    </div>
  );
}
