import { Link, useParams } from 'react-router';
import {
  useClockPhase,
  useEndReason,
  useProgress,
  useTotalAssetText,
  useTotalReturn,
} from '@/store/gameStore';
import styles from './ResultPage.module.css';

// /result/:recordId. 5단계는 방금 끝난 판의 임시 결과(/result/latest: 총자산·수익률)만 보여 준다 (D-98 ⑤).
// 결과 화면 S-05(그래프, 등급, 끝까지 보유와 비교)와 지난 기록은 7단계에서 이 자리에 만든다. 문구는 임시 (D-104)
// 도중에 그만둔 판은 칩 "중도 종료 · 212/600 캔들"을 보인다 (S-04b, SCREENS 4장 S-05 칩)
export function ResultPage() {
  const { recordId } = useParams();
  const ended = useClockPhase() === 'ended';
  const total = useTotalAssetText();
  const change = useTotalReturn();
  const hasResult = recordId === 'latest' && ended;
  const quit = useEndReason() === 'quit';
  const progress = useProgress();

  return (
    <main className={styles.screen}>
      <div className={styles.column}>
        <h1 className={`title-lg ${styles.title}`}>
          {hasResult ? '판이 끝났어요' : '보여 줄 결과가 없어요'}
        </h1>
        {hasResult && quit && (
          <span className={`cs-chip label ${styles.chip}`}>
            중도 종료 · {progress.current}/{progress.total} 캔들
          </span>
        )}
        {hasResult && (
          <div className={styles.lines}>
            <hr className="cs-divider" />
            <div className={styles.line}>
              <span className={`body ${styles.sub}`}>최종 총자산</span>
              <span className="num-lg">{total}</span>
            </div>
            <hr className="cs-divider" />
            <div className={styles.line}>
              <span className={`body ${styles.sub}`}>수익률</span>
              <span className={`cs-delta cs-delta--${change.direction} num-lg`}>{change.text}</span>
            </div>
          </div>
        )}
        <div className={styles.actions}>
          {hasResult && (
            <Link
              to="/play"
              className={`cs-btn cs-btn--primary cs-btn--lg cs-btn--block heading ${styles.link}`}
            >
              다시 하기
            </Link>
          )}
          <Link
            to="/"
            className={`cs-btn cs-btn--block body-strong ${hasResult ? '' : 'cs-btn--primary'} ${styles.link}`}
          >
            메인
          </Link>
        </div>
      </div>
    </main>
  );
}
