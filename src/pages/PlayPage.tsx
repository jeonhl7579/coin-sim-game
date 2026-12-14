import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { GameScreen } from '@/components/game/GameScreen';
import { LoadingScreen } from '@/components/game/LoadingScreen';
import { useClockPhase, useGameActions } from '@/store/gameStore';
import styles from './PlayPage.module.css';

// 게임 라우트 (/play): 판의 수명을 맡는다 (conventions 4장 "판의 수명").
// - 들어오면 ?seed=·?tick=을 읽어 판을 시작하고, 떠나면 타이머를 정리한다 (StrictMode의 두 번 실행에도 안전)
// - S-03 로딩이 끝나면(카드 공개 + 멈춤) 시장 진입: 바닥이 bg-lobby → bg로 바뀌고 S-04가 페이드 인
// - 탭을 옮기거나 창을 최소화하면 자동 일시정지. 돌아와도 자동으로 재개하지 않는다 (PROCESS 3장, FR-11)
// - 재생·일시정지 중 새로고침·창 닫기는 브라우저 경고 (PROCESS 3장, D-101)
// - 판이 끝나면 임시 결과 /result/latest로 (D-98 ⑤. 결과 화면 S-05는 7단계)
export function PlayPage() {
  const [params, setParams] = useSearchParams();
  const seed = params.get('seed');
  const tick = params.get('tick');
  const { startGame, leaveGame, pause } = useGameActions();
  const phase = useClockPhase();
  const [attempt, setAttempt] = useState(0);
  // 판마다 다른 열쇠. 시장에 들어간 판의 열쇠를 기억해 새 판이면 다시 로딩부터 보인다
  const run = `${seed}|${tick}|${attempt}`;
  const [enteredRun, setEnteredRun] = useState<string | null>(null);
  const entered = enteredRun === run;

  useEffect(() => {
    void startGame({ seed, tick });
    return leaveGame;
  }, [seed, tick, attempt, startGame, leaveGame]);

  const enter = useCallback(() => setEnteredRun(run), [run]);

  // [다시 시도]: 불러오기 실패는 새로고침 (실패한 동적 import는 다시 해도 실패, D-06),
  // 생성 실패는 ?seed=를 빼고 무작위 시드로 새 판 (D-102)
  const retry = useCallback(
    (kind: 'load' | 'generate') => {
      if (kind === 'load') {
        window.location.reload();
        return;
      }
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('seed');
          return next;
        },
        { replace: true },
      );
      setAttempt((n) => n + 1);
    },
    [setParams],
  );

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pause]);

  // 마지막 캔들이 끝나면(정산까지 끝남) 임시 결과로. 뒤로 가기로 끝난 판에 돌아오지 않게 replace (PROCESS 3장)
  const navigate = useNavigate();
  useEffect(() => {
    if (phase === 'ended') void navigate('/result/latest', { replace: true });
  }, [phase, navigate]);

  const guard = phase === 'playing' || phase === 'paused';
  useEffect(() => {
    if (!guard) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [guard]);

  return (
    <main className={`${styles.play} ${entered ? styles.market : styles.lobby}`}>
      {entered ? (
        <div className={styles.enter}>
          <GameScreen />
        </div>
      ) : (
        <LoadingScreen key={run} onDone={enter} onRetry={retry} />
      )}
    </main>
  );
}
