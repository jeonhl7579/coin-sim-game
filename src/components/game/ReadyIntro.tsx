import { useId } from 'react';
import { useCoins, useGameActions, useGameGuide } from '@/store/gameStore';
import styles from './ReadyIntro.module.css';

// S-04 준비 상태의 시작 안내 모달 (D-105): 이번 판 코인 10개와 진행 방법.
// [바로 시작]은 재생, [차트 먼저 보기]는 닫고 준비 상태로 남는다.
// 버튼으로만 닫는다: 덮개를 눌러도, Esc를 눌러도 닫히지 않는다. 뒤 화면은 GameScreen이 inert로 막는다.
// 문구는 [초안] (SCREENS 4장)
export function ReadyIntro({ onClose }: { onClose: () => void }) {
  const coins = useCoins();
  const guide = useGameGuide();
  const { play } = useGameActions();
  const titleId = useId();

  const start = () => {
    onClose();
    play();
  };

  return (
    <div className={`cs-scrim ${styles.scrim}`}>
      <div
        className={`cs-dialog is-entering ${styles.dialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className={`title ${styles.title}`}>
          이번 판의 코인이에요
        </h2>
        <ul className={styles.coins} aria-label="이번 판의 코인">
          {coins.map((coin) => (
            <li key={coin.id} className={styles.coin}>
              <span className="body-strong">{coin.ticker}</span>
              <span className="body">{coin.name}</span>
              <span className={`label ${styles.sub}`}>{coin.intro}</span>
            </li>
          ))}
        </ul>
        <hr className="cs-divider" />
        <ul className={`body ${styles.guide}`}>
          <li>
            한 판은 게임 안 {guide.days}일(캔들 {guide.candles}개)이에요. 1배속은 {guide.minutes[1]}
            분, 3배속은 {guide.minutes[3]}분 걸려요.
          </li>
          <li>시작 자금 {guide.startCash} 원으로 판이 끝날 때 총자산을 늘려 보세요.</li>
          <li>
            [차트 먼저 보기]를 누르면 가격이 멈춘 채로 과거 차트를 보고 첫 매수를 할 수 있어요.
          </li>
        </ul>
        <div className="cs-dialog__actions">
          <button type="button" className="cs-btn body-strong" onClick={onClose}>
            차트 먼저 보기
          </button>
          <button
            type="button"
            className="cs-btn cs-btn--primary body-strong"
            onClick={start}
            autoFocus
          >
            바로 시작
          </button>
        </div>
      </div>
    </div>
  );
}
