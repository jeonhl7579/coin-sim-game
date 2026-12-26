// ui 프로젝트(jsdom) 공용 설정
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import type { StatsFile } from '@/engine/statsSchema';
import type * as Session from '@/game/session';
import { resetGameStore } from '@/store/gameStore';

// 테스트는 실제 통계가 아니라 고정 통계를 쓴다 (CLAUDE.md "테스트").
// store를 위에서 먼저 불러오므로 테스트 파일이 아니라 여기서 mock해야 store에 적용된다.
// 실패를 시험하려면 테스트에서 tests/statsMock.ts의 loadGameStatsMock.mockRejectedValueOnce(…)
vi.mock('@/game/session', async (importOriginal) => ({
  ...(await importOriginal<typeof Session>()),
  loadGameStats: vi.fn(() => Promise.resolve(fixture as StatsFile)),
}));

// jsdom에는 canvas가 없어 차트 라이브러리를 가짜로 바꾼다. 테스트는 vi.mocked(createChart)로 호출을 본다
vi.mock('lightweight-charts', () => {
  const series = () => ({
    setData: vi.fn(),
    update: vi.fn(),
    createPriceLine: vi.fn((options: unknown) => ({ options, applyOptions: vi.fn() })),
    removePriceLine: vi.fn(),
    priceScale: () => ({ applyOptions: vi.fn() }),
  });
  const timeScale = {
    fitContent: vi.fn(),
    timeToCoordinate: vi.fn(() => 100),
    options: () => ({ barSpacing: 6 }),
    subscribeVisibleLogicalRangeChange: vi.fn(),
    unsubscribeVisibleLogicalRangeChange: vi.fn(),
    subscribeSizeChange: vi.fn(),
    unsubscribeSizeChange: vi.fn(),
  };
  return {
    createChart: vi.fn(() => ({
      addSeries: vi.fn(series),
      timeScale: () => timeScale,
      remove: vi.fn(),
    })),
    CandlestickSeries: 'Candlestick',
    HistogramSeries: 'Histogram',
    ColorType: { Solid: 'solid' },
    LineStyle: { Dotted: 1, Dashed: 2 },
    TickMarkType: { Year: 0, Month: 1, DayOfMonth: 2, Time: 3, TimeWithSeconds: 4 },
  };
});

// jsdom에는 canvas 그리기가 없고 getContext를 부르면 "Not implemented" 오류를 찍는다.
// 그리기가 없는 것으로 두고(null), 그리기를 시험하는 테스트(LobbyChart)는 가짜 컨텍스트로 바꾼다
HTMLCanvasElement.prototype.getContext = (() =>
  null) as typeof HTMLCanvasElement.prototype.getContext;

afterEach(() => {
  cleanup();
  resetGameStore(); // D-29
  // 판이 끝나면 store가 기록을 저장한다 (recordsStorage). 테스트끼리 기록이 섞이지 않게 지운다
  localStorage.clear();
  vi.clearAllMocks();
});
