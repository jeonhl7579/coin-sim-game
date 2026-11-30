// 통계 JSON 불러오기 (Repository, D-05·D-22). 동적 import()는 이 파일에서만 쓴다 (ESLint, conventions 2장).
// 검사는 schemaVersion만 한다. 우리가 만들고 가공 기준으로 검사한 파일이라 구조는 타입과 fixture로 지킨다 (D-80).
// 불러오기에 실패하면 import()가 던진 오류를 그대로 넘긴다. S-03이 안내하고 [다시 시도]는 새로고침 (D-06).

import { SCHEMA_VERSION, type StatsFile } from './statsSchema';

/** schemaVersion이 엔진이 기대하는 값과 같은지 확인한다. 다르면 오류 */
export function checkStatsVersion(data: unknown): StatsFile {
  const version =
    typeof data === 'object' && data !== null && 'schemaVersion' in data
      ? data.schemaVersion
      : undefined;
  if (version !== SCHEMA_VERSION) {
    throw new Error(
      `통계 스키마 버전이 맞지 않는다: 기대 ${SCHEMA_VERSION}, 받음 ${String(version)}`,
    );
  }
  return data as StatsFile;
}

/** 게임용 통계를 불러온다 (data/stats/stats.json, 별도 청크) */
export async function loadStats(): Promise<StatsFile> {
  const module: { default: unknown } = await import('../../data/stats/stats.json');
  return checkStatsVersion(module.default);
}
