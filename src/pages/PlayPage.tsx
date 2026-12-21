import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useSearchParams } from 'react-router';
import { GameScreen } from '@/components/game/GameScreen';
import { LoadingScreen } from '@/components/game/LoadingScreen';
import { useClockPhase, useGameActions, useLatestResult, useQuitOpen } from '@/store/gameStore';
import type { ResultNavigationState } from './ResultPage';
import styles from './PlayPage.module.css';

// 게임 라우트 (/play): 판의 수명을 맡는다 (conventions 4장 "판의 수명").
// - 들어오면 ?seed=·?tick=을 읽어 판을 시작하고, 떠나면 타이머를 정리한다 (StrictMode의 두 번 실행에도 안전)
// - S-03 로딩이 끝나면(카드 공개 + 멈춤) 시장 진입: 바닥이 bg-lobby → bg로 바뀌고 S-04가 페이드 인
// - 탭을 옮기거나 창을 최소화하면 자동 일시정지. 돌아와도 자동으로 재개하지 않는다 (PROCESS 3장, FR-11)
// - 재생·일시정지·이벤트 모달 중 새로고침·창 닫기는 브라우저 경고 (PROCESS 3장, D-101)
// - 뒤로 가기·주소 이동은 준비 상태(S-04에 들어간 뒤)까지 막고 그만두기 확인 창(S-04b)을 띄운다 (PROCESS 3장, D-112).
//   [그만두기]면 결과로, [계속하기]면 이동 취소
// - 판이 끝나면 저장한 기록 id의 결과로 (저장에 실패하면 /result/latest, D-114 ⑨)
export function PlayPage() {
  const [params, setParams] = useSearchParams();
  const seed = params.get('seed');
  const tick = params.get('tick');
  const { startGame, leaveGame, pause, requestQuit } = useGameActions();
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

  const guard = phase === 'playing' || phase === 'paused' || phase === 'event';

  // 뒤로 가기 막기: 막히면 확인 창을 열고, 창이 [계속하기]로 닫히면 막은 이동을 취소한다.
  // [그만두기]면 판이 끝나 아래 effect가 결과로 replace 이동한다. 막은 이동은 창이 닫힐 때 풀어 둔다
  // 로딩 화면(카드 공개)에서는 확인 창을 그릴 게임 화면이 없어 막지 않는다
  const blocker = useBlocker(guard || (entered && phase === 'ready'));
  const quitOpen = useQuitOpen();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (blocker.state === 'blocked' && !wasOpen.current) requestQuit();
  }, [blocker.state, requestQuit]);
  useEffect(() => {
    if (wasOpen.current && !quitOpen && blocker.state === 'blocked') blocker.reset();
    wasOpen.current = quitOpen;
  }, [quitOpen, blocker]);

  // 마지막 캔들이 끝나거나 그만두면(정산·저장까지 끝남) 결과로. 뒤로 가기로 끝난 판에 돌아오지 않게 replace (PROCESS 3장).
  // 결과는 판이 끝날 때 같은 set으로 store에 들어온다. { fresh }가 있어야 결과 화면이 연출을 보인다.
  // useBlocker보다 뒤에 두어야 막기 조건이 먼저 풀린 뒤 이동한다 (effect는 선언 순서로 실행)
  // 결과 화면에서 [다시 하기]·메인에서 [시작하기]로 들어오면 첫 렌더에는 아직 지난 판(끝남)과 그 결과가 store에 있다.
  // 그 결과로 되돌아가지 않도록, 들어올 때 있던 결과는 이 화면의 판이 아니라고 본다 (7.6)
  const navigate = useNavigate();
  const result = useLatestResult();
  const [previousResult] = useState(result);
  useEffect(() => {
    if (phase !== 'ended' || !result || result === previousResult) return;
    const state: ResultNavigationState = { fresh: true };
    const path = result.saved ? `/result/${result.record.id}` : '/result/latest';
    void navigate(path, { replace: true, state });
  }, [phase, result, previousResult, navigate]);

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
