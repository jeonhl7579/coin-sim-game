# Coin Sim (게임)

실제 거래소 시세에서 뽑은 통계로 가상 코인 10개와 600캔들 시세를 브라우저에서 시드 기반으로 생성하고,
혼자 매매하는 데스크톱 웹 게임이다. 서버·로그인·DB는 없다. 재미가 우선이고, 현실감은 개발용 검증 리포트로 증명한다.

- 기획·개발 문서는 이 저장소 밖, 상위 작업 폴더의 `../docs/`에 있다. 공통 작업 방식과 기준 문서 표는 `../CLAUDE.md`. 세부 규칙: `../docs/development/conventions.md`
- 통계(`data/stats/stats.json`, `tests/fixtures/stats.small.json`)는 비공개 데이터 저장소(`../coin-sim/`)가 만든다. 손으로 고치지 않고 그쪽에서 다시 만들어 복사한다.
- 이 저장소는 공개다. 이전 데이터 출처의 이름, 실제 코인 이름·티커, 원본 시세를 넣지 않는다. 지금 출처(Binance Vision)는 라이선스에 따라 밝힌다 (D-81, D-56, D-128).

## 기술 스택

React 19 + Vite 8 + TypeScript 6.0(strict), Zustand 5, React Router 8(데이터 라우터 `createBrowserRouter`), lightweight-charts, Vitest 5 + Testing Library + fast-check,
Node 24.22.3(`.nvmrc`) + npm, GitHub Actions, Vercel.
- TypeScript 7은 typescript-eslint가 지원할 때까지 쓰지 않는다 (D-36). lock은 `.nvmrc`의 Node에 포함된 npm으로만 만든다 (D-51).
- 결과·기록 화면 그래프는 라이브러리 없이 SVG로 그린다 (디자인 시스템 ResultGraph 명세).

## 명령어

처음 한 번:

```bash
nvm use && npm ci
```

```bash
npm run dev            # 개발 서버
npm run build          # 프로덕션 빌드 (타입 검사는 typecheck로 따로)
npm run preview        # 빌드 결과 미리보기
npm run lint           # ESLint (계층 import·재현성·반올림·localStorage 규칙 포함)
npm run typecheck      # tsc -p로 tsconfig 3개 검사 (src 전체, DOM 없는 engine·game·config, Node 파일)
npm run test           # Vitest (core: node, ui: jsdom)
npm run test:coverage  # 커버리지 (engine·game 라인 90%)
npm run bench          # 시세 생성·틱 처리 벤치마크
npm run export:worlds  # 검증 리포트용 가상 시세 내보내기 (기본 1,000판 → ../coin-sim/data/interim/worlds/)
npm run check:layout   # 화면 배치 점검: 빌드 결과를 로컬 Chrome으로 창 크기 6가지에서 열어 넘침·최대 너비 확인 (CI 밖, 먼저 build)
npm run format         # Prettier로 고치기
npm run format:check   # Prettier 검사 (CI)
```

작업을 마치기 전에 `lint`, `format:check`, `typecheck`, `test`를 실행해 통과시킨다. CI는 이것과 `test:coverage`, `build`, `npm audit`을 PR마다 검사한다.

## 구조와 모듈 경계

```
src/main.tsx, src/router.tsx   진입점, createBrowserRouter와 루트 errorElement
src/config/          템포·수수료·등급·이벤트 설정값 (engine·game이 함께 import)
src/engine/          통계 + 시드 → GameWorld 생성, feed, loadStats(). 순수 TS
src/game/            시계, 판(session.ts: 통계·세계 생성 감싸기, 틱 처리), 주문, 포트폴리오, 숫자 표시(format.ts), 이벤트 판정, 결과, 기록 형식(records.ts). 순수 TS
src/store/           Zustand gameStore 하나(game을 React에 연결, 타이머), recordsStorage.ts(localStorage)
src/components/      화면별 폴더(game/, result/, records/) + common/. 그리기와 입력
src/pages/           라우트당 1개(MainPage, PlayPage, ResultPage, RecordsPage). loader, useBlocker
src/styles/          디자인 토큰(tokens.css)과 컴포넌트 스타일(components.css)은 디자인 문서의 사본이라 직접 고치지 않는다 (D-94).
                     글꼴 선언(fonts.css)과 공용 기본 스타일(base.css)은 사본이 아니다. 화면 배치는 컴포넌트·페이지 옆 CSS Modules(*.module.css)
public/fonts/        Pretendard 부분 글꼴(woff2)과 OFL 라이선스
data/stats/          게임용 통계 JSON (데이터 저장소가 만듦)
docs/realism/        현실감 검증 리포트 사본 (데이터 저장소 npm run report:copy). 손으로 고치지 않는다. 게임 README에서 링크
scripts/             개발용 스크립트 (Node, tsx). 검증 리포트용 가상 시세 내보내기, 화면 배치 점검. 게임 번들에 들어가지 않고 engine 공개 함수만 쓴다
tests/               fixtures/(stats.small.json, 데이터 저장소가 만듦), setup.ts. 테스트 파일은 대상 파일 옆에 둔다
```

