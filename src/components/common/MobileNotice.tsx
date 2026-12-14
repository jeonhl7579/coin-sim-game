import { useRef, useState } from 'react';
import styles from './MobileNotice.module.css';

// S-01 모바일 안내 (F-34). 모바일 기기에서는 어느 주소로 들어와도 이 화면을 보여 준다 (D-98 ⑦).
// 주소 복사가 실패하면(클립보드 권한 없음) 주소 칸을 선택해 두고 직접 복사하도록 안내한다.
export function MobileNotice() {
  const address = window.location.origin;
  const input = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopy('copied');
    } catch {
      setCopy('failed');
      input.current?.focus();
      input.current?.select();
    }
  }

  return (
    <main className={styles.screen}>
      <div className={styles.group}>
        <h1 className={`title-lg ${styles.text}`}>COIN SIM</h1>
        <p className={`body ${styles.sub}`}>가상 코인으로 해 보는 매매 시뮬레이션 게임</p>
      </div>
      <div className={styles.group}>
        <h2 className={`title ${styles.text}`}>데스크톱에서 플레이해 주세요</h2>
        <p className={`body ${styles.sub}`}>
          차트와 주문 패널을 한 화면에 보여 줘야 해서 1280px 이상 화면이 필요해요
        </p>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className="cs-btn cs-btn--primary cs-btn--lg cs-btn--block heading"
          onClick={() => void copyAddress()}
        >
          주소 복사
        </button>
        {copy === 'copied' && (
          <p className={`body ${styles.status}`} role="status">
            ✓ 주소를 복사했어요
          </p>
        )}
        <label className={styles.field}>
          <span className={`label ${styles.sub}`}>게임 주소</span>
          <input ref={input} className={`body cs-num ${styles.input}`} readOnly value={address} />
        </label>
        {copy === 'failed' && (
          <p className="cs-reason label" role="alert">
            복사하지 못했어요. 주소를 길게 눌러 직접 복사해 주세요.
          </p>
        )}
      </div>
    </main>
  );
}
