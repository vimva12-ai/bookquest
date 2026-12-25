// 이 파일이 하는 일: 숫자 여러 개를 가는 선으로 나눠 한 줄에 보여 준다 (주간 회고 요약, 통계의 기간 세부 지표)
interface Item {
  label: string;
  value: number | string;
  unit: string;
}

export function StatRow({ items, className = "" }: { items: Item[]; className?: string }) {
  return (
    <dl className={`flex divide-x divide-hair border-y border-hair py-3 ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0 flex-1 px-1 text-center">
          <dt className="whitespace-nowrap text-[13px] text-muted">{item.label}</dt>
          <dd className="mt-0.5 whitespace-nowrap text-[17px] font-semibold">
            {item.value}
            <span className="ml-0.5 text-[13px] font-normal text-muted">{item.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
