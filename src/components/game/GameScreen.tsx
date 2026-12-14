import { useState } from 'react';
import { useClockPhase, useSelectedCoin } from '@/store/gameStore';
import { HoldingsPanel, NewsPanel, PendingOrdersPanel } from './BottomRow';
import { CoinHeader } from './CoinHeader';
import { CoinStrip } from './CoinStrip';
import { FillToasts } from './FillToasts';
import { OrderPanel } from './OrderPanel';
import { PriceChart } from './PriceChart';
import { ReadyIntro } from './ReadyIntro';
import { TopBar } from './TopBar';
import styles from './GameScreen.module.css';

// S-04 게임 (가로 티커형, 섞인 화면).
// 시장에 들어오면 준비 상태에서 시작 안내 모달을 띄우고, 떠 있는 동안 뒤 화면을 inert로 막는다 (D-105)
export function GameScreen() {
  const coinId = useSelectedCoin();
  const ready = useClockPhase() === 'ready';
  const [introOpen, setIntroOpen] = useState(true);
  const intro = introOpen && ready;
  return (
    <>
      <div className={styles.screen} inert={intro}>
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
            <HoldingsPanel />
            <PendingOrdersPanel />
            <NewsPanel />
          </div>
        </div>
        <FillToasts />
      </div>
      {intro && <ReadyIntro onClose={() => setIntroOpen(false)} />}
    </>
  );
}
