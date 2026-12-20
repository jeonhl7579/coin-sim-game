import { useLoaderData } from 'react-router';
import { RecordsScreen } from '@/components/records/RecordsScreen';
import type { ParsedRecords } from '@/game/records';
import { readRecords } from '@/store/recordsStorage';

// /records (S-06): loader가 저장소에서 기록을 읽는다 (conventions 3장)

export function recordsLoader(): ParsedRecords {
  return readRecords();
}

const NONE: ParsedRecords = { records: [], broken: 0 };

export function RecordsPage() {
  const parsed = useLoaderData<ParsedRecords | undefined>() ?? NONE;
  return <RecordsScreen parsed={parsed} />;
}
