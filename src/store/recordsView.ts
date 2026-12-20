import type { Grade } from '@/config/game';
import { formatRate, formatRecordDate, formatRecordShortDate, formatWon } from '@/game/format';
import {
  maxRecords,
  recentRecords,
  sortRecords,
  summarizeRecords,
  type ParsedRecords,
  type RecordSort,
} from '@/game/records';
import { returnOf } from '@/game/scoring';
import type { Delta } from './resultView';

// 기록 목록(S-06)과 메인 요약(S-02)에 보일 값. 요약 계산은 game/records.ts, 여기서는 표시만 정한다.

export interface RecordRow {
  id: string;
  date: string;
  delta: Delta;
  grade: Grade;
  /** 최고 기록 (굵게 + "최고" 칩) */
  best: boolean;
  /** 끝까지 / 중도 종료 (212캔들) */
  end: string;
  asset: string;
}

/** 판별 수익률 막대 하나. 높이와 기준선은 막대 영역 높이에 대한 % */
export interface RecordBar {
  id: string;
  delta: Delta;
  /** 막대 높이 (%) */
  height: number;
  /** 수익률 0 기준선에서 위(이익)·아래(손실) */
  up: boolean;
  /** 화면 읽기용 이름 (11-15 22:30 결과, 수익률 12.4%) */
  label: string;
}

export interface RecordsView {
  /** "7판" */
  count: string;
  /** "최근 100판까지 보관해요." */
  keep: string;
  /** "기록 1개를 읽지 못해 건너뛰었어요." (없으면 null) */
  broken: string | null;
  best: { grade: Grade; delta: Delta; date: string; id: string } | null;
  average: Delta | null;
  /** "S 1 · A 1 · B 2 · C 2 · D 1" */
  distribution: string;
  bars: RecordBar[];
  /** 0% 기준선의 위치 (막대 영역 위에서부터 %) */
  baseline: number;
  rows: RecordRow[];
}

/** 막대가 영역의 80%를 쓰고 위아래에 10%씩 남긴다 (시안 S06Records) */
const BAR_FILL = 0.8;

function deltaOf(asset: number): Delta {
  return formatRate(returnOf(asset));
}

/** 읽은 기록 → 기록 목록 값 */
export function toRecordsView(parsed: ParsedRecords, sort: RecordSort): RecordsView {
  const { records, broken } = parsed;
  const summary = summarizeRecords(records);
  const recent = recentRecords(records);
  const returns = recent.map((r) => returnOf(r.finalAsset));
  const hi = Math.max(0, ...returns);
  const lo = Math.min(0, ...returns);
  const range = hi - lo;
  const span = range > 0 ? range / BAR_FILL : 1;
  const baseline = ((hi + (span - range) / 2) / span) * 100;
  const { best } = summary;
  const grades: Grade[] = ['S', 'A', 'B', 'C', 'D'];
  return {
    count: `${records.length}판`,
    keep: `최근 ${maxRecords()}판까지 보관해요.`,
    broken: broken > 0 ? `기록 ${broken}개를 읽지 못해 건너뛰었어요.` : null,
    best: best && {
      grade: best.grade,
      delta: deltaOf(best.finalAsset),
      date: formatRecordShortDate(best.at),
      id: best.id,
    },
    average: summary.averageReturn === null ? null : formatRate(summary.averageReturn),
    distribution: grades.map((g) => `${g} ${summary.distribution[g]}`).join(' · '),
    bars: recent.map((r, i) => {
      const delta = deltaOf(r.finalAsset);
      return {
        id: r.id,
        delta,
        height: (Math.abs(returns[i]!) / span) * 100,
        // 보이는 값이 0.0%(보합)면 위로. 아주 작은 손실이 기준선 아래로 갈려 보이지 않게
        up: delta.direction !== 'down',
        label: `${formatRecordShortDate(r.at)} 결과, 수익률 ${delta.direction === 'down' ? '−' : ''}${delta.text}`,
      };
    }),
    baseline,
    rows: sortRecords(records, sort).map((r) => ({
      id: r.id,
      date: formatRecordDate(r.at),
      delta: deltaOf(r.finalAsset),
      grade: r.grade,
      best: r.id === best?.id,
      end: r.endReason === 'quit' ? `중도 종료 (${r.endCandle}캔들)` : '끝까지',
      asset: formatWon(r.finalAsset),
    })),
  };
}

/** 메인(S-02) 최근 기록 요약. 기록이 없으면 null ("첫 판을 시작해 보세요") */
export interface MainSummary {
  /** "최근 기록 7판" */
  title: string;
  bestGrade: Grade;
  latest: Delta;
}

export function toMainSummary(parsed: ParsedRecords): MainSummary | null {
  const summary = summarizeRecords(parsed.records);
  if (!summary.latest || !summary.bestGrade) return null;
  return {
    title: `최근 기록 ${parsed.records.length}판`,
    bestGrade: summary.bestGrade,
    latest: deltaOf(summary.latest.finalAsset),
  };
}
