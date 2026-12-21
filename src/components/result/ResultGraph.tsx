import type { ResultGraphView } from '@/store/resultView';
import styles from './ResultGraph.module.css';

// S-05 매매 그래프 (디자인 시스템 ResultGraph): 내 총자산 선, 매수 ▲·매도 ▽, 최대 낙폭 구간과 칩, 끝까지 보유 점선.
// viewBox 0 0 1000 300을 늘려 그리고(preserveAspectRatio none), 글리프·칩·구간은 % 위치로 겹친다.
// x는 판 전체(600캔들) 기준이라 중도 종료면 오른쪽이 빈다. 그라데이션 면과 굵기 강조는 쓰지 않는다.

const WIDTH = 1000;
const HEIGHT = 300;
/** 위아래 여백 (viewBox 단위). 선이 테두리에 붙지 않게 */
const PAD = 24;
/** 글리프를 선에서 띄우는 거리 (viewBox 단위): 매수는 아래, 매도는 위 */
const MARK_GAP = 16;

interface Props {
  graph: ResultGraphView;
  /** 그려진 점 번호 (실수, 재생 중 0 → 마지막 점). 재생이 끝나면 마지막 점 번호 */
  drawn: number;
  showDrawdown: boolean;
  showHold: boolean;
  /** 시작·끝 금액 라벨 (재생 중에는 금액을 숨긴다) */
  showAmounts: boolean;
}

function scaleOf(graph: ResultGraphView) {
  const values = [...graph.equity, ...(graph.hold ?? [])];
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min;
  return {
    x: (point: number) => (point / graph.total) * WIDTH,
    y: (value: number) =>
      span > 0 ? PAD + ((max - value) / span) * (HEIGHT - 2 * PAD) : HEIGHT / 2,
  };
}

/** 점 0 ~ upTo(실수)까지의 경로. 마지막은 두 점 사이를 이어 그린다 */
function pathOf(
  points: readonly number[],
  upTo: number,
  scale: ReturnType<typeof scaleOf>,
): string {
  const parts: string[] = [];
  let k = 0;
  for (; k < points.length && k <= upTo; k += 1) {
    parts.push(`${k === 0 ? 'M' : 'L'}${scale.x(k).toFixed(1)},${scale.y(points[k]!).toFixed(1)}`);
  }
  const last = k - 1;
  if (k < points.length && upTo > last) {
    const t = upTo - last;
    const value = points[last]! + (points[k]! - points[last]!) * t;
    parts.push(`L${scale.x(last + t).toFixed(1)},${scale.y(value).toFixed(1)}`);
  }
  return parts.join('');
}

/** 금액 라벨이 선과 겹치지 않는지 보는 구간 (점 수, 판 전체 600캔들의 약 8%) */
const LABEL_SPAN = 48;

/** 금액 라벨이 들어갈 자리가 없는 위·아래 띠 (그래프 높이 비율). 낮은 창에서 그래프가 약 250px이면 37px쯤 */
const LABEL_EDGE = 0.15;

/**
 * 금액 라벨을 둘 쪽: 점이 그래프 아래 띠에 있으면 위, 위 띠에 있으면 아래(그래프 밖으로 나가지 않게, D-125).
 * 그 밖에는 라벨 옆 구간에서 선이 위로 올라가면 아래, 아니면 위 (시안은 위). 양쪽 다 지나가면 덜 지나가는 쪽
 */
function labelSide(
  points: readonly number[],
  at: number,
  toward: 1 | -1,
  y: number,
): 'above' | 'below' {
  if (y > HEIGHT * (1 - LABEL_EDGE)) return 'above';
  if (y < HEIGHT * LABEL_EDGE) return 'below';
  const value = points[at]!;
  let up = 0;
  let down = 0;
  for (let i = 1; i <= LABEL_SPAN; i += 1) {
    const v = points[at + i * toward];
    if (v === undefined) break;
    up = Math.max(up, v - value);
    down = Math.max(down, value - v);
  }
  return up > down ? 'below' : 'above';
}

function percent(value: number, of: number): string {
  return `${((value / of) * 100).toFixed(3)}%`;
}

export function ResultGraph({ graph, drawn, showDrawdown, showHold, showAmounts }: Props) {
  const scale = scaleOf(graph);
  const lastPoint = graph.equity.length - 1;
  const { drawdown } = graph;
  return (
    <div className={`cs-graph ${styles.graph}`} aria-hidden="true">
      {drawdown && (
        <div
          className="cs-graph__dd"
          style={{
            left: percent(scale.x(drawdown.peak), WIDTH),
            width: percent(scale.x(drawdown.trough) - scale.x(drawdown.peak), WIDTH),
            opacity: showDrawdown ? 1 : 0,
          }}
        >
          <span className={`cs-graph__dd-label cs-chip label ${styles.ddLabel}`}>
            최대 낙폭 <span className="cs-delta cs-delta--down">{drawdown.text}</span>
          </span>
        </div>
      )}
      <svg
        className="cs-graph__svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {graph.hold && (
          <path
            className="cs-graph__hold"
            d={pathOf(graph.hold, lastPoint, scale)}
            style={{ opacity: showHold ? 1 : 0 }}
          />
        )}
        <path className="cs-graph__line" d={pathOf(graph.equity, drawn, scale)} />
      </svg>
      {graph.marks
        .filter((m) => m.point <= drawn)
        .map((m, i) => (
          <span
            key={i}
            className={`cs-graph__mark cs-graph__mark--${m.side} label`}
            style={{
              left: percent(m.x * WIDTH, WIDTH),
              top: percent(
                scale.y(graph.equity[m.point]!) + (m.side === 'buy' ? MARK_GAP : -MARK_GAP),
                HEIGHT,
              ),
            }}
          >
            {m.side === 'buy' ? '▲' : '▽'}
          </span>
        ))}
      {showAmounts && (
        <>
          <span
            className={`label num ${styles.amount} ${styles.start} ${styles[labelSide(graph.equity, 0, 1, scale.y(graph.equity[0]!))]}`}
            style={{ top: percent(scale.y(graph.equity[0]!), HEIGHT) }}
          >
            {graph.startText}
          </span>
          <span
            className={`label num ${styles.amount} ${styles.end} ${styles[labelSide(graph.equity, lastPoint, -1, scale.y(graph.equity[lastPoint]!))]}`}
            style={{
              left: percent(scale.x(lastPoint), WIDTH),
              top: percent(scale.y(graph.equity[lastPoint]!), HEIGHT),
            }}
          >
            {graph.endText}
          </span>
        </>
      )}
    </div>
  );
}
