// 이 파일이 하는 일: 화면마다 같은 모양으로 쓰는 공통 부품 — 화면 제목 줄, 구역 제목, 탭, 창(Sheet), 표지, 진행 막대, 빈 화면, 알림
// 모양(크기·색)은 src/app/globals.css의 bq-* 클래스에 있다
"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { useBackClose, type CloseHandler } from "@/lib/back-stack";

/* ─── 화면 제목 줄 ─────────────────────────────────────── */
export function ScreenHeader({
  title,
  onBack,
  children,
}: {
  title: ReactNode;
  onBack?: () => void;
  children?: ReactNode; // 오른쪽 버튼들
}) {
  return (
    <header className="flex min-h-[76px] items-center gap-1.5">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="뒤로" className="bq-icon -ml-3">
          <Icon name="back" />
        </button>
      )}
      <h1 className="min-w-0 flex-1 text-[26px] leading-[1.3] tracking-[-0.055em]">{title}</h1>
      <div className="flex flex-none items-center gap-0.5">{children}</div>
    </header>
  );
}

/* ─── 구역 제목 (오른쪽에 "서재 >" 같은 이동 버튼) ──────── */
export function SectionHead({ title, count, children }: { title: ReactNode; count?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-[62px] items-center justify-between gap-2.5 pt-1.5">
      <h2 className="text-[20px] leading-[1.35]">
        {title}
        {count !== undefined && <span className="ml-1.5 text-[17px] text-accent">{count}</span>}
      </h2>
      {children}
    </div>
  );
}

/** 구역 제목 오른쪽의 "전체 보기 >" */
export function MoreLink({ onClick, children, label }: { onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="bq-link flex-none justify-end">
      {children}
      <Icon name="right" size={16} />
    </button>
  );
}

/* ─── 탭·칸 나눈 고르기 ────────────────────────────────── */
export interface Option<T extends string> {
  id: T;
  label: ReactNode;
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: readonly Option<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`bq-tabs ${className}`}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Segment<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: readonly Option<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`bq-segment ${className}`}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ─── 진행 막대 ────────────────────────────────────────── */
export function Track({ percent, className = "", color }: { percent: number; className?: string; color?: string }) {
  return (
    <span className={`bq-track ${className}`}>
      <i style={{ width: `${Math.min(100, Math.max(0, percent))}%`, ...(color ? { background: color } : {}) }} />
    </span>
  );
}

