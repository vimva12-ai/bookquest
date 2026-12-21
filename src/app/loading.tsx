// 이 파일이 하는 일: 첫 화면(/)의 데이터를 서버에서 가져오는 동안 먼저 보여 주는 뼈대 화면
//
// 이 파일이 있으면 Next.js가 이 화면을 먼저 보내고(streaming), 서재 데이터는 준비되는 대로 이어서 보낸다.
// 그 사이 브라우저는 JS·CSS를 미리 받아 둘 수 있어서 첫 화면이 덜 기다려진다.
// 모양은 AppShell(헤더·서재 탭·하단 탭 바)에 맞췄다. 클라이언트 코드 없이 HTML만 쓴다.
export default function Loading() {
  return (
    <div className="min-h-screen bg-[#F5F2ED] dark:bg-[#1A1F1A]" aria-busy="true">
      <header className="fixed top-0 left-0 right-0 z-40 h-12 flex items-center justify-between px-4 bg-white dark:bg-[#242B24] border-b border-[#E8E4DD] dark:border-[#333D33] shadow-sm">
        <div className="flex items-center gap-2">
          <span className="text-xl">⚔️</span>
          <span className="font-bold text-gray-800 dark:text-gray-100 text-base tracking-tight">
            Book Quest
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="h-6 w-14 rounded-full bg-[#EEEAE3] dark:bg-white/10" />
          <div className="h-6 w-12 rounded-full bg-[#EEEAE3] dark:bg-white/10" />
        </div>
      </header>

      <main className="pt-12 pb-16 px-4 min-h-screen">
        <div className="max-w-lg mx-auto py-4 flex flex-col gap-4 animate-pulse">
          <p className="sr-only">서재를 불러오는 중…</p>
          {/* 퀘스트 패널 자리 */}
          <div className="h-36 rounded-2xl bg-white dark:bg-[#242B24] border border-[#E8E4DD] dark:border-[#333D33]" />
          {/* 책 카드 자리 */}
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="flex gap-3 p-4 rounded-2xl bg-white dark:bg-[#242B24] border border-[#E8E4DD] dark:border-[#333D33]"
            >
              <div className="w-12 h-16 rounded bg-[#EEEAE3] dark:bg-white/10" />
              <div className="flex-1 flex flex-col gap-2 pt-1">
                <div className="h-3.5 w-3/4 rounded bg-[#EEEAE3] dark:bg-white/10" />
                <div className="h-3 w-1/2 rounded bg-[#EEEAE3] dark:bg-white/10" />
                <div className="h-1.5 w-full mt-2 rounded-full bg-[#EEEAE3] dark:bg-white/10" />
              </div>
            </div>
          ))}
        </div>
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-40 h-16 bg-white dark:bg-[#242B24] border-t border-[#E8E4DD] dark:border-[#333D33]" />
    </div>
  );
}
