// 이 파일이 하는 일: 첫 화면(/)의 데이터를 서버에서 가져오는 동안 먼저 보여 주는 뼈대 화면
//
// 이 파일이 있으면 Next.js가 이 화면을 먼저 보내고(streaming), 서재 데이터는 준비되는 대로 이어서 보낸다.
// 그 사이 브라우저는 JS·CSS를 미리 받아 둘 수 있어서 첫 화면이 덜 기다려진다.
// 모양은 오늘 화면(TodayTab)에 맞췄다. 클라이언트 코드 없이 HTML만 쓴다.
const Bar = ({ className }: { className: string }) => <div className={`rounded bg-wash ${className}`} />;

export default function Loading() {
  return (
    <div
      aria-busy="true"
      className="mx-auto min-h-dvh max-w-[480px] bg-paper px-[var(--pad)] pt-[env(safe-area-inset-top)]"
    >
      <p className="sr-only">오늘의 기록을 불러오고 있어요…</p>
      <div aria-hidden="true" className="animate-pulse">
        <div className="flex min-h-[76px] items-center justify-between">
          <Bar className="h-7 w-32" />
          <Bar className="h-6 w-20" />
        </div>
        <Bar className="mt-3 h-4 w-24" />
        <Bar className="mt-3 h-14 w-40" />
        <Bar className="mt-4 h-4 w-52" />
        <Bar className="mt-6 h-16 w-full" />
        <div className="mt-8 border-t border-line pt-6">
          <Bar className="h-5 w-28" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4 border-b border-hair py-4">
              <Bar className="h-14 w-[38px]" />
              <div className="flex-1">
                <Bar className="h-4 w-3/4" />
                <Bar className="mt-2.5 h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 h-[var(--nav-h)] border-t border-line bg-paper" />
    </div>
  );
}
