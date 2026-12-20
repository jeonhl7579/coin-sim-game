import { resultRateText, type ResultView } from '@/store/resultView';
import styles from './GradePanel.module.css';

// S-05 그래프 오른쪽 위: 등급 도장, 최종 수익률, 최종 자산, 등급 눈금, 중도 종료 칩 (디자인 시스템 GradeStamp).
// ⑤에서 수익률이 0%부터 올라간 뒤 도장이 페이드와 짧은 하강으로 내려앉는다. 그 전에는 "?" 자리와 "—"

interface Props {
  view: ResultView;
  /** 연출 단계 (4부터 수익률, 5에 도장·최종 자산·눈금 강조) */
  stage: number;
  /** ④ 동안 올라가는 수익률의 진행 (0~1) */
  count: number;
}

export function GradePanel({ view, stage, count }: Props) {
  const final = stage >= 5;
  const showRate = stage >= 4;
  const rate = final ? view.returnDelta.text : resultRateText(view.returnRatio * count);
  return (
    <div className={styles.panel}>
      <div className={`cs-stamp${final ? ' is-on' : ''}`}>
        <div className="cs-stamp__wait" aria-hidden="true">
          <span className="title-lg">?</span>
        </div>
        <div className="cs-stamp__mark" aria-hidden={!final}>
          <span className="display">{view.grade}</span>
        </div>
      </div>
      <span
        className={
          showRate ? `cs-delta cs-delta--${view.returnDelta.direction} display` : 'display'
        }
      >
        {showRate ? rate : '—'}
      </span>
      <div className={styles.asset}>
        <span className="label cs-sub">최종 자산</span>
        <span className="num-lg">{final ? view.finalAssetText : '—'}</span>
      </div>
      <div className="cs-grades" aria-label="등급 기준">
        {view.scale.map((g) => (
          <span
            key={g.grade}
            className={`cs-grades__item${final && g.current ? ' is-current' : ''}`}
          >
            <span className="body-strong">{g.grade}</span>
            <span className="label num">{g.bound}</span>
          </span>
        ))}
      </div>
      {view.quitProgress && final && (
        <span className="cs-chip label num">중도 종료 · {view.quitProgress} 캔들</span>
      )}
    </div>
  );
}
