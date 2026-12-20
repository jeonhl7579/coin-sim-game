import { useEffect, useState } from 'react';
import { useEventNudgeMs, useGameActions, useOpenEvent } from '@/store/gameStore';
import styles from './EventStrip.module.css';

// S-04a 접은 상태: 차트 박스 맨 위의 띠. 보는 용도로만 접고, 일시정지는 그대로다.
// [펼치기 ▴]나 띠 아무 곳을 누르면 다시 펼친다. 접은 채 PT-09 시간이 지나면 테두리를 강조색으로 한 번 바꾼다
// (is-nudged, 반복 깜빡임 없음). 문구는 와이어프레임 그대로.
// 처음부터 강조색 빛(glow-accent)과 강조색 ⚠로 약하게 드러내고, 재촉 때 테두리까지 강조색이 된다 (PT-09 플레이, D-113)
export function EventStrip() {
  const event = useOpenEvent();
  const nudgeMs = useEventNudgeMs();
  const { setEventCollapsed } = useGameActions();
  const [nudged, setNudged] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setNudged(true), nudgeMs);
    return () => clearTimeout(timer);
  }, [nudgeMs]);

  if (!event) return null;
  const expand = () => setEventCollapsed(false);
  return (
    <div
      className={`cs-strip ${styles.strip}${nudged ? ' is-nudged' : ''}`}
      role="status"
      onClick={expand}
    >
      <span className={`body ${styles.text}`}>
        <span className={styles.mark}>⚠</span> <span className="body-strong">이벤트 대기 중:</span>{' '}
        “{event.title}”
      </span>
      <button
        type="button"
        className="cs-btn cs-btn--quiet body"
        onClick={(e) => {
          e.stopPropagation();
          expand();
        }}
      >
        펼치기 ▴
      </button>
    </div>
  );
}
