import { useEffect, useState } from 'react';
import { readDurationMs } from '@/components/common/tokens';
import {
  useClockPhase,
  useEventCollapsed,
  useGameActions,
  useOpenEvent,
  useQuitOpen,
  useSelectedCoin,
} from '@/store/gameStore';
import { HoldingsPanel, NewsPanel, PendingOrdersPanel } from './BottomRow';
import { CoinHeader } from './CoinHeader';
import { CoinStrip } from './CoinStrip';
import { EventSheet } from './EventSheet';
import { EventStrip } from './EventStrip';
import { FillToasts } from './FillToasts';
import { OrderPanel } from './OrderPanel';
import { PriceChart } from './PriceChart';
import { QuitDialog } from './QuitDialog';
import { ReadyIntro } from './ReadyIntro';
import { TopBar } from './TopBar';
import styles from './GameScreen.module.css';

// S-04 게임 (가로 티커형, 섞인 화면).
// 시장에 들어오면 준비 상태에서 시작 안내 모달을 띄우고, 떠 있는 동안 뒤 화면을 inert로 막는다 (D-105)
// 이벤트 모달(S-04a)이 뜨면 상단바 강조가 켜진 뒤 시트가 들어오고, 다 들어오면 강조를 끈다 (사건 연출은 한 번에 하나)

type Entry = 'highlight' | 'sheet' | 'done';

/** 이벤트마다 등장 단계: 상단바 강조(duration-base) → 시트 진입(duration-slow) → 끝 */
function useEventEntry(eventId: number | null): Entry | null {
  const [entry, setEntry] = useState<{ id: number; stage: Entry } | null>(null);
  useEffect(() => {
    if (eventId === null) return;
    const base = readDurationMs('--duration-base');
    const slow = readDurationMs('--duration-slow');
    const toSheet = setTimeout(() => setEntry({ id: eventId, stage: 'sheet' }), base);
    const toDone = setTimeout(() => setEntry({ id: eventId, stage: 'done' }), base + slow);
    return () => {
      clearTimeout(toSheet);
      clearTimeout(toDone);
    };
  }, [eventId]);
  if (eventId === null) return null;
  return entry?.id === eventId ? entry.stage : 'highlight';
}

export function GameScreen() {
  const coinId = useSelectedCoin();
  const ready = useClockPhase() === 'ready';
  const [introOpen, setIntroOpen] = useState(true);
  const intro = introOpen && ready;
  const event = useOpenEvent();
  const collapsed = useEventCollapsed();
  const { setEventCollapsed } = useGameActions();
  const entry = useEventEntry(event?.id ?? null);
  const sheetOpen = event !== null && !collapsed && entry !== 'highlight';
  const quitOpen = useQuitOpen();
  return (
    <>
      <div className={styles.screen} inert={intro || quitOpen}>
        <TopBar highlight={entry === 'highlight' || entry === 'sheet'} />
        <div className={styles.body}>
          <CoinStrip />
          <div className={styles.middle}>
            <section className={styles.panel} aria-label="차트">
              {event && collapsed && <EventStrip key={event.id} />}
              <CoinHeader />
              <PriceChart coinId={coinId} />
            </section>
            {/* 코인을 바꾸면 입력을 비우도록 새로 만든다 */}
            <OrderPanel key={coinId} coinId={coinId} />
          </div>
          <div className={styles.bottom}>
            <HoldingsPanel />
            <PendingOrdersPanel />
            <NewsPanel />
          </div>
        </div>
        {sheetOpen && (
          <EventSheet
            key={event.id}
            entering={entry === 'sheet'}
            onCollapse={() => setEventCollapsed(true)}
          />
        )}
        <FillToasts />
      </div>
      {intro && <ReadyIntro onClose={() => setIntroOpen(false)} />}
      {quitOpen && <QuitDialog />}
    </>
  );
}
