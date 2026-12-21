import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ParsedRecords, RecordSort } from '@/game/records';
import { toRecordsView, type RecordsView } from '@/store/recordsView';
import styles from './RecordsScreen.module.css';

// S-06 기록 목록 (SCREENS S-06, 디자인 시스템 DataTable, 시안 S06Records).
// 위쪽 요약(최고 기록, 평균 수익률, 등급 분포)과 판별 수익률 막대(최근 20판), 아래 표(정렬: 최신순·수익률순).
// 행이나 막대를 누르면 그 판의 결과 화면(지난 기록). 정렬은 화면 안의 상태다

interface Props {
  parsed: ParsedRecords;
}

/**
 * 막대 칸은 판 수만큼, 최소 이만큼. 이 수 이하일 때만 막대 위에 수익률 글자를 보인다
 * (칸이 더 좁으면 글자가 옆 칸과 겹친다, 1280px 렌더링 확인)
 */
const BAR_LABEL_MAX = 10;

const SORTS: { sort: RecordSort; label: string }[] = [
  { sort: 'latest', label: '최신순' },
  { sort: 'return', label: '수익률순' },
];

function Summary({ view }: { view: RecordsView }) {
  return (
    <section className={styles.panel} aria-label="요약">
      <span className="label cs-sub">최고 기록</span>
      {view.best && (
        <Link to={`/result/${view.best.id}`} className={styles.bestLine}>
          <span className="num-lg">{view.best.grade}</span>
          <span className={`cs-delta cs-delta--${view.best.delta.direction} num-lg`}>
            {view.best.delta.text}
          </span>
          <span className={`label num cs-sub ${styles.bestDate}`}>{view.best.date}</span>
        </Link>
      )}
      <hr className="cs-divider" />
      <span className="label cs-sub">평균 수익률</span>
      {view.average && (
        <span className={`cs-delta cs-delta--${view.average.direction} num-lg`}>
          {view.average.text}
        </span>
      )}
      <hr className="cs-divider" />
      <span className="label cs-sub">등급 분포</span>
      <span className="body num">{view.distribution}</span>
    </section>
  );
}

function Bars({ view }: { view: RecordsView }) {
  const showLabels = view.bars.length <= BAR_LABEL_MAX;
  return (
    <section className={styles.panel} aria-label="판별 수익률">
      <span className="label cs-sub">판별 수익률 (오래된 순 →)</span>
      <div
        className={styles.bars}
        style={{
          gridTemplateColumns: `repeat(${Math.max(view.bars.length, BAR_LABEL_MAX)}, minmax(0, 1fr))`,
        }}
      >
        <div className={styles.baseline} style={{ top: `${view.baseline}%` }} />
        {view.bars.map((bar) => (
          <Link
            key={bar.id}
            to={`/result/${bar.id}`}
            className={styles.slot}
            aria-label={bar.label}
            title={bar.label}
          >
            <span
              className={`${styles.bar} ${bar.up ? styles.up : styles.down}`}
              style={
                bar.up
                  ? { bottom: `${100 - view.baseline}%`, height: `${bar.height}%` }
                  : { top: `${view.baseline}%`, height: `${bar.height}%` }
              }
            />
            {showLabels && (
              <span
                className={`cs-delta cs-delta--${bar.delta.direction} label ${styles.barLabel}`}
                style={
                  bar.up
                    ? { bottom: `calc(${100 - view.baseline + bar.height}% + var(--space-1))` }
                    : { top: `calc(${view.baseline + bar.height}% + var(--space-1))` }
                }
                aria-hidden="true"
              >
                {bar.delta.text}
              </span>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}

function Table({ view }: { view: RecordsView }) {
  return (
    <section className={styles.tablePanel} aria-label="기록">
      <div className={`cs-table ${styles.table}`}>
        <div className="cs-table__head">
          <span className="label">날짜</span>
          <span className="label cs-table__num">수익률</span>
          <span className="label">등급</span>
          <span className="label">종료</span>
          <span className="label cs-table__num">최종 자산</span>
        </div>
        {view.rows.map((row) => (
          <Link
            key={row.id}
            to={`/result/${row.id}`}
            className={`cs-table__row${row.best ? ' is-best' : ''} ${styles.row}`}
          >
            <span className={row.best ? 'body-strong num' : 'body num'}>{row.date}</span>
            <span
              className={`cs-delta cs-delta--${row.delta.direction} cs-table__num ${row.best ? 'body-strong' : 'num'}`}
            >
              {row.delta.text}
            </span>
            <span className={styles.grade}>
              <span className="body-strong">{row.grade}</span>
              {row.best && <span className="cs-chip label">최고</span>}
            </span>
            <span className="body cs-sub">{row.end}</span>
            <span className={`cs-table__num ${row.best ? 'body-strong num' : 'num'}`}>
              {row.asset}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function RecordsScreen({ parsed }: Props) {
  const [sort, setSort] = useState<RecordSort>('latest');
  const view = useMemo(() => toRecordsView(parsed, sort), [parsed, sort]);
  const empty = view.rows.length === 0;
  return (
    <main className={styles.screen}>
      <header className={styles.header}>
        <Link to="/" className={`cs-btn cs-btn--quiet body-strong ${styles.link}`}>
          ← 메인
        </Link>
        <h1 className={`title-lg ${styles.title}`}>기록</h1>
        {!empty && (
          <>
            <span className="body num cs-sub">{view.count}</span>
            <span className="label cs-sub">{view.keep}</span>
            <span className={styles.spacer} />
            <span className="cs-seg" role="group" aria-label="정렬">
              {SORTS.map((s) => (
                <button
                  key={s.sort}
                  type="button"
                  className="body"
                  aria-pressed={sort === s.sort}
                  onClick={() => setSort(s.sort)}
                >
                  {s.label}
                </button>
              ))}
            </span>
          </>
        )}
      </header>
      {view.broken && <p className={`cs-reason label ${styles.reason}`}>{view.broken}</p>}
      {empty ? (
        <div className={styles.empty}>
          <div className={styles.emptyColumn}>
            <h2 className={`title ${styles.title}`}>아직 기록이 없어요.</h2>
            <p className={`body cs-sub ${styles.title}`}>한 판을 끝내면 여기에 쌓여요.</p>
            <Link
              to="/play"
              className={`cs-btn cs-btn--primary cs-btn--lg heading ${styles.link} ${styles.start}`}
            >
              시작하기
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.summary}>
            <Summary view={view} />
            <Bars view={view} />
          </div>
          <Table view={view} />
        </>
      )}
    </main>
  );
}
