// 이 파일이 하는 일: 크레딧 창 — 그림·글꼴을 누가 만들었는지, 책 정보를 어디서 가져오는지
"use client";

import type { ReactNode } from "react";
import { Sheet } from "@/components/ui/kit";

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-hair py-4 leading-[1.75] last:border-0">
      <h3 className="mb-1 text-[15px]">{title}</h3>
      {children}
    </section>
  );
}

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="bq-link !text-accent">
      {children}
    </a>
  );
}

export function CreditsModal({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="크레딧과 도서 정보 출처" onClose={onClose}>
      <Part title="캐릭터와 장비 그림">
        <p>Book Quest만의 도트 그림이에요. 그림은 OpenAI Codex(GPT)가 그렸고, 앱에 맞게 다듬어 넣었어요.</p>
      </Part>
      <Part title="책 검색과 표지">
        <p>카카오(Daum) 책 검색 API</p>
        <Out href="https://developers.kakao.com">developers.kakao.com</Out>
      </Part>
      <Part title="책 쪽수">
        <p>출처: 국립중앙도서관 OpenAPI. 없는 책은 다른 독서가들이 적은 쪽수를 써요.</p>
        <Out href="https://www.nl.go.kr">www.nl.go.kr</Out>
      </Part>
      <Part title="글꼴">
        <p>IBM Plex Sans KR (SIL Open Font License 1.1)</p>
      </Part>
    </Sheet>
  );
}
