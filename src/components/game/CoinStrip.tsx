import { useEffect, useRef } from 'react';
import {
  useCandleFlash,
  useCoinChange,
  useCoinPriceText,
  useCoins,
  useGameActions,
  useHolding,
  useSelectedCoin,
} from '@/store/gameStore';
import styles from './CoinStrip.module.css';

// S-04 코인 카드 줄 (CoinCard 10개). 카드마다 자기 값만 구독해 틱마다 줄 전체가 다시 그려지지 않는다 (D-26)
export function CoinStrip() {
  const coins = useCoins();
  return (
    <ul className={styles.strip} aria-label="코인 목록">
      {coins.map((coin) => (
        <li key={coin.id}>
          <CoinCard coinId={coin.id} ticker={coin.ticker} />
        </li>
      ))}
    </ul>
  );
}

function CoinCard({ coinId, ticker }: { coinId: number; ticker: string }) {
  const selected = useSelectedCoin() === coinId;
  const { selectCoin } = useGameActions();
  const price = useCoinPriceText(coinId);
  const change = useCoinChange(coinId);
  const held = useHolding(coinId).quantity > 0;
  const priceRef = useCandleFlashRef(coinId);

  return (
    <button
      type="button"
      className={`cs-coin ${styles.card}`}
      aria-pressed={selected}
      onClick={() => selectCoin(coinId)}
    >
      <span className="cs-coin__head">
        <span className="body-strong">{ticker}</span>
        {held && (
          <span className="cs-coin__held">
            ●<span className="cs-hidden">보유 중</span>
          </span>
        )}
      </span>
      <span ref={priceRef} className="cs-coin__price num">
        {price}
      </span>
      <span className={`cs-delta cs-delta--${change.direction} num`}>{change.text}</span>
    </button>
  );
}

/**
 * 가격 깜빡임 (PT-24): 캔들이 끝날 때 현재가 칸에만 is-flash-up/down을 한 번 붙인다.
 * React 렌더링 없이 클래스만 바꾼다. 처음 그릴 때는 깜빡이지 않는다.
 * prefers-reduced-motion이면 components.css가 애니메이션을 끈다
 */
export function useCandleFlashRef(coinId: number) {
  const key = useCandleFlash(coinId);
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(key);
  useEffect(() => {
    const el = ref.current;
    if (!el || key === last.current) return;
    last.current = key;
    const direction = key.split(':')[1];
    el.classList.remove('is-flash-up', 'is-flash-down');
    if (direction !== 'up' && direction !== 'down') return;
    void el.offsetWidth; // 같은 방향이 이어져도 애니메이션을 다시 시작한다
    el.classList.add(`is-flash-${direction}`);
  }, [key]);
  return ref;
}
