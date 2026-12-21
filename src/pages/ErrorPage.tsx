import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import styles from './ErrorPage.module.css';

// 루트 errorElement (D-34). 없는 주소(404)와 그 밖의 오류를 나눠 안내한다. 문구: SCREENS 4장 (D-127)
export function ErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main className={styles.screen}>
      <div className={styles.column}>
        <h1 className={`title-lg ${styles.title}`}>
          {notFound ? '페이지를 찾을 수 없어요' : '문제가 생겼어요'}
        </h1>
        <p className={`body ${styles.text}`}>
          {notFound
            ? '주소가 바뀌었거나 없는 페이지예요. 메인에서 다시 시작해 주세요.'
            : '화면을 그리다 예상하지 못한 오류가 났어요. 메인으로 돌아가 다시 시작해 주세요. 진행 중이던 판은 이어 할 수 없어요.'}
        </p>
        <Link to="/" className={`cs-btn cs-btn--primary cs-btn--block body-strong ${styles.link}`}>
          메인으로
        </Link>
      </div>
    </main>
  );
}
