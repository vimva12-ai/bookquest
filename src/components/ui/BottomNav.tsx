// 이 파일이 하는 일: 하단 메뉴 — 오늘 · 서재 · 기록 · 노트 · 모험
"use client";

import { Icon } from "./Icon";

export type TabId = "today" | "library" | "record" | "notes" | "adventure";

const TABS = [
  { id: "today", icon: "home", label: "오늘" },
  { id: "library", icon: "library", label: "서재" },
  { id: "record", icon: "record", label: "기록" },
  { id: "notes", icon: "notes", label: "노트" },
  { id: "adventure", icon: "adventure", label: "모험" },
] as const;

export function BottomNav({ activeTab, onChange }: { activeTab: TabId; onChange: (tab: TabId) => void }) {
  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed bottom-0 left-1/2 z-40 flex h-[var(--nav-h)] w-full max-w-[480px] -translate-x-1/2 border-t border-line bg-paper px-1 pb-[env(safe-area-inset-bottom)]"
    >
      {TABS.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            aria-current={active ? "page" : undefined}
            className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[13px] font-semibold ${
              active ? "text-accent" : "text-muted"
            }`}
          >
            <Icon name={tab.icon} size={23} />
            {tab.label}
            {active && <span className="absolute bottom-1 h-[3px] w-[30px] bg-current" />}
          </button>
        );
      })}
    </nav>
  );
}
