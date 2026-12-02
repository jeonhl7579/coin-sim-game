// 시세 생성 벤치마크 (NFR-06: 1초 이내, conventions 8장). npm run bench
// 실제 통계(loadStats)로 잰다. 테스트의 2초 검사는 고정 통계(fixture)로 world.test.ts에서 한다.
import { test } from 'vitest';
import { loadStats } from './loadStats';
import { generateWorld } from './world';

test('generateWorld (실제 통계)', async ({ bench }) => {
  const stats = await loadStats();
  let seed = 0;
  await bench.compare(
    bench('호가 모드 없음', () => {
      generateWorld(stats, seed++, 'none');
    }),
    bench('호가 모드', () => {
      generateWorld(stats, seed++, 'tick');
    }),
  );
});
