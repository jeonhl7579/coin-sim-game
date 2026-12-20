import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { readDurationMs } from '@/components/common/tokens';
import type { ResultView } from '@/store/resultView';
import { GradePanel } from './GradePanel';
import { ResultCards } from './ResultCards';
import { ResultGraph } from './ResultGraph';
import styles from './ResultScreen.module.css';

// S-05 결과 (SCREENS S-05, 디자인 시스템 ResultGraph·ResultCard·GradeStamp, 시안 S05Result).
// 연출: ① 매매 그래프 재생(금액 숨김, 게임 시각만) → ② 최대 낙폭 카드·구간 → ③ 끝까지 보유 카드·점선 → ④ 매매 카드
// → ⑤ 수익률이 0%부터 올라간 뒤 도장·최종 자산, 버튼이 켜짐. 시간은 토큰(--duration-result-*), 화면 어디든 누르면 ⑤로.
// 지난 기록·매매 없음·움직임 줄이기 설정은 연출 없이 ⑤ 상태. 준비 상태에서 그만둔 판은 ①을 건너뛴다

/** ⑤ (모두 보임) */
const FINAL = 5;

interface Props {
  view: ResultView;
  /** 방금 끝난 판 / 지난 기록 */
  mode: 'new' | 'past';
  /** 기록 저장 성공 여부 (방금 끝난 판). 실패면 연출이 끝난 뒤 안내 */
  saved: boolean;
}

interface Timeline {
  stage: number;
  /** ① 재생 진행 (0~1) */
  progress: number;
  /** ⑤ 앞 수익률이 올라가는 진행 (0~1) */
  count: number;
}

const DONE: Timeline = { stage: FINAL, progress: 1, count: 1 };

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** 연출 시간표 (ms): ②~⑤가 시작하는 시각과 끝. 시간은 토큰에서 읽는다 */
interface Plan {
  replay: number;
  starts: number[];
  countMs: number;
  end: number;
}

function readPlan(skipReplay: boolean): Plan {
  const replay = skipReplay ? 0 : readDurationMs('--duration-result-replay');
  const step = readDurationMs('--duration-result-step');
  // ⑤는 수익률 올라감 + 도장 페이드(duration-base)를 합쳐 duration-result-final
  const countMs = Math.max(
    0,
    readDurationMs('--duration-result-final') - readDurationMs('--duration-base'),
  );
  const starts = [replay, replay + step, replay + 2 * step, replay + 3 * step];
  return { replay, starts, countMs, end: starts[3]! + countMs };
}

/** 연출 단계. animate가 false거나 시간이 0이거나 움직임 줄이기 설정이면 처음부터 ⑤ */
function useTimeline(animate: boolean, skipReplay: boolean): [Timeline, () => void] {
  const [plan] = useState(() => readPlan(skipReplay));
  const [skipped, setSkipped] = useState(() => !animate || plan.end <= 0 || prefersReducedMotion());
  const [timeline, setTimeline] = useState<Timeline>(() =>
    skipReplay ? { stage: 1, progress: 1, count: 0 } : { stage: 0, progress: 0, count: 0 },
  );
  useEffect(() => {
    if (skipped) return;
    const { replay, starts, countMs, end } = plan;
    let id = 0;
    let begin: number | null = null;
    const frame = (now: number) => {
      begin ??= now;
      const t = now - begin;
      if (t >= end) {
        setTimeline(DONE);
        return;
      }
      const reached = starts.filter((start) => t >= start).length;
      setTimeline({
        stage: Math.max(reached, skipReplay ? 1 : 0),
        progress: replay > 0 ? Math.min(1, t / replay) : 1,
        count: countMs > 0 ? Math.min(1, Math.max(0, (t - starts[3]!) / countMs)) : 1,
      });
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [skipped, skipReplay, plan]);
  return [skipped ? DONE : timeline, () => setSkipped(true)];
}

export function ResultScreen({ view, mode, saved }: Props) {
  const past = mode === 'past';
  const animate = !past && !view.noTrade;
  const [{ stage, progress, count }, skip] = useTimeline(animate, view.beforeStart);
  const final = stage >= FINAL;
  const { graph } = view;
  const drawn = progress * (graph.equity.length - 1);
  const replayIndex = drawn - (drawn % 1);

  return (
    <main className={styles.screen} onClick={final ? undefined : skip}>
      <header className={styles.header}>
        <h1 className={`title-lg ${styles.title}`}>결과</h1>
        {past && (
          <>
            <span className="body num cs-sub">{view.dateText}</span>
            <span className="cs-chip label">지난 기록</span>
          </>
        )}
        <span className={styles.spacer} />
        {!past && !saved && final && (
          <p className={`cs-reason body ${styles.reason}`} role="status">
            이번 결과를 저장하지 못했어요. 기록 목록에는 나타나지 않아요.
          </p>
        )}
      </header>

      <section className={styles.board}>
        {view.noTrade ? (
          <div className={styles.empty}>
            <h2 className={`title ${styles.title}`}>매매 없음</h2>
            <p className={`body cs-sub ${styles.text}`}>
              현금 {view.cashText}이 그대로예요. 다음 판에는 첫 매수부터 해 보세요.
            </p>
          </div>
        ) : (
          <div className={styles.graphColumn}>
            {!view.beforeStart && (
              <div className={`cs-graph__legend label ${styles.legend}`}>
                <span>
                  <span className={styles.ink}>━</span> 내 총자산
                </span>
                <span>
                  <span className={styles.up}>▲</span> 매수
                </span>
                <span>
                  <span className={styles.down}>▽</span> 매도
                </span>
                {stage >= 2 && graph.hold && <span>┅ 끝까지 보유</span>}
                {stage >= 1 && graph.drawdown && (
                  <span>
                    <span className="cs-graph__swatch" /> 최대 낙폭
                  </span>
                )}
                <span className={styles.spacer} />
                {stage === 0 && (
                  <span className="cs-chip label num">▶ 재생 중 · {graph.times[replayIndex]}</span>
                )}
              </div>
            )}
            {view.beforeStart ? (
              <div className={styles.empty}>
                <p className={`body cs-sub ${styles.text}`}>
                  재생을 시작하기 전에 그만둔 판이에요.
                </p>
              </div>
            ) : (
              <ResultGraph
                graph={graph}
                drawn={drawn}
                showDrawdown={stage >= 1}
                showHold={stage >= 2}
                showAmounts={final}
              />
            )}
          </div>
        )}
        <GradePanel view={view} stage={stage} count={count} />
      </section>

      {!view.noTrade && <ResultCards cards={view.cards} stage={stage} past={past} />}

      <nav className={`${styles.actions} ${final ? '' : styles.hidden}`} aria-hidden={!final}>
        {past ? (
          <>
            <Link to="/records" className={`cs-btn cs-btn--primary body-strong ${styles.link}`}>
              목록으로
            </Link>
            <Link to="/" className={`cs-btn body-strong ${styles.link}`}>
              메인
            </Link>
          </>
        ) : (
          <>
            <Link to="/play" className={`cs-btn cs-btn--primary body-strong ${styles.link}`}>
              다시 하기
            </Link>
            <Link to="/" className={`cs-btn body-strong ${styles.link}`}>
              메인
            </Link>
            <Link to="/records" className={`cs-btn body-strong ${styles.link}`}>
              기록 보기
            </Link>
          </>
        )}
      </nav>
    </main>
  );
}
