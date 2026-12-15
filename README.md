# Book Quest

책을 읽을수록 캐릭터가 성장하는 RPG 독서 기록 앱.

- 운영: https://bookquest.vimva12.workers.dev (Cloudflare Workers)
- 스택: Next.js 16 (App Router) · Supabase · Tailwind CSS v4 · OpenNext for Cloudflare

```bash
npm install
npm run dev        # http://localhost:3000 (.env.local 필요 — .env.local.example 참고)
npm run preview    # 운영과 같은 Workers 런타임으로 로컬 실행
npx tsc --noEmit   # 타입 체크
```

배포는 `master`에 push하면 Cloudflare Workers Builds가 한다.
구조·규칙·배포 설정은 [CLAUDE.md](CLAUDE.md)에 정리돼 있다.
