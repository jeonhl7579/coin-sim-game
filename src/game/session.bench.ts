// 틱 처리 벤치마크 (NFR-05: game 로직 틱당 2ms 이하 [임시값], conventions 8장). npm run bench
// 실제 통계로 판을 만들고, 체결되지 않을 지정가 20건을 걸어 둔 채 잰다.
import { test } from 'vitest';
import { play } from './clock';
import {
  applyOrder,
  createGameState,
  createSession,
  loadGameStats,
  priceAt,
  stepGame,
  type GameState,
} from './session';

const PENDING_ORDERS = 20;
/** 1배속 세부 단계 하나 (ms) */
const STEP = 300;

test('stepGame (실제 통계)', async ({ bench }) => {
  const stats = await loadGameStats();
  const session = createSession(stats, 1, 'none');
  let start = createGameState(session);
  for (let i = 0; i < PENDING_ORDERS; i += 1) {
    const coinId = i % session.world.coins.length;
    // 지금 가격의 1%에 사는 지정가: 판 안에서 체결되지 않는다
    const price = priceAt(session, coinId, -1) * 0.01;
    const placed = applyOrder(session, start, {
      type: 'limit',
      coinId,
      side: 'buy',
      price,
      quantity: 10_000 / price,
    });
    if (!placed.result.ok) throw new Error(JSON.stringify(placed.result.reason));
    start = placed.state;
  }
  start = { ...start, clock: play(start.clock) };

  let state: GameState = start;
  await bench.compare(
    bench('틱 1개 (지정가 20건 대기)', () => {
      state = stepGame(session, state, STEP);
      if (state.clock.phase === 'ended') state = start;
    }),
    bench('한 판 6,000틱을 한 번에 (밀린 시간, D-100)', () => {
      stepGame(session, start, STEP * 6000);
    }),
  );
});
