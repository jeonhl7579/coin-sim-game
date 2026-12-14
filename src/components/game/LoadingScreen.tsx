import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Archetype } from '@/engine/statsSchema';
import { readDurationMs } from '@/components/common/tokens';
import { useCoins, useGameError, useGameStatus } from '@/store/gameStore';
import styles from './LoadingScreen.module.css';

// S-03 로딩 (연출 허용 구역). 통계 불러오기 → 코인 카드 10장을 0.6초 간격으로 공개 → 1초 멈춘 뒤 onDone (PT-22).
// 세계 생성은 한 번에(약 30ms) 끝나므로 "코인 생성" 단계는 카드 공개 동안 진행 중으로 보이고,
// 다시 만들기(PT-11)는 화면에 보이지 않는다 (D-102). 폭락형은 원래 자리 성격(displayArchetype)으로만 보인다.

const STEPS = ['통계 불러오기', '코인 생성', '시세 생성', '이벤트 준비'] as const;
type StepState = 'done' | 'now' | 'todo' | 'fail';

const ARCHETYPE_LABEL: Record<Archetype, string> = {
  leader: '대장',
  large: '대형',
  mid: '중형',
  small: '소형·밈',
};

const FAILURE_TEXT = {
  load: '통계 데이터를 불러오지 못했어요. 네트워크 상태를 확인하고 다시 시도해 주세요.',
  generate: '이번 판의 시세를 만들지 못했어요. 다시 시도하면 새 판으로 시작해요.',
} as const;

export function LoadingScreen({
  onDone,
  onRetry,
}: {
  /** 카드를 다 공개하고 멈춘 뒤 (시장 진입) */
  onDone: () => void;
  /** 실패 때 [다시 시도] */
  onRetry: (kind: 'load' | 'generate') => void;
}) {
  const status = useGameStatus();
  const error = useGameError();
  const coins = useCoins();
  const [revealed, setRevealed] = useState(0);

  // 판이 준비되면 한 장씩 공개한다. 생성이 먼저 끝나도 공개를 기다린다
  useEffect(() => {
    if (status !== 'ready') return;
    const step = readDurationMs('--duration-reveal-step');
    const hold = readDurationMs('--duration-enter-hold');
    const timers = coins.map((_, i) => setTimeout(() => setRevealed(i + 1), i * step));
    timers.push(setTimeout(onDone, (coins.length - 1) * step + hold));
    return () => timers.forEach(clearTimeout);
  }, [status, coins, onDone]);

  const shown = status === 'ready' ? revealed : 0;
  const allShown = status === 'ready' && shown === coins.length;
  const steps = stepStates(status, error?.kind ?? null, allShown);
  const progress =
    status === 'error' ? 0 : status === 'ready' ? (allShown ? 100 : 25 + shown * 2.5) : 10;
  const heading =
    status === 'error'
      ? '코인 생성에 실패했어요'
      : allShown
        ? '이번 판의 코인이 정해졌어요'
        : '코인 생성 중...';

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <h1 className={`title ${styles.text}`}>{heading}</h1>
        <ol className={`${styles.steps} ${styles.text}`} aria-label="진행 단계">
          {STEPS.map((label, i) => (
            <Step key={label} n={i + 1} label={label} state={steps[i]!} />
          ))}
        </ol>
        <span
          className={`cs-progress__track ${styles.track}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <span className={`cs-progress__fill ${styles.fill}`} style={{ width: `${progress}%` }} />
        </span>
      </div>

      {error && (
        <div className={styles.failure}>
          <p className={`cs-reason body ${styles.text}`} role="alert">
            {FAILURE_TEXT[error.kind]}
          </p>
          <div className={styles.buttons}>
            <button
              type="button"
              className="cs-btn cs-btn--primary body-strong"
              onClick={() => onRetry(error.kind)}
            >
              다시 시도
            </button>
            <Link to="/" className={`cs-btn body-strong ${styles.link}`}>
              메인으로
            </Link>
          </div>
        </div>
      )}

      <ul className={`${styles.grid} ${styles.text}`} aria-label="이번 판의 코인">
        {Array.from({ length: 10 }, (_, i) => {
          const coin = coins[i];
          const open = coin !== undefined && i < shown;
          return (
            <li key={i} className={`cs-reveal${open ? ' is-open' : ''}`}>
              <span className="cs-reveal__q title-lg" aria-hidden="true">
                ?
              </span>
              <div className="cs-reveal__face" aria-hidden={!open}>
                {/* 코인이 아직 없어도(불러오는 중·실패) 같은 높이를 갖도록 빈 글자로 자리를 둔다 */}
                <span className={`cs-chip label ${styles.tag}`}>
                  {coin ? ARCHETYPE_LABEL[coin.displayArchetype] : '\u00a0'}
                </span>
                <span className="title">{coin?.ticker ?? '\u00a0'}</span>
                <span className={`body ${styles.sub}`}>{coin?.name ?? '\u00a0'}</span>
              </div>
            </li>
          );
        })}
      </ul>

      <p className={`label ${styles.sub}`}>
        팁: 소형·밈 코인은 하루에 수십 %씩 움직이기도 해요. 한 코인에 모두 걸면 위험해요.
      </p>
    </div>
  );
}

function Step({ n, label, state }: { n: number; label: string; state: StepState }) {
  if (state === 'done') return <li className="body">✓ {label}</li>;
  if (state === 'fail') return <li className="body-strong">⚠ {label}</li>;
  if (state === 'now')
    return (
      <li className="body-strong" aria-current="step">
        {n} {label}
      </li>
    );
  return <li className={`body ${styles.todo}`}>{`${n} ${label}`}</li>;
}

function stepStates(
  status: ReturnType<typeof useGameStatus>,
  failed: 'load' | 'generate' | null,
  allShown: boolean,
): StepState[] {
  if (failed === 'load') return ['fail', 'todo', 'todo', 'todo'];
  if (failed === 'generate') return ['done', 'done', 'fail', 'todo'];
  if (status === 'ready')
    return allShown ? ['done', 'done', 'done', 'done'] : ['done', 'now', 'todo', 'todo'];
  return ['now', 'todo', 'todo', 'todo'];
}
