// 이 파일이 하는 일: 휴대폰 "뒤로" 버튼(브라우저 뒤로가기)으로 창·상세 화면을 하나씩 닫게 한다
//
// 앱은 주소가 하나(/)라서, 그냥 두면 책 상세나 메모 창을 연 채 뒤로를 눌렀을 때 앱이 통째로 닫힌다.
// 그래서 "닫을 수 있는 것"(다른 탭·상세 화면·창)이 열릴 때마다 브라우저 기록을 한 칸씩 쌓고,
// 뒤로를 누르면 맨 위 것부터 닫는다. 화면의 ✕·← 버튼으로 닫으면 쌓아 둔 기록도 같이 치운다.
//
// entries.length = 지금 닫을 수 있는 것의 수(원하는 깊이), history.state[KEY] = 실제로 쌓인 깊이.
// 둘을 맞추는 일(reconcile)은 한 박자 늦게 한 번만 한다 — 창을 닫으면서 바로 다른 화면을 열 때
// 기록을 뺐다 넣지 않게, 그리고 React 개발 모드가 effect를 두 번 실행해도 괜찮게.
import { useEffect, useRef } from "react";

const KEY = "bqDepth";

/** 닫는 함수. 지금은 닫을 수 없으면(저장 중 등) false를 돌려준다 → 그대로 두고, 그 아래 것도 닫지 않는다 */
export type CloseHandler = () => boolean | void;

interface Entry {
  close: CloseHandler;
  under: boolean; // 창이 아니라 화면이면 true — 언제 등록하든 모든 창보다 아래에 둔다
  order: number; // 연 순서 (다시 등록해도 원래 자리로 돌아가게)
}

const entries: Entry[] = []; // 아래에서 위 순서
let nextOrder = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let moving = false; // 우리가 부른 history.go()가 끝나기를 기다리는 중
let listening = false;

function depthNow(): number {
  const state = window.history.state as Record<string, unknown> | null;
  const depth = state?.[KEY];
  return typeof depth === "number" ? depth : 0;
}

function reconcile() {
  timer = null;
  if (moving) return; // popstate가 오면 다시 맞춘다
  const have = depthNow();
  const want = entries.length;
  if (want > have) {
    // Next.js가 state에 넣어 둔 값은 그대로 두고 깊이만 더한다
    for (let d = have + 1; d <= want; d++) window.history.pushState({ ...window.history.state, [KEY]: d }, "");
  } else if (want < have) {
    moving = true;
    window.history.go(want - have);
  }
}

function schedule() {
  if (timer === null) timer = setTimeout(reconcile, 0);
}

function add(entry: Entry) {
  const above = entries.findIndex((e) => (e.under === entry.under ? e.order > entry.order : entry.under));
  entries.splice(above < 0 ? entries.length : above, 0, entry);
}

function remove(entry: Entry): boolean {
  const i = entries.indexOf(entry);
  if (i >= 0) entries.splice(i, 1);
  return i >= 0;
}

function onPopState() {
  if (moving) {
    moving = false;
    schedule(); // 그사이 새로 열린 것이 있으면 다시 쌓는다
    return;
  }
  // 사용자가 뒤로를 눌렀다 → 줄어든 깊이만큼 위에서부터 닫는다
  const have = depthNow();
  while (entries.length > have) {
    const top = entries[entries.length - 1];
    if (top.close() === false) break;
    remove(top);
  }
  schedule(); // 닫히지 않은 것이 있거나 "앞으로" 버튼으로 깊이가 더 깊어졌으면 다시 맞춘다
}

/**
 * count개만큼 뒤로 갈 수 있게 한다. 뒤로를 한 번 누를 때마다 onBack을 한 번 부른다.
 * under: 화면(탭·상세)은 true. React가 화면 쪽 effect를 창보다 늦게(또는 다시) 실행해도 "뒤로"가 창부터 닫게 한다
 */
export function useBackEntries(count: number, onBack: CloseHandler, under = false) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (!listening) {
      listening = true;
      window.addEventListener("popstate", onPopState);
      // 브라우저가 스스로 스크롤을 되돌리지 않게 — 화면마다 보던 자리는 AppShell이 기억했다가 되돌린다
      window.history.scrollRestoration = "manual";
    }
    let alive = true;
    const mine: Entry[] = [];
    for (let i = 0; i < count; i++) {
      const entry: Entry = {
        under,
        order: nextOrder++,
        close: () => {
          if (latest.current() === false) return false;
          // 닫는 대신 "정말 닫을까요?"를 띄운 경우처럼 화면이 그대로면 원래 자리에 다시 등록한다
          setTimeout(() => {
            if (!alive || entries.includes(entry)) return;
            add(entry);
            schedule();
          }, 300);
        },
      };
      mine.push(entry);
      add(entry);
    }
    schedule();
    return () => {
      alive = false;
      if (mine.filter(remove).length > 0) schedule();
    };
  }, [count, under]);
}

/** 화면에 떠 있는 동안 휴대폰 "뒤로"로 닫히는 창 */
export function useBackClose(onClose: CloseHandler) {
  useBackEntries(1, onClose);
}
