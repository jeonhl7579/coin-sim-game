import { useEffect, useState } from 'react';
import { readDurationMs } from '@/components/common/tokens';
import { subscribeFills, type FillMessage } from '@/store/gameStore';
import styles from './FillToasts.module.css';

// 체결 토스트 (S-04 연출, PT-25): 들어올 때 is-entering, duration-toast 머문 뒤 is-leaving(duration-fast)으로 사라진다.
// 3개를 넘으면 가장 오래된 것부터 사라진다. 시간은 토큰 CSS 변수에서 읽는다. 자리는 화면 위쪽 가운데 (D-106),
// 바탕은 강조색 골드 (D-107)

const MAX_TOASTS = 3;

interface Toast extends FillMessage {
  id: number;
  leaving: boolean;
}

export function FillToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const stay = readDurationMs('--duration-toast');
    const fade = readDurationMs('--duration-fast');
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let nextId = 0;
    const later = (ms: number, fn: () => void) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };
    const unsubscribe = subscribeFills((messages) => {
      const added = messages.map((m) => ({ ...m, id: nextId++, leaving: false }));
      setToasts((list) => [...list, ...added].slice(-MAX_TOASTS));
      for (const toast of added) {
        later(stay, () =>
          setToasts((list) => list.map((t) => (t.id === toast.id ? { ...t, leaving: true } : t))),
        );
        later(stay + fade, () => setToasts((list) => list.filter((t) => t.id !== toast.id)));
      }
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div className={styles.stack}>
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`cs-toast ${styles.toast} ${t.leaving ? 'is-leaving' : 'is-entering'}`}
          role="status"
        >
          <span className="cs-toast__mark body-strong" aria-hidden="true">
            ✓
          </span>
          <span className="cs-toast__body">
            <span className="body-strong">{t.title}</span>
            <span className="label num">{t.body}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
