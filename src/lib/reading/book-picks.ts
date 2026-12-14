// 이 파일이 하는 일: 통계 탭 "추천 도서"에 쓰는 장르별 추천 책 목록과 독서법 책 목록
// 널리 알려진 국내 출간 도서만 넣는다. 책을 바꾸거나 추가할 때는 제목·저자가 실제 국내판과 같은지 확인할 것.
import type { Genre } from "@/types/database";

export interface BookPick {
  title: string;
  author: string;
  note: string; // 한 줄 소개
}

export const BOOK_PICKS: Record<Genre, BookPick[]> = {
  wisdom: [
    { title: "사피엔스", author: "유발 하라리", note: "인류의 역사를 한 흐름으로 꿰어 보는 책" },
    { title: "코스모스", author: "칼 세이건", note: "우주를 이야기처럼 풀어낸 과학 고전" },
    { title: "팩트풀니스", author: "한스 로슬링", note: "데이터로 세상을 바로 보는 연습" },
    { title: "총, 균, 쇠", author: "재레드 다이아몬드", note: "문명의 차이가 어디서 왔는지 묻는 책" },
    { title: "정의란 무엇인가", author: "마이클 샌델", note: "일상의 딜레마로 배우는 정치철학" },
    { title: "물고기는 존재하지 않는다", author: "룰루 밀러", note: "과학과 에세이가 만난 논픽션" },
    { title: "이기적 유전자", author: "리처드 도킨스", note: "유전자의 눈으로 다시 본 생명과 진화" },
  ],
  empathy: [
    { title: "아몬드", author: "손원평", note: "감정을 잘 느끼지 못하는 소년의 성장 이야기" },
    { title: "불편한 편의점", author: "김호연", note: "동네 편의점에서 펼쳐지는 따뜻한 이야기" },
    { title: "소년이 온다", author: "한강", note: "1980년 5월 광주를 정면으로 마주한 소설" },
    { title: "데미안", author: "헤르만 헤세", note: "자기 자신을 찾아가는 성장 고전" },
    { title: "파친코", author: "이민진", note: "4대에 걸친 재일 한인 가족의 대서사" },
    { title: "달러구트 꿈 백화점", author: "이미예", note: "꿈을 사고파는 상점을 그린 판타지 소설" },
    { title: "노인과 바다", author: "어니스트 헤밍웨이", note: "짧고 강렬한 불굴의 이야기" },
  ],
  insight: [
    { title: "아주 작은 습관의 힘", author: "제임스 클리어", note: "작은 습관이 큰 변화를 만드는 원리" },
    { title: "원씽", author: "게리 켈러, 제이 파파산", note: "가장 중요한 한 가지에 집중하는 법" },
    { title: "미움받을 용기", author: "기시미 이치로, 고가 후미타케", note: "대화로 풀어낸 아들러 심리학" },
    { title: "생각에 관한 생각", author: "대니얼 카너먼", note: "빠른 직관과 느린 이성, 두 사고 체계" },
    { title: "돈의 속성", author: "김승호", note: "돈을 대하는 태도와 원칙" },
    { title: "몰입", author: "황농문", note: "몰입을 일상에서 훈련하는 방법" },
  ],
  creation: [
    { title: "지구 끝의 온실", author: "김초엽", note: "멸망 이후의 세계를 그린 한국 SF" },
    { title: "프로젝트 헤일메리", author: "앤디 위어", note: "과학으로 위기를 풀어 가는 우주 생존기" },
    { title: "미생", author: "윤태호", note: "직장인의 하루를 바둑에 빗댄 만화" },
    { title: "우리가 빛의 속도로 갈 수 없다면", author: "김초엽", note: "따뜻한 시선의 SF 단편집" },
    { title: "서양미술사", author: "에른스트 곰브리치", note: "미술의 흐름을 이야기로 읽는 입문서" },
    { title: "삼체", author: "류츠신", note: "외계 문명과의 접촉을 그린 대작 SF" },
  ],
};

/** 처음 시작하는 사람에게 권하는 읽기 쉬운 책 (장르별 1권) */
export const STARTER_PICKS: Array<{ genre: Genre; title: string }> = [
  { genre: "empathy", title: "불편한 편의점" },
  { genre: "insight", title: "아주 작은 습관의 힘" },
  { genre: "creation", title: "우리가 빛의 속도로 갈 수 없다면" },
];

/** 독서법·습관 책 */
export const METHOD_BOOKS = {
  habit:   { title: "아주 작은 습관의 힘", author: "제임스 클리어", note: "매일 읽는 습관을 붙이는 데 바로 쓸 수 있는 원리" },
  deep:    { title: "독서의 기술", author: "모티머 J. 애들러, 찰스 반 도렌", note: "한 권을 깊이 읽는 단계별 방법" },
  feeling: { title: "책은 도끼다", author: "박웅현", note: "문장을 천천히 곱씹으며 읽는 법" },
} satisfies Record<string, BookPick>;

/** 제목 비교용 — 공백·문장부호를 지우고 소문자로 */
export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}
