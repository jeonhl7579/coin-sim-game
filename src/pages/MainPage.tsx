import { Link } from 'react-router';
import styles from './MainPage.module.css';

// S-02 메인. 최근 기록 요약과 "기록이 저장되지 않아요" 안내는 기록 저장(7단계)과 함께 넣는다.
// 그 전에는 기록이 없을 때의 문구만 보여 준다. [이어 하기](2차)와 [도움말](MVP 이후)은 없다.
export function MainPage() {
  return (
    <main className={styles.screen}>
      <div className={styles.column}>
        <div className={styles.intro}>
          <h1 className={`title-lg ${styles.text}`}>COIN SIM</h1>
          <p className={`body ${styles.sub}`}>가상 코인 매매 시뮬레이터</p>
        </div>
        <div className={styles.actions}>
          <Link
            to="/play"
            className={`cs-btn cs-btn--primary cs-btn--lg cs-btn--block heading ${styles.link}`}
          >
            시작하기
          </Link>
          <Link to="/records" className={`cs-btn cs-btn--block body-strong ${styles.link}`}>
            기록 보기
          </Link>
        </div>
        <div className={styles.empty}>
          <hr className={`cs-divider ${styles.divider}`} />
          <p className={`body ${styles.sub}`}>첫 판을 시작해 보세요</p>
        </div>
        <p className={`label ${styles.notice}`}>
          이 게임은 가상 데이터로 만든 시뮬레이션이며, 투자를 권유하지 않아요.
        </p>
      </div>
    </main>
  );
}
