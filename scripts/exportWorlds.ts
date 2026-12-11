// 가상 시세 내보내기 실행 (npm run export:worlds). 현실감 검증 리포트가 읽는다.
// 출력: <out>/ohlcv.f64, <out>/market.f64, <out>/worlds.json (설명서, 마지막에 씀)
// 예: npm run export:worlds -- --count 1000 --out ../coin-sim/data/interim/worlds

import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkStatsVersion } from '@/engine/loadStats';
import { exportWorld, manifestOf, toLittleEndian, type WorldSummary } from './worldExport';

const { values } = parseArgs({
  options: {
    stats: { type: 'string', default: 'data/stats/stats.json' },
    out: { type: 'string', default: '../coin-sim/data/interim/worlds' },
    count: { type: 'string', default: '1000' },
    first: { type: 'string', default: '1' },
  },
});

const count = Number(values.count);
const first = Number(values.first);
if (!Number.isInteger(count) || count < 1 || !Number.isInteger(first) || first < 0) {
  throw new Error('--count는 1 이상, --first는 0 이상의 정수여야 한다');
}

const stats = checkStatsVersion(JSON.parse(readFileSync(values.stats, 'utf8')));
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const manifestPath = join(out, 'worlds.json');
rmSync(manifestPath, { force: true }); // 중간에 끊기면 설명서가 없어 읽히지 않게

const started = performance.now();
const ohlcvFile = openSync(join(out, 'ohlcv.f64'), 'w');
const marketFile = openSync(join(out, 'market.f64'), 'w');
const summaries: WorldSummary[] = [];
let coinCount = 0;
try {
  for (let i = 0; i < count; i++) {
    const { summary, ohlcv, market } = exportWorld(stats, first + i);
    coinCount = summary.coins.length;
    writeSync(ohlcvFile, toLittleEndian(ohlcv));
    writeSync(marketFile, toLittleEndian(market));
    summaries.push(summary);
  }
} finally {
  closeSync(ohlcvFile);
  closeSync(marketFile);
}
writeFileSync(manifestPath, `${JSON.stringify(manifestOf(stats, coinCount, summaries))}\n`);

const seconds = (performance.now() - started) / 1000;
const retried = summaries.filter((s) => s.attempt > 0).length;
console.log(
  `세계 ${count}개 (시드 ${first}~${first + count - 1}), 다시 만든 판 ${retried}개, ${seconds.toFixed(1)}초 → ${out}`,
);
