// 이 파일이 하는 일: 저장 버튼이 순식간에 두 번 눌려도 한 번만 저장하게 한다
// "저장 중" 표시(state)는 화면이 다시 그려져야 바뀌어서, 그 전에 또 눌리면 막지 못한다 → ref로 바로 막는다
import { useCallback, useRef } from "react";

/** 돌려주는 함수로 감싼 일은 한 번에 하나만 돈다. 앞의 것이 끝나기 전에 온 것은 버린다 */
export function useSingleRun() {
  const running = useRef(false);
  return useCallback(async (job: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    try {
      await job();
    } finally {
      running.current = false;
    }
  }, []);
}
