import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ResultGraphView } from '@/store/resultView';
import { ResultGraph } from './ResultGraph';

// 금액 라벨이 그래프 밖으로 나가지 않는지 (D-125): 끝점이 맨 아래면 위, 맨 위면 아래에 둔다

function graphOf(equity: number[]): ResultGraphView {
  return {
    equity,
    hold: null,
    total: 600,
    marks: [],
    drawdown: null,
    times: equity.map(() => ''),
    startText: '시작',
    endText: '끝',
  };
}

function sideOf(text: string): 'above' | 'below' {
  const cls = screen.getByText(text).className;
  if (/above/.test(cls)) return 'above';
  if (/below/.test(cls)) return 'below';
  throw new Error(`라벨 쪽을 모름: ${cls}`);
}

describe('ResultGraph 금액 라벨', () => {
  it('끝점이 그래프 맨 아래이면 앞 구간이 위에 있어도 라벨을 위에 둔다', () => {
    // 앞 구간에서 선이 끝점보다 위로 지나가 예전 규칙이면 아래(그래프 밖)로 갔다
    const equity = [10_000_000, 9_800_000, 9_600_000, 9_000_000];
    render(
      <ResultGraph
        graph={graphOf(equity)}
        drawn={3}
        showDrawdown={false}
        showHold={false}
        showAmounts
      />,
    );
    expect(sideOf('끝')).toBe('above');
  });

  it('끝점이 그래프 맨 위이면 라벨을 아래에 둔다', () => {
    const equity = [9_000_000, 9_200_000, 9_400_000, 10_000_000];
    render(
      <ResultGraph
        graph={graphOf(equity)}
        drawn={3}
        showDrawdown={false}
        showHold={false}
        showAmounts
      />,
    );
    expect(sideOf('끝')).toBe('below');
  });

  it('위아래 띠 밖에서는 옆 구간의 선을 피한다 (선이 위로 지나가면 아래)', () => {
    const equity = [9_000_000, 10_000_000, 9_400_000];
    render(
      <ResultGraph
        graph={graphOf(equity)}
        drawn={2}
        showDrawdown={false}
        showHold={false}
        showAmounts
      />,
    );
    expect(sideOf('끝')).toBe('below');
  });
});
