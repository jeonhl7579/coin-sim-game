import { useEffect, useId } from 'react';
import {
  useClockPhase,
  useEventFillCount,
  useGameActions,
  useTotalReturn,
} from '@/store/gameStore';
import styles from './QuitDialog.module.css';

// S-04b 그만두기 확인 창 (ConfirmDialog): 화면 전체를 덮고(이벤트 시트 포함) 가운데에 작은 창.
// [계속하기]가 주 동작이다(게임을 잃지 않는 쪽). Esc도 [계속하기]와 같고, 덮개를 눌러도 닫히지 않는다.
// 이벤트 모달 중이면 "이벤트 선택지는 적용되지 않아요."를 붙이고 [계속하기 (이벤트로)], 직접 주문 체결이 있으면 그 건수 (D-108)
export function QuitDialog() {
  const event = useClockPhase() === 'event';
  const fills = useEventFillCount();
  const change = useTotalReturn();
  const { cancelQuit, quitGame } = useGameActions();
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelQuit();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [cancelQuit]);

  return (
    <div className={`cs-scrim ${styles.scrim}`}>
      <div
        className="cs-dialog is-entering"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <h2 id={titleId} className={`title ${styles.flat}`}>
          게임을 그만둘까요?
        </h2>
        <div id={descId} className={styles.desc}>
          <p className={`body cs-sub ${styles.flat}`}>
            지금 그만두면 현재 가격으로 결과가 확정돼요. 기록에는 중도 종료로 남아요.
            {event && ' 이벤트 선택지는 적용되지 않아요.'}
          </p>
          {event && fills > 0 && (
            <p className={`body cs-sub ${styles.flat}`}>
              이번 이벤트에서 넣은 주문 {fills}건은 이미 체결됐어요.
            </p>
          )}
        </div>
        <div className={styles.line}>
          <span className="label cs-sub">현재 수익률</span>
          <span className={`cs-delta cs-delta--${change.direction} num-lg`}>{change.text}</span>
        </div>
        <div className="cs-dialog__actions">
          <button type="button" className="cs-btn body-strong" onClick={quitGame}>
            그만두기
          </button>
          <button
            type="button"
            className="cs-btn cs-btn--primary body-strong"
            onClick={cancelQuit}
            autoFocus
          >
            {event ? '계속하기 (이벤트로)' : '계속하기'}
          </button>
        </div>
      </div>
    </div>
  );
}
