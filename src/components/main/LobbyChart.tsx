import { useEffect, useRef } from 'react';
import type { LobbyFrame } from '@/game/lobbyChart';
import { LOBBY_CHART_STYLE, lobbyChartFrame } from '@/store/lobbyChart';
import styles from './LobbyChart.module.css';

// S-02 배경 캔들 (D-134): 강조색 캔들이 오른쪽에서 왼쪽으로 흐른다. 속이 빈 캔들은 상승, 채운 캔들은 하락이고
// 상승·하락색은 쓰지 않는다. 차트 라이브러리 없이 캔버스로 그린다(라이브러리는 게임 화면 청크에만, D-127).
// 색은 CSS 토큰(--accent)에서 읽는다. 움직임 줄이기 설정이면 멈춘 장면 하나만 그린다. 꾸밈이라 화면 읽기에서 뺀다

/** 프레임 사이가 이보다 길면(다른 탭에서 돌아온 직후 등) 이만큼만 흐른 것으로 본다 (ms) */
const MAX_FRAME_MS = 100;
/** 선 굵기 = 화면 너비 ÷ 이 값, 최소 1 (캔버스 단위) */
const LINE_DIVISOR = 640;

export function LobbyChart() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const color = getComputedStyle(canvas).getPropertyValue('--accent').trim();
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let elapsed = 0;
    let last: number | null = null;
    let frame = 0;

    const draw = () => drawCandles(ctx, width, height, color, lobbyChartFrame(elapsed));
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };
    const tick = (now: number) => {
      if (last !== null) elapsed += Math.min(now - last, MAX_FRAME_MS);
      last = now;
      draw();
      frame = requestAnimationFrame(tick);
    };

    resize();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    if (!reduced) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  return <canvas ref={ref} className={styles.canvas} aria-hidden="true" />;
}

function drawCandles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  color: string,
  frame: LobbyFrame,
) {
  const { visible, opacity, band, bodyRatio, edgeFade } = LOBBY_CHART_STYLE;
  ctx.clearRect(0, 0, width, height);
  const step = width / visible;
  const top = height * band.top;
  const bottom = height * band.bottom;
  const y = (v: number) => bottom - v * (bottom - top);
  const body = step * bodyRatio;
  const line = Math.max(1, width / LINE_DIVISOR);
  const fade = width * edgeFade;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = line;
  frame.candles.forEach((c, i) => {
    const x = (i - frame.shift + 0.5) * step;
    const edge = Math.min(x, width - x) / fade;
    if (edge <= 0) return;
    const t = Math.min(1, edge);
    ctx.globalAlpha = opacity * t * t * (3 - 2 * t);
    const bodyTop = y(Math.max(c.open, c.close));
    const bodyHeight = Math.max(line * 2, y(Math.min(c.open, c.close)) - bodyTop);
    // 꼬리는 몸통 위아래만 그어 속이 빈 몸통 안에 선이 지나가지 않게 한다
    ctx.beginPath();
    ctx.moveTo(x, y(c.high));
    ctx.lineTo(x, bodyTop);
    ctx.moveTo(x, bodyTop + bodyHeight);
    ctx.lineTo(x, y(c.low));
    ctx.stroke();
    if (c.close >= c.open) {
      ctx.strokeRect(x - body / 2 + line / 2, bodyTop + line / 2, body - line, bodyHeight - line);
    } else {
      ctx.fillRect(x - body / 2, bodyTop, body, bodyHeight);
    }
  });
  ctx.globalAlpha = 1;
}
