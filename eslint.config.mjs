// ESLint 설정 — eslint-config-next 16부터 Flat Config를 직접 export하므로 FlatCompat 불필요
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // eslint-plugin-react-hooks v7(eslint-config-next 16)에서 새로 추가된 규칙.
      // 마운트 시 localStorage/테마 읽기 등 기존 패턴 6곳이 걸리므로 우선 경고로 낮춘다.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  globalIgnores([
    "node_modules/**",
    ".next/**",
    ".open-next/**",
    ".wrangler/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 별도 Worker(Book Quest 메모 커넥터) — 자체 tsconfig로 검사한다
    "mcp-worker/**",
  ]),
]);

export default eslintConfig;
