// 이 파일이 하는 일: 작은 막대그래프 (주간 회고의 요일별 쪽수, 통계의 요일별 평균) — 숫자를 막대 위에 바로 적는다
// Recharts 없이 그려서 일기·회고 화면 코드가 가벼운 채로 남는다
"use client";

export interface MiniBar {
  key: string;
  label: string;
  value: number;
  ariaLabel: string;
  on?: boolean; // 강조할 막대 (오늘 / 가장 많이 읽는 요일)
  future?: boolean; // 아직 오지 않은 날 — 막대도 숫자도 없다
  onClick?: () => void;
}

export function MiniBars({ bars, height = 72 }: { bars: MiniBar[]; height?: number }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <div className="flex">
      {bars.map((b) => {
        const body = (
          <>
            {!b.future && <span className="text-[13px] leading-5">{b.value.toLocaleString()}</span>}
            {!b.future && (
              <span
                aria-hidden="true"
                className={`w-[48%] max-w-8 rounded-t-[2px] ${b.on ? "bg-accent" : b.value > 0 ? "bg-bar" : "bg-line"}`}
                style={{ height: Math.max(2, Math.round((b.value / max) * height)) }}
              />
            )}
            <span className="flex h-[30px] w-full items-end justify-center border-t border-line text-[13px] leading-5">
              <span className={b.on ? "border-b-2 border-accent px-[3px]" : "pb-0.5"}>{b.label}</span>
            </span>
          </>
        );
        const cls = `flex min-w-0 flex-1 flex-col items-center justify-end ${b.on ? "font-semibold text-accent" : "text-muted"}`;
        const style = { minHeight: height + 50 };
        return b.onClick && !b.future ? (
          <button key={b.key} type="button" onClick={b.onClick} aria-label={b.ariaLabel} className={cls} style={style}>
            {body}
          </button>
        ) : (
          <div key={b.key} role="img" aria-label={b.ariaLabel} className={cls} style={style}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
