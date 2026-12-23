// 이 파일이 하는 일: 전체 앱 UI 셸 — 헤더, 탭, 상태 관리, 게임 로직 연결
"use client";

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { Header } from "@/components/ui/Header";
import { BottomNav, type TabId } from "@/components/ui/BottomNav";
import { LibraryTab } from "@/components/tabs/LibraryTab";
import { CharacterTab } from "@/components/tabs/CharacterTab";
import { ShopTab } from "@/components/tabs/ShopTab";
import { AchievementsTab } from "@/components/tabs/AchievementsTab";
import { QuestPanel } from "@/components/tabs/QuestPanel";
import { WidgetConnectModal } from "@/components/WidgetConnectModal";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getLevelFromExp } from "@/lib/game/exp";
import { toLocalDateStr } from "@/lib/date";
import { useToday } from "@/components/record/useToday";
import { statsFromLogs } from "@/lib/game/stats";
import { loadAllBookNotes, loadAllLogs } from "@/lib/reading/load-logs";
import { latestRun, longestStreak, readDatesOf } from "@/lib/reading/streak";
import { createSerialQueue } from "@/lib/serial-queue";
import { withTimeout } from "@/lib/supabase/fetch-all";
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

// 통계(Recharts)·노트(d3-force 연결 지도) 탭은 무거운 라이브러리를 쓰므로 첫 화면 JS에서 뺀다.
// 첫 화면은 항상 서재 탭이라 바로 필요하지 않다. 대신 첫 화면이 뜬 뒤 미리 받아 두어(아래 useEffect)
// 탭을 누를 때는 기다리지 않게 한다.
const loadStatsTab = () => import("@/components/tabs/StatsTab");
const loadNotesTab = () => import("@/components/tabs/NotesTab");
const loadRecordTab = () => import("@/components/tabs/RecordTab");
function TabLoading() {
  return <div className="h-40 rounded-2xl bg-white/60 dark:bg-white/5 animate-pulse" />;
}
const StatsTab = dynamic(() => loadStatsTab().then((m) => m.StatsTab), { loading: TabLoading });
const NotesTab = dynamic(() => loadNotesTab().then((m) => m.NotesTab), { loading: TabLoading });
const RecordTab = dynamic(() => loadRecordTab().then((m) => m.RecordTab), { loading: TabLoading });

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
  const [activeTab, setActiveTab] = useState<TabId>("library");
  const [character, setCharacter] = useState(initialCharacter);
  const [books, setBooks] = useState(initialBooks);
  const [logs, setLogs] = useState(initialLogs);
  // logs가 이 사용자의 기록 "전부"인지. 첫 화면에는 최근 것만 왔을 수 있다 (Supabase 응답 한도 — CLAUDE.md Critical Rules #7)
  const [logsComplete, setLogsComplete] = useState(initialLogsComplete);
  const [notes, setNotes] = useState<ReadingNote[]>([]);
  const [forgottenBooks, setForgottenBooks] = useState<Book[]>([]);
  const [widgetConnectOpen, setWidgetConnectOpen] = useState(openWidgetConnect);

  // 첫 화면이 뜬 뒤 통계·노트 탭 코드를 미리 받아 둔다 (첫 화면 로딩과 겹치지 않게 조금 늦춤)
  useEffect(() => {
    const timer = setTimeout(() => {
      // 미리 받기는 실패해도 괜찮다(오프라인·배포 직후 등) — 탭을 열 때 다시 받는다
      loadStatsTab().catch(() => {});
      loadNotesTab().catch(() => {});
      loadRecordTab().catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  // 7일 이상 읽지 않은 책 체크 (하루 1회).
  // 기록을 전부 받은 뒤에 한 번만 판단한다 — 일부만 가지고 판단하면 최근에 읽은 책을 "잊은 책"으로 잘못 띄울 수 있다
  const reminderCheckedRef = useRef(false);
  useEffect(() => {
    if (!logsComplete || reminderCheckedRef.current) return;
    reminderCheckedRef.current = true;

    const today = toLocalDateStr();
    const lastShown = localStorage.getItem("bq-reminder-date");
    if (lastShown === today) return;

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysAgoStr = toLocalDateStr(sevenDaysAgo);

    const forgotten = books.filter((b) => {
      if (b.status !== "reading") return false;
      const bookLogs = logs.filter((l) => l.book_id === b.id);
      if (bookLogs.length === 0) {
        return new Date(b.created_at) <= sevenDaysAgo;
      }
      const lastDate = bookLogs.reduce((latest, l) => (l.date > latest ? l.date : latest), "");
      return lastDate < sevenDaysAgoStr;
    });

    if (forgotten.length > 0) {
      setForgottenBooks(forgotten);
      localStorage.setItem("bq-reminder-date", today);
    }
  // 기록을 전부 받은 시점(보통 마운트 직후)에 1회만 실행
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logsComplete]);

  // 책 목록 새로고침
  const refreshBooks = useCallback(async () => {
    const { data } = await supabase
      .from("books")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (data) setBooks(data as Book[]);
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
  const saveStats = useCallback(async (allLogs: ReadingLog[]) => {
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
    if (!saved) return;
    setCharacter((prev) => ({ ...prev, stats: { ...prev.stats, ...newStats } }));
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
  // 전부 받은 기록을 돌려준다 (전부 받지 못했으면 null)
  const [inOrder] = useState(createSerialQueue);
  const syncLogsAndStats = useCallback(
    () =>
      inOrder(async () => {
        // 기록을 한 번만 전부 받아 화면(퀘스트·연속 독서)과 스탯 계산에 같이 쓴다.
        // 전부 받지 못했으면(null) 스탯·연속 독서는 건드리지 않는다 — 다음에 기록할 때 다시 계산된다
        const allLogs = await refreshLogs();
        if (allLogs) await Promise.all([saveStats(allLogs), saveStreak(allLogs)]);
        return allLogs;
      }),
    [inOrder, refreshLogs, saveStats, saveStreak]
  );

  // 칭호 자동 해금 체크
  const checkAndUnlockTitles = useCallback(
    async (updatedCharacter: CharacterData, completedBooks: number, genresRead: number, bestStreak: number) => {
      const ctx = buildTitleContext(
        updatedCharacter.profile,
        updatedCharacter.stats,
        completedBooks,
        genresRead,
        0, // monthlyPages — 추후 구현
        bestStreak
      );
      const alreadyUnlocked = [
        "apprentice",
        ...updatedCharacter.titles.map((t) => t.title_id),
      ];
      const newIds = getNewlyUnlockedTitles(ctx, alreadyUnlocked);

      if (newIds.length > 0) {
        await supabase.from("user_titles").insert(
          newIds.map((id) => ({ user_id: userId, title_id: id }))
        );
        const { data: updatedTitles } = await supabase
          .from("user_titles")
          .select("*")
          .eq("user_id", userId);
        if (updatedTitles) {
          setCharacter((prev) => ({ ...prev, titles: updatedTitles }));
        }
      }
    },
    [supabase, userId]
  );

  // EXP·골드 업데이트 (페이지 기록 직후). 연속 독서는 여기서 더하지 않고, 기록을 전부 다시 받은 뒤 saveStreak가 다시 세어 저장한다
  const handleStatChange = useCallback(
    async (expDelta: number, goldDelta: number) => {
      const newExp    = character.profile.exp    + expDelta;
      const newGold   = character.profile.gold   + goldDelta;
      const newLevel  = getLevelFromExp(newExp);

      const updatedProfile = { ...character.profile, exp: newExp, gold: newGold, level: newLevel };
      // streak·last_read_date는 saveStreak가 따로 바꾸므로 여기서 덮어쓰지 않는다
      setCharacter((prev) => ({ ...prev, profile: { ...prev.profile, exp: newExp, gold: newGold, level: newLevel } }));

      await supabase
        .from("users")
        .update({ exp: newExp, gold: newGold, level: newLevel })
        .eq("id", userId);

      const allLogs = await syncLogsAndStats();

      // 칭호 체크
      const completedBooks = books.filter((b) => b.status === "complete").length;
      const genresRead = new Set(books.map((b) => b.genre)).size;
      // "30일 연속 독서" 칭호는 가장 길게 이어 읽은 날 수로 본다.
      // 기록을 전부 받지 못했으면(null) 이번에는 0으로 넘겨 판단을 미룬다 — 칭호는 한 번 주면 DB에 남으므로
      // 확인하지 못한 기록으로 주지 않는다. 최장 기록 기준이라 다음에 기록할 때 다시 확인된다
      await checkAndUnlockTitles(
        { ...character, profile: updatedProfile },
        completedBooks,
        genresRead,
        allLogs ? longestStreak(readDatesOf(allLogs)) : 0
      );
    },
    [character, supabase, userId, syncLogsAndStats, books, checkAndUnlockTitles]
  );

  // 칭호 선택
  const handleTitleChange = useCallback(
    async (titleId: string) => {
      setCharacter((prev) => ({
        ...prev,
        profile: { ...prev.profile, selected_title_id: titleId },
      }));
      await supabase.from("users").update({ selected_title_id: titleId }).eq("id", userId);
    },
    [supabase, userId]
  );

  // 장비 구매
  const handleEquipmentPurchase = useCallback(
    async (slot: EquipmentSlot, tier: EquipmentTier, price: number) => {
      const newGold = character.profile.gold - price;
      if (newGold < 0) return;

      const newEquipment: UserEquipment = { ...character.equipment, [slot]: tier };
      setCharacter((prev) => ({
        ...prev,
        profile: { ...prev.profile, gold: newGold },
        equipment: newEquipment,
      }));

      await Promise.all([
        supabase.from("users").update({ gold: newGold }).eq("id", userId),
        supabase.from("user_equipment").update({ [slot]: tier }).eq("user_id", userId),
      ]);
    },
    [character, supabase, userId]
  );

  // 가장 길게 이어 읽은 날 수 — 저장된 값(users.streak)이 아니라 기록 날짜로 직접 센다 (src/lib/reading/streak.ts).
  // 연속 독서 업적은 이 값으로 본다: "지금" 연속 일수로 보면 하루 쉬는 순간 달성한 업적이 사라진다.
  // (지금 이어지고 있는 연속 일수는 통계 탭이 자기가 받은 기록으로 센다)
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
      memoCount: 0, // Phase 3에서 메모 기능 추가
    };
  }, [books, character, bestStreak]);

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

  return (
    <div className="min-h-screen bg-[#F5F2ED] dark:bg-[#1A1F1A]">
      <Header gold={character.profile.gold} level={character.profile.level} />

      {/* 7일 미열람 책 리마인드 팝업 */}
      {forgottenBooks.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setForgottenBooks([])} />
          <div className="relative bg-white dark:bg-[#242B24] rounded-2xl shadow-xl w-full max-w-sm p-5 flex flex-col gap-3">
            <div className="text-center">
              <p className="text-3xl mb-1">📚</p>
              <h2 className="text-base font-bold text-gray-800 dark:text-gray-100">저를 잊으셨나요?</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                7일 이상 읽지 않은 책이 있어요
              </p>
            </div>
            <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
              {forgottenBooks.map((book) => (
                <div key={book.id} className="flex items-center gap-3 bg-[#F5F2ED] dark:bg-[#1A1F1A] rounded-xl px-3 py-2.5">
                  {book.cover_url ? (
                    <img src={book.cover_url} alt={book.title} className="w-9 h-12 object-cover rounded" />
                  ) : (
                    <div className="w-9 h-12 bg-gray-200 dark:bg-gray-700 rounded flex items-center justify-center text-lg">📖</div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{book.title}</p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{book.author}</p>
                    <div className="mt-1 h-1 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden w-full">
                      <div
                        className="h-full rounded-full bg-[#5B8C5A]"
                        style={{ width: `${Math.min(100, Math.round((book.read_pages / book.total_pages) * 100))}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5">{book.read_pages} / {book.total_pages}p</p>
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => setForgottenBooks([])}
              className="w-full py-2.5 bg-[#3D5A3E] hover:bg-[#2D4A2E] text-white rounded-xl text-sm font-medium transition-colors"
            >
              다시 읽어볼게요!
            </button>
          </div>
        </div>
      )}

      <main className="pt-12 pb-16 px-4 min-h-screen">
        <div className="max-w-lg mx-auto py-4">
          {activeTab === "library" && (
            <div className="flex flex-col gap-4">
              {/* 퀘스트 패널 — 서재 탭 상단 */}
              <QuestPanel quests={quests} />
              <LibraryTab
                books={books}
                userId={userId}
                logs={logs}
                onBooksChange={refreshBooks}
                onStatChange={handleStatChange}
                onMemoChange={refreshNotes}
                bookNotes={notes}
                today={today}
              />
            </div>
          )}
          {activeTab === "record" && (
            <RecordTab userId={userId} books={books} logs={logs} titles={character.titles} />
          )}
          {activeTab === "notes" && (
            <NotesTab userId={userId} books={books} onMemoChange={refreshNotes} />
          )}
          {activeTab === "character" && (
            <CharacterTab
              data={character}
              onTitleChange={handleTitleChange}
            />
          )}
          {activeTab === "shop" && (
            <ShopTab
              gold={character.profile.gold}
              equipment={character.equipment}
              onPurchase={handleEquipmentPurchase}
            />
          )}
          {activeTab === "achievements" && (
            <AchievementsTab
              stats={achievementStats}
              logsComplete={logsComplete}
            />
          )}
          {activeTab === "stats" && (
            <StatsTab
              userId={userId}
              today={today}
            />
          )}
        </div>
      </main>

      <BottomNav activeTab={activeTab} onChange={setActiveTab} />

      {widgetConnectOpen && (
        <WidgetConnectModal
          userId={userId}
          onClose={() => {
            setWidgetConnectOpen(false);
            // 새로고침해도 다시 뜨지 않게 주소에서 ?widget-connect 를 뗀다
            window.history.replaceState(null, "", window.location.pathname);
          }}
        />
      )}
    </div>
  );
}
