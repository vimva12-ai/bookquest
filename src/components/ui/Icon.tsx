// 이 파일이 하는 일: 앱 전체에서 쓰는 선 아이콘 (굵기 2px, 24×24) — 이모지 대신 쓴다. 색은 글자색을 따라간다
const PATHS = {
  home: "M3 10 12 3l9 7v11h-7v-7h-4v7H3Z",
  library: "M4 4v16M9 4v16M14 5l4-1 4 15-4 1Z",
  record: "M12 4H4v17h16v-8 M9 15l1-4 9-9 3 3-9 9Z M17 4l3 3",
  notes: "M4 3h16v12l-6 6H4Z M14 21v-6h6 M8 8h8M8 12h4",
  adventure: "M12 2 21 6v6q0 6-9 10-9-4-9-10V6Z M12 7v8m-4-4h8",
  settings: "M10 2h4l.7 2.6 2.1 1.2 2.6-.6 2 3.6-1.9 2v2.4l1.9 2-2 3.6-2.6-.6-2.1 1.2L14 22h-4l-.7-2.6-2.1-1.2-2.6.6-2-3.6 1.9-2v-2.4l-1.9-2 2-3.6 2.6.6 2.1-1.2Z M15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0",
  coin: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7l4 5-4 5-4-5Z",
  fire: "M12 2c1 6-6 7-5 12-2-1-2-3-2-3-4 11 13 16 15 4 1-4-2-7-3-8 0 2-1 3-2 3 1-4-1-7-3-8Z M9 21q-1-3 3-7 4 4 3 7",
  right: "m9 5 7 7-7 7",
  left: "m15 5-7 7 7 7",
  back: "M21 12H3m8-8-8 8 8 8",
  up: "M6 18 18 6M6 6h12v12",
  down: "m5 9 7 7 7-7",
  plus: "M4 12h16M12 4v16",
  minus: "M4 12h16",
  close: "M5 5l14 14M5 19 19 5",
  more: "M5 12h.5m6.3 0h.5m6.3 0h.5",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l6 6",
  filter: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7ZM13 14h4v6h-4Z",
  sort: "M6 3v18m-4-4 4 4 4-4M12 5h10m-10 6h7m-7 6h4",
  check: "m4 12 5 5 11-11",
  lock: "M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3m-4 5v2",
  trophy: "M6 3h12v6a6 6 0 1 1-12 0ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v6m-5 0h10",
  map: "M4 4h4v4H4Zm12 3h5v5h-5ZM7 16h5v5H7ZM8 7l8 2m1 3-6 5M6 8l3 8",
  calendar: "M3 5h18v16H3ZM7 3v4m10-4v4M3 10h18M8 15h2m4 0h2",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  spark: "M10 4q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9ZM19 2v6m-3-3h6",
  shop: "M4 8h16l1 13H3ZM8 10V7a4 4 0 1 1 8 0v3",
  stats: "M4 20v-8m8 8V4m8 16V9",
  trash: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7",
  reset: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  camera: "M2 7h5l2-3h6l2 3h5v13H2ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  link: "M10 13a4 4 0 0 1 0-6l3-3a5 5 0 0 1 7 7l-2 2M14 11a4 4 0 0 1 0 6l-3 3a5 5 0 0 1-7-7l2-2",
  target: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q4 4 4 9t-4 9q-4-4-4-9t4-9",
  tag: "M3 3h9l9 9-9 9-9-9ZM7.5 7.5h.5",
  share: "M12 15V3m-4 4 4-4 4 4M5 11v10h14V11",
  move: "M4 5h8l2 3h6v12H4ZM9 14h6m-3-3 3 3-3 3",
  moon: "M20 14A8.5 8.5 0 1 1 10 4a7 7 0 0 0 10 10Z",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v6m0-10v.5",
  eye: "M2 12q4-7 10-7t10 7q-4 7-10 7T2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  pin: "M8 3h8l-1 7 4 4H5l4-4ZM12 14v7",
  checklist: "m3 6 2 2 4-4M3 17l2 2 4-4M13 6h8M13 17h8",
  image: "M3 5h18v14H3ZM3 16l5-5 5 5 3-3 5 5M15.5 9.5h.5",
  download: "M12 3v12m-4-4 4 4 4-4M5 13v8h14v-8",
} as const;

export type IconName = keyof typeof PATHS;

interface Props {
  name: IconName;
  size?: number;
  className?: string;
}

export function Icon({ name, size = 22, className }: Props) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.5 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`block flex-none ${className ?? ""}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** 앱 표시 (펼친 책) — 오늘 화면 날짜 앞, 로그인 화면 */
export function BookMark({ size = 26 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={(size * 28) / 26} viewBox="0 0 26 28" fill="currentColor" className="block flex-none text-accent">
      <path d="M1 3 12 8v18L1 21zm13 5 11-5v5l-11 5zm0 7 11-5v11l-11 5z" />
    </svg>
  );
}
