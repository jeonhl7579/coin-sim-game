import type { Speed } from '@/config/game';
import {
  useClockPhase,
  useGameActions,
  useGameTimeText,
  useProgress,
  useSpeed,
  useTotalAssetText,
  useTotalReturn,
} from '@/store/gameStore';
import styles from './TopBar.module.css';

// S-04 상단바 (TopBar): 로고, 게임 시각, 진행 막대, 재생 조작, 총자산.
// 준비 상태는 재생 조작 자리에 주 동작 [▶ 재생]과 안내를 둔다. 오른쪽 끝 [그만두기]는 확인 창(S-04b)을 연다.
// 이벤트 모달 중: 일시정지 칩, 배속 잠김. 시트를 접은 채 [▶]를 누르면 store가 시트를 다시 펼친다 (선택 유도).
// highlight: 이벤트가 뜰 때 시트가 들어오기 전까지 테두리를 강조색으로 (S-04 연출)
const SPEEDS: readonly Speed[] = [1, 2, 3];

export function TopBar({ highlight = false }: { highlight?: boolean }) {
  const phase = useClockPhase();
  const { play, pause, setSpeed, requestQuit } = useGameActions();
  const speed = useSpeed();
  const time = useGameTimeText();
  const progress = useProgress();
  const ready = phase === 'ready';
  const event = phase === 'event';

  return (
    <header className={`cs-topbar${highlight ? ' is-event' : ''}`}>
      <span className="heading">COIN SIM</span>
      <span className="cs-topbar__group">
        <span className="num">{time}</span>
        {(phase === 'paused' || event) && <span className="cs-chip label">일시정지됨</span>}
      </span>
      {ready ? (
        <span className={styles.ready}>
          <button type="button" className="cs-btn cs-btn--primary body-strong" onClick={play}>
            ▶ 재생
          </button>
          <span className={`body ${styles.sub}`}>
            준비 중이에요. 과거 차트를 보고 첫 매수를 한 뒤 [재생]을 눌러 주세요.
          </span>
        </span>
      ) : (
        <>
          <span className="cs-progress">
            <span
              className="cs-progress__track"
              role="progressbar"
              aria-label="진행"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.current}
            >
              <span
                className={`cs-progress__fill ${styles.fill}`}
                style={{ width: `${(progress.current / progress.total) * 100}%` }}
              />
            </span>
            <span className={`label num ${styles.sub}`}>
              {progress.current}/{progress.total}
            </span>
          </span>
          <span className="cs-topbar__group">
            <span className="cs-seg" role="group" aria-label="재생 조작">
              <button
                type="button"
                className="body"
                aria-pressed={phase === 'paused'}
                disabled={phase === 'ended'}
                onClick={pause}
              >
                ⏸<span className="cs-hidden">일시정지</span>
              </button>
              <button
                type="button"
                className="body"
                aria-pressed={phase === 'playing'}
                disabled={phase === 'ended'}
                onClick={play}
              >
                ▶<span className="cs-hidden">재생</span>
              </button>
            </span>
            {/* 이벤트 모달 중에는 배속을 바꿀 수 없다 (S-04a) */}
            <SpeedButtons speed={speed} onChange={setSpeed} disabled={phase === 'ended' || event} />
          </span>
          <span className="cs-topbar__spacer" />
        </>
      )}
      <TotalAsset />
      {/* 그만두기 (S-04b): 끝난 판에서는 숨긴다 */}
      {phase !== 'ended' && (
        <button type="button" className="cs-btn cs-btn--quiet body" onClick={requestQuit}>
          그만두기
        </button>
      )}
    </header>
  );
}

function SpeedButtons({
  speed,
  onChange,
  disabled,
}: {
  speed: Speed;
  onChange: (speed: Speed) => void;
  disabled: boolean;
}) {
  return (
    <span className="cs-seg" role="group" aria-label="배속">
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          className="body num"
          aria-pressed={speed === s}
          disabled={disabled}
          onClick={() => onChange(s)}
        >
          {s}x
        </button>
      ))}
    </span>
  );
}

function TotalAsset() {
  const total = useTotalAssetText();
  const change = useTotalReturn();
  return (
    <span className="cs-topbar__group">
      <span className={`label ${styles.sub}`}>총자산</span>
      <span className="num-lg">{total}</span>
      <span className={`cs-delta cs-delta--${change.direction} num`}>{change.text}</span>
    </span>
  );
}
