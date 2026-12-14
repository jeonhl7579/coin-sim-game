import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useClockPhase, useGameActions, useGameStatus } from '@/store/gameStore';

// 게임 라우트 (/play): 판의 수명을 맡는다 (conventions 4장 "판의 수명").
// - 들어오면 ?seed=·?tick=을 읽어 판을 시작하고, 떠나면 타이머를 정리한다 (StrictMode의 두 번 실행에도 안전)
// - 탭을 옮기거나 창을 최소화하면 자동 일시정지. 돌아와도 자동으로 재개하지 않는다 (PROCESS 3장, FR-11)
// - 재생·일시정지 중 새로고침·창 닫기는 브라우저 경고 (PROCESS 3장, D-101)
// 화면(S-03 로딩, S-04 게임)은 5.4·5.5에서 그린다.
export function PlayPage() {
  const [params] = useSearchParams();
  const seed = params.get('seed');
  const tick = params.get('tick');
  const { startGame, leaveGame, pause } = useGameActions();
  const status = useGameStatus();
  const phase = useClockPhase();

  useEffect(() => {
    void startGame({ seed, tick });
    return leaveGame;
  }, [seed, tick, startGame, leaveGame]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pause]);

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
    <main>
      <h1>게임 (S-03 → S-04)</h1>
      <p>
        {status} · {phase ?? '-'}
      </p>
    </main>
  );
}
