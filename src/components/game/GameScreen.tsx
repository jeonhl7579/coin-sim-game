import { useSelectedCoin } from '@/store/gameStore';
import { CoinHeader } from './CoinHeader';
import { CoinStrip } from './CoinStrip';
import { OrderPanel } from './OrderPanel';
import { PriceChart } from './PriceChart';
import { TopBar } from './TopBar';
import styles from './GameScreen.module.css';

// S-04 게임 (가로 티커형, 섞인 화면). 아래 줄은 5.5c에서 채운다
export function GameScreen() {
  const coinId = useSelectedCoin();
  return (
    <div className={styles.screen}>
      <TopBar />
      <div className={styles.body}>
        <CoinStrip />
        <div className={styles.middle}>
          <section className={styles.panel} aria-label="차트">
            <CoinHeader />
            <PriceChart coinId={coinId} />
          </section>
          {/* 코인을 바꾸면 입력을 비우도록 새로 만든다 */}
          <OrderPanel key={coinId} coinId={coinId} />
        </div>
        <div className={styles.bottom}>
          <section className={styles.panel} aria-label="보유 현황" />
          <section className={styles.panel} aria-label="대기 중인 지정가" />
          <section className={styles.panel} aria-label="뉴스" />
        </div>
      </div>
    </div>
  );
}
