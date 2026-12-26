import { useMemo } from 'react';
import { Link, useLoaderData } from 'react-router';
import { Logo } from '@/components/common/Logo';
import type { ParsedRecords } from '@/game/records';
import { isStorageAvailable, readRecords } from '@/store/recordsStorage';
import { toMainSummary } from '@/store/recordsView';
import styles from './MainPage.module.css';

// S-02 메인: 로고와 한 줄 소개 / [시작하기] / [기록 보기] / 최근 기록 요약(최고 등급, 최근 수익률) / 투자 권유 아님 고지 / 차트 출처.
// 기록이 없으면 "첫 판을 시작해 보세요", localStorage를 쓸 수 없으면 버튼 위에 안내 (SCREENS S-02, 시안 Main).
// [이어 하기](2차)와 [도움말](MVP 이후)은 없다

interface MainData {
  parsed: ParsedRecords;
  storage: boolean;
}

/** 기록 요약과 저장 가능 여부를 읽는다 (conventions 3장: 기록은 loader가 recordsStorage로) */
export function mainLoader(): MainData {
  return { parsed: readRecords(), storage: isStorageAvailable() };
}

const NONE: MainData = { parsed: { records: [], broken: 0 }, storage: true };

export function MainPage() {
  const data = useLoaderData<MainData | undefined>() ?? NONE;
  const summary = useMemo(() => toMainSummary(data.parsed), [data.parsed]);
  return (
    <main className={styles.screen}>
      <div className={styles.column}>
        <div className={styles.intro}>
          <Logo className={styles.logo} />
          <h1 className={`title-lg ${styles.text}`}>COIN SIM</h1>
          <p className={`body ${styles.sub}`}>가상 코인 매매 시뮬레이터</p>
        </div>
        <div className={styles.actions}>
          {!data.storage && (
            <p className={`cs-reason label ${styles.reason}`}>
              이 브라우저에서는 기록이 저장되지 않아요. 게임은 그대로 할 수 있어요.
            </p>
          )}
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
        {summary ? (
          <div className={styles.summary}>
            <span className={`label ${styles.sub}`}>{summary.title}</span>
            <hr className="cs-divider" />
            <div className={styles.line}>
              <span className={`body ${styles.sub}`}>최고 등급</span>
              <span className="num-lg">{summary.bestGrade}</span>
            </div>
            <hr className="cs-divider" />
            <div className={styles.line}>
              <span className={`body ${styles.sub}`}>최근 수익률</span>
              <span className={`cs-delta cs-delta--${summary.latest.direction} num-lg`}>
                {summary.latest.text}
              </span>
            </div>
          </div>
        ) : (
          <div className={styles.empty}>
            <hr className={`cs-divider ${styles.divider}`} />
            <p className={`body ${styles.sub}`}>첫 판을 시작해 보세요</p>
          </div>
        )}
        <p className={`label ${styles.notice}`}>
          이 게임은 가상 데이터로 만든 시뮬레이션이며, 투자를 권유하지 않아요.
        </p>
        {/* 시세 통계의 출처와 라이선스 표시 (CC BY-NC-SA 4.0, D-128 ③) */}
        <p className={`label ${styles.notice}`}>
          시세 통계:{' '}
          <a
            href="https://data.binance.vision/"
            target="_blank"
            rel="noreferrer"
            className={styles.credit}
          >
            Binance Vision
          </a>{' '}
          과거 데이터를 가공 ·{' '}
          <a
            href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ko"
            target="_blank"
            rel="noreferrer"
            className={`${styles.credit} ${styles.nowrap}`}
          >
            CC BY-NC-SA 4.0
          </a>
        </p>
        {/* 차트 라이브러리(Apache-2.0)의 NOTICE 출처 표시와 제작사 링크 (D-122 ⑤, D-127) */}
        <p className={`label ${styles.notice}`}>
          차트:{' '}
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
            className={styles.credit}
          >
            TradingView
          </a>{' '}
          Lightweight Charts™ ·{' '}
          <span className={styles.nowrap}>Copyright (c) 2025 TradingView, Inc.</span>
        </p>
      </div>
    </main>
  );
}
