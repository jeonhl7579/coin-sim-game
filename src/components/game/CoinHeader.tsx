import { useCoinChange, useCoinPriceText, useCoins, useSelectedCoin } from '@/store/gameStore';
import styles from './CoinHeader.module.css';

// S-04 코인 헤더: 이름 · 티커 · 현재가 · 등락률 · 성격 한 줄(코인 소개, 사실 정보 없음 D-86)
export function CoinHeader() {
  const coinId = useSelectedCoin();
  const coin = useCoins()[coinId];
  const price = useCoinPriceText(coinId);
  const change = useCoinChange(coinId);
  if (!coin) return null;
  return (
    <div className={styles.header}>
      <div className={styles.line}>
        <h2 className={`title ${styles.name}`}>{coin.name}</h2>
        <span className={`label ${styles.sub}`}>{coin.ticker}</span>
        <span className={`num-xl ${styles.price}`}>{price}</span>
        <span className={`cs-delta cs-delta--${change.direction} num-lg`}>{change.text}</span>
      </div>
      <p className={`label ${styles.sub}`}>{coin.intro}</p>
    </div>
  );
}
