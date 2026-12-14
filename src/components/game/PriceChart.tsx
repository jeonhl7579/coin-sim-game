import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  LineStyle,
  TickMarkType,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { readToken } from '@/components/common/tokens';
import {
  chartFormat,
  chartStartTime,
  getChartCandles,
  subscribeCandles,
  useAveragePrice,
  useClockPhase,
  useOrders,
  type ChartCandle,
} from '@/store/gameStore';
import styles from './PriceChart.module.css';

// S-04 캔들 차트 (F-27, F-28). 선택한 코인 하나만 그린다 (NFR-05).
// 처음 그릴 때와 코인을 바꿀 때만 setData, 그 뒤로는 store 구독으로 바뀐 캔들만 update한다. React 렌더링 없음 (D-28).
// 색은 토큰 CSS 변수를 읽어 넘긴다 (D-94). 지정가 선(점선)과 평균 매수가 선(파선), 준비 상태의 "재생 시작 지점"

interface Chart {
  chart: IChartApi;
  candles: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'>;
}

const asTime = (time: number) => time as UTCTimestamp;

function candleData(c: ChartCandle) {
  return { time: asTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
}

function volumeData(c: ChartCandle) {
  return { time: asTime(c.time), value: c.volume };
}

export function PriceChart({ coinId }: { coinId: number }) {
  const container = useRef<HTMLDivElement>(null);
  const startLine = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const ready = useClockPhase() === 'ready';
  const orders = useOrders();
  const average = useAveragePrice(coinId);

  // 차트 만들기 (한 번)
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const up = readToken('--up');
    const down = readToken('--down');
    const line = readToken('--line');
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: readToken('--surface') },
        textColor: readToken('--ink-sub'),
        fontFamily: readToken('--font-sans'),
        attributionLogo: true,
      },
      grid: { vertLines: { color: line }, horzLines: { color: line } },
      rightPriceScale: { borderColor: line },
      timeScale: {
        borderColor: line,
        timeVisible: true,
        rightOffset: 2,
        tickMarkFormatter: (time: Time, type: TickMarkType) =>
          type === TickMarkType.Time || type === TickMarkType.TimeWithSeconds
            ? chartFormat.timeOfDay(time as number)
            : chartFormat.day(time as number),
      },
      localization: {
        locale: 'ko-KR',
        priceFormatter: chartFormat.price,
        timeFormatter: (time: Time) => chartFormat.time(time as number),
      },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: down,
      wickUpColor: up,
      wickDownColor: down,
      borderVisible: false,
      priceFormat: { type: 'custom', formatter: chartFormat.price, minMove: 1e-8 },
    });
    candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.25 } });
    const volume = chart.addSeries(HistogramSeries, {
      color: readToken('--line-strong'),
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    chartRef.current = { chart, candles, volume };
    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, []);

  // 코인이 바뀌면 다시 그리고, 틱마다 바뀐 캔들만 update
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    const data = getChartCandles(coinId);
    c.candles.setData(data.map(candleData));
    c.volume.setData(data.map(volumeData));
    c.chart.timeScale().fitContent();
    return subscribeCandles(coinId, (updates) => {
      for (const u of updates) {
        c.candles.update(candleData(u));
        c.volume.update(volumeData(u));
      }
    });
  }, [coinId]);

  // 지정가 선과 평균 매수가 선
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    const lines: IPriceLine[] = [];
    const ink = readToken('--ink');
    for (const order of orders) {
      if (order.coinId !== coinId) continue;
      lines.push(
        c.candles.createPriceLine({
          price: order.price,
          color: ink,
          lineStyle: LineStyle.Dotted,
          lineWidth: 1,
          title: '지정가',
        }),
      );
    }
    if (average !== null) {
      lines.push(
        c.candles.createPriceLine({
          price: average,
          color: readToken('--ink-sub'),
          lineStyle: LineStyle.Dashed,
          lineWidth: 1,
          title: '평균 매수가',
        }),
      );
    }
    return () => lines.forEach((l) => c.candles.removePriceLine(l));
  }, [orders, average, coinId]);

  // 준비 상태: 과거 구간이 끝나는 곳에 "재생 시작 지점". 차트를 움직이면 따라간다
  useEffect(() => {
    const c = chartRef.current;
    const el = startLine.current;
    if (!c || !el || !ready) return;
    const timeScale = c.chart.timeScale();
    const place = () => {
      const x = timeScale.timeToCoordinate(asTime(chartStartTime() - 60 * 60));
      if (x === null) {
        el.hidden = true;
        return;
      }
      el.hidden = false;
      el.style.left = `${x + timeScale.options().barSpacing / 2}px`;
    };
    place();
    timeScale.subscribeVisibleLogicalRangeChange(place);
    timeScale.subscribeSizeChange(place);
    return () => {
      timeScale.unsubscribeVisibleLogicalRangeChange(place);
      timeScale.unsubscribeSizeChange(place);
    };
  }, [ready, coinId]);

  return (
    <div className={styles.wrap}>
      <div ref={container} className={styles.chart} />
      {ready && (
        <div ref={startLine} className={styles.start} hidden>
          <span className={`label ${styles.startLabel}`}>재생 시작 지점</span>
        </div>
      )}
    </div>
  );
}
