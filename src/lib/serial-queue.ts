// 이 파일이 하는 일: 비동기 작업을 "부른 순서대로, 한 번에 하나씩" 실행하는 줄 세우기
//
// 왜 필요한가: "DB에서 읽어서 → 계산해서 → 덮어쓰기"를 두 번 연달아 시작하면 둘이 겹쳐 돌면서,
// 먼저 시작한(= 옛 데이터를 읽은) 쪽이 나중에 끝나 새 값을 덮어쓸 수 있다.
// 줄을 세우면 앞 작업이 끝난 뒤에 다음 작업이 읽기 시작하므로, 마지막 작업이 항상 가장 새 데이터로 저장한다.
// (같은 화면 안에서만 지켜진다 — 다른 기기에서 동시에 쓰는 경우까지 막지는 못한다.
//  또 작업이 시간 초과로 끝난 경우, 이미 서버로 떠난 요청이 뒤늦게 처리되는 것까지는 막지 못한다.
//  그런 경우에도 스탯은 다음 기록 때 전체 기록으로 다시 계산되어 맞춰진다)

export type SerialQueue = <T>(task: () => Promise<T>) => Promise<T>;

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    // 앞 작업이 실패해도 다음 작업은 실행한다
    const run = tail.then(task, task);
    tail = run.catch(() => {});
    return run;
  };
}