- 패턴은 MVVM을 참고한다: Model = `engine`·`game`, Repository = `loadStats()`·`recordsStorage.ts`, ViewModel = `store`, View = `components`·`pages`. 근거: decisions.md D-22.
- 값 import는 **바로 아래 계층만** 허용한다: `pages → components → store → game → engine → config`. `pages`는 `store`도 import할 수 있다. `config`는 `engine`과 `game`이 함께 import하고, `src`의 다른 것을 import하지 않는다.
- `import type`은 아래 방향이면 계층을 건너뛸 수 있다. 위 방향 import는 타입이어도 금지한다.
- 그래서 store는 engine을 직접 부르지 않는다. `loadStats()`와 세계 생성은 game이 감싸서 store에 제공하고, 화면에 필요한 설정값·표시용 금액은 store 훅이 넘긴다.
- `engine`과 `game`은 react, zustand, DOM·`window`·`document`를 쓰지 않는다.
- localStorage는 `store/recordsStorage.ts`에서만 쓴다. 기록 만들기와 형식 검증은 `game/records.ts`의 순수 함수로 한다.
- 다시 export만 하는 barrel 파일(`index.ts`)을 만들지 않는다.
- 가격 경로는 `engine`이 시드로 전부 미리 만든다. 플레이어의 선택은 가격을 바꾸지 않고 포트폴리오에만 영향을 준다.
- 이벤트 결정 시점과 그때의 가격(처음 발생한 코인은 충격 절반, 전파받는 코인은 반영 전)은 `engine`이 계산한다. `game`은 선택지를 띄울지만 판정한다.
- 가격은 `feed`로만 읽는다. 서버 WebSocket으로 바꿀 지점이므로 인터페이스를 넓히지 않는다.
- 규칙 로직은 `game`에 둔다. store와 컴포넌트에서 체결·수익을 계산하지 않는다.
- 통계 JSON은 `loadStats()` 한 곳에서만 동적 `import()`로 불러오고 `schemaVersion`을 검증한다.
- 게임 중 브라우저 뒤로 가기는 `useBlocker`로 막고 그만두기 확인 창(S-04b)을 띄운다.
- 미래를 대비한 추상화를 만들지 않는다. 섹터 흐름은 공식에 0으로 자리만 둔다.

## 반드시 지킬 규칙

