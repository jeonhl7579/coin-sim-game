import { useMemo } from 'react';
import { Link, useLoaderData, useLocation, useParams, type LoaderFunctionArgs } from 'react-router';
import { ResultScreen } from '@/components/result/ResultScreen';
import type { GameRecord } from '@/game/records';
import { useLatestResult } from '@/store/gameStore';
import { readRecord } from '@/store/recordsStorage';
import { toResultView } from '@/store/resultView';
import styles from './ResultPage.module.css';

// /result/:recordId (S-05, conventions 3장, D-114 ⑨).
// - 방금 끝난 판: 게임이 저장한 기록 id(저장에 실패하면 latest)로 { fresh: true } 상태와 함께 replace 이동한다.
//   store의 결과와 id가 같으면 연출과 함께 보인다
// - 그 밖(새로고침, 기록 목록에서 들어옴, 뒤로·앞으로): loader가 저장소에서 읽은 지난 기록. 연출 없이 [목록으로]
// - 둘 다 없으면 "보여 줄 결과가 없어요" (D-104의 임시 문구 그대로)

interface LoaderData {
  record: GameRecord | null;
}

/** 지난 기록을 저장소에서 읽는다 (conventions 3장: 지난 결과는 loader가 recordsStorage로) */
export function resultLoader({ params }: LoaderFunctionArgs): LoaderData {
  const id = params.recordId;
  return { record: id && id !== 'latest' ? readRecord(id) : null };
}

/** 게임에서 결과로 올 때 넘기는 이동 상태 */
export interface ResultNavigationState {
  fresh: true;
}

export function ResultPage() {
  const { recordId } = useParams();
  const loaded = useLoaderData<LoaderData | undefined>();
  const latest = useLatestResult();
  const location = useLocation();
  const fresh =
    latest !== null &&
    (location.state as Partial<ResultNavigationState> | null)?.fresh === true &&
    (recordId === 'latest' || recordId === latest.record.id)
      ? latest
      : null;
  const record = fresh?.record ?? loaded?.record ?? null;
  const view = useMemo(() => (record ? toResultView(record) : null), [record]);

  if (view) {
    return (
      <ResultScreen
        key={view.id}
        view={view}
        mode={fresh ? 'new' : 'past'}
        saved={fresh ? fresh.saved : true}
      />
    );
  }
  return (
    <main className={styles.screen}>
      <div className={styles.column}>
        <h1 className={`title-lg ${styles.title}`}>보여 줄 결과가 없어요</h1>
        <Link to="/" className={`cs-btn cs-btn--primary cs-btn--block body-strong ${styles.link}`}>
          메인
        </Link>
      </div>
    </main>
  );
}
