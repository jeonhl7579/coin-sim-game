import { CoinHeader } from './CoinHeader';
import { CoinStrip } from './CoinStrip';
import { TopBar } from './TopBar';
import styles from './GameScreen.module.css';

// S-04 게임 (가로 티커형, 섞인 화면). 차트·주문 패널은 5.5b, 아래 줄은 5.5c에서 채운다
export function GameScreen() {
  return (
    <div className={styles.screen}>
      <TopBar />
      <div className={styles.body}>
        <CoinStrip />
        <div className={styles.middle}>
          <section className={styles.panel} aria-label="차트">
            <CoinHeader />
          </section>
          <section className={styles.panel} aria-label="주문" />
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