- `src/engine`과 `src/game`에서 `Math.random`, `Date.now`를 쓰지 않는다. 난수는 `rng.ts`를 주입받고, 시간은 경과 시간을 인자로 받는다.
- 같은 시드와 통계면 같은 `GameWorld`가 나와야 한다. 같은 기기에서는 비트 단위로 같고, 기기가 다르면 `Math.exp`·`log`·`cos` 등의 끝자리 차이로 가격이 약 1e-14 비율로 다를 수 있다(이슈 #5). 그래서 엔진 테스트는 해시를 상수로 고정하지 않고 기준값 스냅샷(`src/engine/__snapshots__/`)을 쓴다. 이 결과를 바꾸는 변경은 `npx vitest -u`로 스냅샷을 갱신하고 그 이유를 PR에 적는다.
- 금액(현금, 묶인 현금, 수수료)은 원 단위 정수로 다루고, 수량은 소수 `number`로 둔다.
- 반올림은 `src/game/money.ts`에서만 한다. 수수료는 올리고, 매도해서 받는 금액은 내린다. `Math.round·floor·ceil·trunc`는 engine과 money.ts 밖에서 ESLint로 막는다.
- game은 `(이전 상태, 입력) → 새 상태`를 돌려주는 순수 함수로 만든다. store는 틱마다 `set`을 한 번만 한다.
- 차트는 `setData`를 처음 그릴 때와 코인을 바꿀 때만 쓴다. 틱마다 `series.update`만 호출하고, 값은 store의 구독 함수로 받는다(React 렌더링 없이).
- store는 store 훅 자체를 export하지 않고, 값 하나씩 반환하는 커스텀 훅(`useCoinPrice(id)`)과 `useGameActions()`만 export한다. 틱마다 게임 화면 전체가 다시 렌더링되게 하지 않는다.
- 상승은 빨강과 ▲, 하락은 파랑과 ▼로 함께 표시한다. 파랑을 강조색으로 쓰지 않는다.
- 색·간격·반경·그림자·모션·크기는 `src/styles/tokens.css`의 CSS 변수로만 쓴다. hex·rgb·px를 직접 쓰지 않는다.
- 뉴스와 저장된 기록은 텍스트로만 렌더링한다. `dangerouslySetInnerHTML`을 쓰지 않는다.
- localStorage 키에 버전을 붙인다(`coin-sim:records:v1`). 읽을 때 형식을 검증하고 깨진 항목은 건너뛴다.
- 기록에는 시드와 통계 `schemaVersion`을 함께 저장한다.
- 가상 코인 이름과 티커는 실제 코인과 겹치지 않게 한다. `stats.json`의 `realNames` 해시로 거른다 (data-spec 5장).

## 비밀 정보

- 게임(`src/`)은 비밀키 없이 동작한다. 이 저장소에는 비밀키가 없다.
- `VITE_` 접두어는 공개해도 되는 값에만 쓴다. 번들에 그대로 들어간다.
- `.env`를 읽거나 출력하지 않는다. 키를 코드, 로그, 테스트에 하드코딩하지 않는다.
- 키가 유출되면 커밋 삭제보다 키 폐기·재발급을 먼저 하라고 알린다.

## 테스트

- `engine`과 `game`의 로직을 바꾸면 테스트를 함께 작성하거나 고친다. 라인 커버리지 90% 이상을 유지한다 **[임시값]**.
- 테스트는 `data/stats`가 아니라 `tests/fixtures/`의 고정 통계를 쓴다.
- 현금 ≥ 0, 묶인 현금 = 대기 중인 지정가 매수 금액 합, 보유량 ≥ 0, 금액은 정수를 fast-check 불변식으로 검사한다.
- UI는 Testing Library로 핵심 상호작용만 테스트한다. E2E는 쓰지 않는다 (D-122). 화면 배치(창 크기별 넘침, 최대 너비)를 바꾸면 `npm run build && npm run check:layout`으로 로컬에서 확인한다.
- 반드시 테스트할 경우의 목록과 성능 기준: conventions.md 7장 "테스트", 8장 "성능".

## Git

- 브랜치: `main`(프로덕션) ← `qa`(통합·플레이테스트) ← `dev/feat/*`, `dev/fix/*`, `dev/hotfix/*`.
- `dev`라는 이름의 브랜치를 만들지 않는다. `dev/...` 브랜치와 충돌한다.
- `main`과 `qa`에 직접 push하지 않는다. PR과 CI 통과 후에만 병합한다.
- 작업 브랜치 → `qa`는 squash 병합, `qa` → `main`은 merge commit으로 병합하고 `v0.x` 태그를 붙인다.
- 커밋은 Conventional Commits 형식으로 쓴다. 타입·범위는 영어, 내용은 한국어. 예: `feat(engine): 상태 전환 확률 적용`.
- 사용자가 요청하기 전에는 커밋·push·PR을 하지 않는다.

## 하지 않는 것

- MVP 이후 기능(F-21, F-22, F-24, F-25, F-33)을 구현하지 않는다.
- 현실감 검증 화면을 게임 안에 넣지 않는다. 검증은 데이터 저장소의 리포트(사본 `docs/realism/`)와 README로만 한다.
- 실제 뉴스 기사, 실제 코인 이름·티커를 게임에 쓰지 않는다.
- 공매도, 레버리지, 섹터 이벤트를 넣지 않는다.
