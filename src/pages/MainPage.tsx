import { useMemo } from 'react';
import { Link, useLoaderData } from 'react-router';
import { Logo } from '@/components/common/Logo';
import { LobbyChart } from '@/components/main/LobbyChart';
import type { ParsedRecords } from '@/game/records';
import { useGameGuide } from '@/store/gameStore';
import { isStorageAvailable, readRecords } from '@/store/recordsStorage';
import { toMainSummary } from '@/store/recordsView';
import styles from './MainPage.module.css';

// S-02 메인 (SCREENS S-02, D-134): 왼쪽에 로고·제목·소개·[시작하기]·[기록 보기], 오른쪽 카드에 한 판 규칙.
// 기록이 있으면 카드 위쪽에 최근 기록 요약(판 수, 최고 등급, 최근 수익률)을 두고 규칙에서 플레이 시간 줄을 뺀다.
// 아래 푸터는 왼쪽에 투자 권유 아님 고지, 오른쪽에 데이터·차트 출처. localStorage를 쓸 수 없으면 버튼 위에 안내.
// 배경은 흐르는 캔들(LobbyChart, 띠는 푸터 위에서 끝남).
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
  const guide = useGameGuide();
  return (
    <main className={styles.screen}>
      <LobbyChart />
      <div className={styles.content}>
        <div className={styles.brand}>
          <div className={styles.lockup}>
            <Logo className={styles.logo} />
            <h1 className={`display ${styles.text}`}>COIN SIM</h1>
          </div>
          <p className={`body ${styles.sub}`}>가상 코인 매매 시뮬레이터</p>
          <div className={styles.actions}>
            {!data.storage && (
              <p className={`cs-reason label ${styles.reason}`}>
                이 브라우저에서는 기록이 저장되지 않아요. 게임은 그대로 할 수 있어요.
              </p>
            )}
            <div className={styles.buttons}>
              <Link
                to="/play"
                className={`cs-btn cs-btn--primary cs-btn--lg heading ${styles.link} ${styles.start}`}
              >
                시작하기
              </Link>
              <Link
                to="/records"
                className={`cs-btn cs-btn--lg body-strong ${styles.link} ${styles.records}`}
              >
                기록 보기
              </Link>
            </div>
          </div>
        </div>
        <section className={styles.card} aria-label="한 판 안내">
          {summary && (
            <div className={styles.block}>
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
          )}
          <div className={styles.block}>
            <span className={`label ${styles.sub}`}>한 판은 이렇게</span>
            <hr className="cs-divider" />
            <dl className={styles.rules}>
              <div className={styles.line}>
                <dt className={`body ${styles.sub}`}>기간</dt>
                <dd className={`body-strong ${styles.value}`}>
                  게임 안 {guide.days}일 · 캔들 {guide.candles}개
                </dd>
              </div>
              <div className={styles.line}>
                <dt className={`body ${styles.sub}`}>시작 자금</dt>
                <dd className={`body-strong ${styles.value}`}>{guide.startCash} 원</dd>
              </div>
              <div className={styles.line}>
                <dt className={`body ${styles.sub}`}>코인</dt>
                <dd className={`body-strong ${styles.value}`}>{guide.coins}개</dd>
              </div>
              {!summary && (
                <div className={styles.line}>
                  <dt className={`body ${styles.sub}`}>플레이 시간</dt>
                  <dd className={`body-strong ${styles.value}`}>
                    1배속 {guide.minutes[1]}분 · 3배속 {guide.minutes[3]}분
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </section>
      </div>
      <footer className={styles.footer}>
        <p className={`label ${styles.notice}`}>
          이 게임은 가상 데이터로 만든 시뮬레이션이며, 투자를 권유하지 않아요.
        </p>
        <div className={styles.credits}>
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
      </footer>
    </main>
  );
}
