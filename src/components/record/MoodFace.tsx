// 이 파일이 하는 일: 기분 5단계(1=힘듦 … 5=아주 좋음)를 선으로 그린 얼굴 — 이모지 대신 쓴다. 색은 글자색을 따라간다
// 화면을 읽어 주는 기능에는 숨겨 두므로, 이름(moodInfo(…).label)은 쓰는 쪽에서 글자나 aria-label로 넣는다

interface Props {
  mood: number;
  size?: number;
}

export function MoodFace({ mood, size = 30 }: Props) {
  const eyes = mood >= 5 ? "M8 14q2-5 5 0m6 0q2-5 5 0" : "M11 12v2m10-2v2";
  const mouth = `M10 ${mood < 3 ? 22 : 19}q6 ${(mood - 3) * 4} 12 0`;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth={size < 26 ? 2.4 : 1.9}
      className="block flex-none"
    >
      <circle cx="16" cy="16" r="14" />
      <path d={eyes + mouth} />
    </svg>
  );
}
