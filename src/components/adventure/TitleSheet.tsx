// 이 파일이 하는 일: 칭호 고르기 창 — 얻은 칭호를 골라 달고, 아직 잠긴 칭호의 조건을 모두 보여 준다
"use client";

import { Icon } from "@/components/ui/Icon";
import { SectionHead, Sheet } from "@/components/ui/kit";
import { ALL_TITLES } from "@/lib/game/titles";

export function TitleSheet({
  unlockedIds,
  selectedId,
  onSelect,
  onClose,
}: {
  unlockedIds: ReadonlySet<string>;
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const unlocked = ALL_TITLES.filter((t) => unlockedIds.has(t.id));
  const locked = ALL_TITLES.filter((t) => !unlockedIds.has(t.id));

  return (
    <Sheet title="칭호 고르기" variant="full" onClose={onClose}>
      <section className="border-t-2 border-ink">
        <SectionHead title="획득한 칭호" count={`${unlocked.length}개`} />
        {unlocked.map((t) => {
          const selected = t.id === selectedId;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                onSelect(t.id);
                onClose();
              }}
              className="bq-item"
            >
              <Icon name="adventure" size={20} className={selected ? "text-accent" : "text-muted"} />
              <span className="min-w-0 flex-1">
                <span className={`block text-[17px] font-semibold ${selected ? "text-accent" : ""}`}>{t.name}</span>
                <span className="mt-0.5 block text-[13px] text-muted">Tier {t.tier} · {t.condition}</span>
              </span>
              {selected && (
                <span className="flex flex-none items-center gap-1 text-[13px] font-semibold text-accent">
                  <Icon name="check" size={18} />
                  착용 중
                </span>
              )}
            </button>
          );
        })}
      </section>

      {locked.length > 0 && (
        <section className="mt-6 border-t border-line">
          <SectionHead title="앞으로 얻을 칭호" count={`${locked.length}개`} />
          {locked.map((t) => (
            <div key={t.id} className="bq-item">
              <Icon name="lock" size={20} className="text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold text-muted">
                  {t.name}
                  <span className="sr-only"> (잠김)</span>
                </span>
                <span className="mt-0.5 block text-[13px] text-muted">Tier {t.tier} · {t.condition}</span>
              </span>
            </div>
          ))}
        </section>
      )}
    </Sheet>
  );
}
