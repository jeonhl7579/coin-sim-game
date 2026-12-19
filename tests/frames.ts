// 게임 타이머(requestAnimationFrame)를 가로채 큰 시간을 한 번에 진행한다.
// 가짜 타이머로 16ms 프레임을 하나씩 돌리면 게임 시간 수백 초에 화면을 수만 번 그려 CI에서 시간이 넘는다.
// 밀린 시간은 game이 틱을 모두 처리하므로(D-100) 프레임 두 번이면 같은 결과다. afterEach에서 vi.unstubAllGlobals()
import { act } from '@testing-library/react';
import { vi } from 'vitest';

export function stubFrames(): { elapse: (ms: number) => void } {
  let frame: FrameRequestCallback | null = null;
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    frame = null;
  });
  const call = () => {
    const cb = frame;
    frame = null;
    void act(() => cb?.(now));
  };
  return {
    /** 재생 중이면 게임 시간 ms만큼 진행 (이벤트 모달이 뜨면 그 틱에서 멈춘다) */
    elapse(ms: number) {
      call();
      now += ms;
      call();
    },
  };
}