/* ─── 책 표지 (없으면 책 아이콘) ───────────────────────── */
export function Cover({ url, width = 38, className = "" }: { url?: string | null; width?: number; className?: string }) {
  const style = { width, height: Math.round((width * 176) / 120) };
  if (!url) {
    return (
      <span style={style} className={`grid flex-none place-items-center bg-wash text-muted ${className}`}>
        <Icon name="book" size={Math.round(width * 0.5)} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" style={style} className={`block flex-none rounded-[1px] object-cover outline outline-1 -outline-offset-1 outline-black/10 ${className}`} />
  );
}

/* ─── 누르는 목록 한 줄 ────────────────────────────────── */
export function RowButton({
  onClick,
  title,
  sub,
  end,
  icon,
  disabled,
}: {
  onClick: () => void;
  title: ReactNode;
  sub?: ReactNode;
  end?: ReactNode; // 없으면 ">"
  icon?: IconName;
  disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="bq-item">
      {icon && <Icon name={icon} size={20} className="text-muted" />}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {sub && <span className="mt-0.5 block text-[13px] text-muted">{sub}</span>}
      </span>
      {end ?? <Icon name="right" size={16} />}
    </button>
  );
}

/* ─── 빈 화면 ──────────────────────────────────────────── */
export function Empty({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="py-[38px] text-center text-muted">
      <p className="leading-[1.75]">{children}</p>
      {action && onAction && (
        <button type="button" onClick={onAction} className="mt-3 inline-flex min-h-11 items-center px-3 font-semibold text-accent">
          {action}
        </button>
      )}
    </div>
  );
}

/* ─── 창: 아래에서 올라오는 창 / 전체 화면 / 작은 확인 창 ──
   휴대폰 "뒤로"·Esc·바깥 누르기로 닫힌다 (closeOnOutside=false면 ✕·뒤로·Esc만).
   busy면 저장 중이라 어떤 방법으로도 닫히지 않는다 — "뒤로"를 눌러도 창이 그대로 남는다. */
export function Sheet({
  title,
  onClose,
  children,
  variant = "sheet",
  closeOnOutside = true,
  busy = false,
  z = 50,
  headerRight,
}: {
  title: ReactNode;
  onClose: CloseHandler;
  children: ReactNode;
  variant?: "sheet" | "full" | "confirm";
  closeOnOutside?: boolean;
  busy?: boolean;
  z?: number;
  headerRight?: ReactNode;
}) {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  // 저장 중이면 false — 휴대폰 "뒤로"도 이 창과 그 아래 화면을 닫지 않는다
  const close = () => (busy ? false : onClose());
  useSheetBehavior(boxRef, close);

  const box =
    variant === "full"
      ? "mx-auto h-dvh w-full max-w-[480px] pt-[calc(12px+env(safe-area-inset-top))]"
      : variant === "confirm"
        ? "m-auto w-[min(90%,400px)] max-h-[90dvh] rounded pt-4"
        : "mx-auto mt-auto w-full max-w-[480px] max-h-[95dvh] rounded-t pt-4";

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 flex bg-[rgb(12_15_12/0.46)]"
      style={{ zIndex: z }}
      onClick={(e) => {
        e.stopPropagation(); // 포털이어도 React 이벤트는 부모 창으로 올라간다 — 부모의 "바깥 누르기"로 가지 않게
        if (closeOnOutside && pressedOutside.current && e.target === e.currentTarget) close();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget; // 글자를 끌어 고르다 창 밖에서 손을 떼도 닫히지 않게
      }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`bq-sheet relative overflow-y-auto overscroll-contain bg-paper px-[var(--pad)] pb-[calc(24px+env(safe-area-inset-bottom))] outline-none ${box}`}
      >
        <div className="mb-3 flex items-center justify-between gap-2.5">
          <h2 id={titleId} className="min-w-0 flex-1 text-[20px] leading-[1.35]">{title}</h2>
          {headerRight}
          <button type="button" onClick={close} disabled={busy} aria-label="닫기" className="bq-icon -mr-2.5">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

// 열려 있는 창들 (맨 위 창만 Esc에 반응한다)
const openSheets: symbol[] = [];
let scrollLocks = 0;

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

// Tab 키로 옮겨 다닐 때 뒤 화면으로 나가지 않고 창 안에서 돈다. 창 위에 뜬 알림의 버튼("되돌리기")은 창의 맨 뒤에 이어진 것으로 본다
function keepFocusInside(e: KeyboardEvent, box: HTMLElement) {
  const seen = (el: HTMLElement) => el.getClientRects().length > 0;
  const inBox = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(seen);
  const items = [...inBox, ...[...document.querySelectorAll<HTMLElement>("[data-toast] button:not(:disabled)")].filter(seen)];
  if (items.length === 0) return e.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const now = document.activeElement;
  if (at === -1 && box.contains(now) && (now !== box || !e.shiftKey)) return; // 방금 열린 창(창 자체에 초점) 등 — 브라우저가 다음 칸으로 간다
  const step = e.shiftKey ? -1 : 1;
  // 창 안에서 창 안으로 가는 것은 브라우저에 맡긴다
  if (at >= 0 && at < inBox.length && at + step >= 0 && at + step < inBox.length) return;
  e.preventDefault();
  const next = at === -1 ? (e.shiftKey ? items.length - 1 : 0) : (at + step + items.length) % items.length;
  items[next].focus();
}

/** 창의 공통 동작: 뒤로·Esc로 닫기, 뒤 화면 스크롤 막기, 열릴 때 초점 옮기기(닫히면 되돌리기)와 가두기. Sheet를 쓰지 않는 전체 화면 창도 이것만 부르면 된다 */
export function useSheetBehavior(ref: React.RefObject<HTMLElement | null>, onClose: CloseHandler) {
  const latest = useRef(onClose);
  // 창을 연 버튼. 안쪽 autoFocus 입력칸이 초점을 가져가기 전에 기억한다
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    latest.current = onClose;
  });
  useBackClose(() => latest.current());

  useEffect(() => {
    const me = Symbol("sheet");
    openSheets.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (openSheets.at(-1) !== me) return;
      if (e.key === "Tab" && ref.current) return keepFocusInside(e, ref.current);
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKey);
    // 안에 autoFocus 입력칸이 있으면 그대로 두고, 없으면 창 자체로 초점을 옮긴다
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus({ preventScroll: true });
    if (scrollLocks++ === 0) document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      openSheets.splice(openSheets.indexOf(me), 1);
      if (--scrollLocks === 0) document.documentElement.style.overflow = "";
      opener?.focus?.({ preventScroll: true });
    };
    // 열릴 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/* ─── 짧은 알림 (아래쪽) ───────────────────────────────── */
export function Toast({ children, z = 60 }: { children: ReactNode; z?: number }) {
  return (
    <div
      role="status"
      data-toast
      style={{ zIndex: z }}
      className="bq-appear fixed bottom-[calc(var(--nav-h)+14px)] left-1/2 flex w-[min(calc(100%-32px),440px)] -translate-x-1/2 items-center justify-between gap-2.5 rounded bg-ink px-[18px] py-[15px] text-[15px] text-paper"
    >
      {children}
    </div>
  );
}
