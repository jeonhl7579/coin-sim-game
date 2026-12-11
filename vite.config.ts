import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const CORE = 'src/{engine,game,config}';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@/': fileURLToPath(new URL('./src/', import.meta.url)),
      '@tests/': fileURLToPath(new URL('./tests/', import.meta.url)),
    },
  },
  test: {
    projects: [
      {
        // engine·game·config: DOM 없는 node 환경
        extends: true,
        test: {
          name: 'core',
          environment: 'node',
          // 엔진 테스트는 세계를 여러 번 만들어 무겁다. CI 러너는 로컬보다 2~3배 느려 기본 5초를 넘을 때가 있다.
          // 생성 시간 기준(1초, CI 2초)은 world.test.ts에서 따로 검사한다
          testTimeout: 20_000,
          // scripts/: 개발용 스크립트(검증 리포트용 내보내기)의 순수 함수
          include: [`${CORE}/**/*.test.ts`, 'scripts/**/*.test.ts'],
          benchmark: { include: [`${CORE}/**/*.bench.ts`] },
        },
      },
      {
        // store·components·pages: jsdom
        extends: true,
        test: {
          name: 'ui',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: [`${CORE}/**`],
          setupFiles: ['./tests/setup.ts'],
          benchmark: { include: [] },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/engine/**/*.ts', 'src/game/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.bench.ts'],
      // CLAUDE.md "테스트": 라인 90% [임시값]
      thresholds: { lines: 90 },
    },
  },
});
