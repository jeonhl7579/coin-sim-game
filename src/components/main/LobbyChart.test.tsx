import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LobbyChart } from './LobbyChart';

// jsdom에는 canvas 그리기가 없어 2D 컨텍스트를 가짜로 바꾼다
function fakeContext() {
  return {
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
  };
}

function setup({ reduced }: { reduced: boolean }) {
  const ctx = fakeContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: reduced && query.includes('reduce') })),
  );
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  return { ctx, raf, cancel };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('S-02 배경 캔들 (D-134)', () => {
  it('꾸밈이라 화면 읽기에서 빠지고, 처음 장면을 바로 그린다', () => {
    const { ctx } = setup({ reduced: false });
    const { container } = render(<LobbyChart />);
    expect(container.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true');
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.strokeRect.mock.calls.length + ctx.fillRect.mock.calls.length).toBeGreaterThan(0);
  });

  it('움직이면 프레임을 이어 그리고, 화면을 떠나면 멈춘다', () => {
    const { raf, cancel } = setup({ reduced: false });
    const { unmount } = render(<LobbyChart />);
    expect(raf).toHaveBeenCalled();
    unmount();
    expect(cancel).toHaveBeenCalledWith(1);
  });

  it('움직임 줄이기 설정이면 멈춘 장면 하나만 그린다', () => {
    const { ctx, raf } = setup({ reduced: true });
    render(<LobbyChart />);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(raf).not.toHaveBeenCalled();
  });

  it('캔버스를 쓸 수 없는 환경에서도 오류 없이 넘어간다', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(() => render(<LobbyChart />)).not.toThrow();
  });
});
