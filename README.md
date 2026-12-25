# Coin Sim

가상 코인 10개를 혼자 사고파는 데스크톱 웹 게임입니다.

**플레이:** https://coin-sim-jade.vercel.app (데스크톱 브라우저, 창 1280×600 이상)

- 시세는 실제 암호화폐 시장의 1시간 캔들을 가공해 만든 통계(변동성, 상승·하락·횡보 흐름, 급등락과 전파, 폭락과 회복)로 매 게임 새로 생성합니다. 같은 시드면 같은 시장이 나옵니다.
- 코인 이름과 뉴스는 모두 가상입니다. 실제 코인 이름·티커와 겹치지 않게 거릅니다.
- 서버·로그인 없이 브라우저에서만 동작하고, 기록은 브라우저(localStorage)에 저장됩니다.

## 플레이 방법

- 한 판은 게임 안 25일(캔들 600개)이에요. 1배속 30분, 3배속 10분.
- 시작 자금 1,000만 원, 수수료 0.05%. 시장가·지정가로 사고팔고, 판이 끝날 때 수익률로 등급(S~D)을 받아요.
- 뉴스 이벤트가 뜨면 게임이 멈추고 대응을 골라요.
- 기록은 이 브라우저에 최근 50판까지 남아요.

> 이 게임은 가상 데이터로 만든 시뮬레이션이며, 투자를 권유하지 않아요.

## 실행

Node 24([.nvmrc](.nvmrc))가 필요합니다.

```bash
nvm use
npm ci
npm run dev
```

| 명령 | 내용 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm run build` | 프로덕션 빌드 |
| `npm run test` | 테스트 |
| `npm run lint` / `npm run typecheck` | 정적 검사 |
| `npm run export:worlds` | 현실감 검증용 가상 시세 내보내기 (개발용) |
| `npm run check:layout` | 화면 배치 점검: 빌드 결과를 로컬 Chrome으로 창 크기 6가지에서 열어 넘침·최대 너비 확인 (먼저 `build`, 개발용) |

## 기술 스택

React 19, Vite, TypeScript(strict), Zustand, React Router, lightweight-charts, Vitest. 배포는 Vercel.

## 데이터

`data/stats/stats.json`은 원본 시세가 아니라 가공한 통계만 담습니다. 분포는 분위수로, 가격 흐름은 코인·시점 정보 없이 표준화한 36시간 조각으로만 들어 있습니다. 실제 코인 이름은 해시값으로만 들어 있습니다.

시세 통계는 [Binance Vision](https://data.binance.vision/)의 현물 USDT 마켓 1시간 캔들 과거 데이터(2017-08 ~ 2026-11)를 가공해 만들었습니다. 통계 파일(`data/stats/stats.json`)과 현실감 검증 리포트(`docs/realism/`)는 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ko)을 따릅니다. 게임 코드에는 적용하지 않습니다. 자세한 내용은 [data/stats/NOTICE.md](data/stats/NOTICE.md)에 있습니다. Binance는 이 게임을 만들거나 보증하지 않았습니다.

## 현실감 검증

가상 시세가 실제 시장과 얼마나 닮았는지 같은 지표로 비교했습니다. 실제 쪽은 Binance Vision 현물 USDT 마켓의 2017-08 ~ 2026-11 1시간 캔들(코인 572개)을 600시간 구간 135개로 나눈 값, 가상 쪽은 게임 엔진으로 만든 1,000판입니다. 게임 화면에는 들어가지 않는 개발용 검증이고, 실제 쪽 수치는 성격 그룹(대장·대형·중형·소형·밈) 단위로만 싣습니다.

| 지표 | 결과 |
|---|---|
| 1시간 변동성, 최대 낙폭, 캔들 꼬리 | 4개 그룹 모두 실제 범위(p25~p75) 안 |
| 변동성 군집, 수익률 자기상관 | 실제 범위 안 (실제 시세의 특징을 따름) |
| 시장 상태 비율, 시장 지수 변동성·낙폭 | 실제 범위 안 |
| 급등락 횟수, 수익률 분포의 꼬리 두께 | 실제보다 많음: 한 판에 뉴스 이벤트를 6~10번 넣는 게임 설계 |
| 코인 간 상관 | 실제보다 낮음 (섹터·테마 같은 공통 흐름을 넣지 않음) |

처음에는 모든 판이 평균 수준으로 활발해서 변동성이 실제보다 높고 조용한 판이 없었습니다. 판마다 "시장 분위기" 배율을 실제 분포에서 뽑도록 엔진을 고쳐 46개 비교 중 통과가 23개에서 30개로 늘었습니다.

![1시간 변동성 분포](docs/realism/volatility.png)

![최대 낙폭 분포](docs/realism/drawdown.png)

![600시간당 큰 움직임 횟수](docs/realism/moves.png)

판정 기준, 전체 비교표, 그래프 5장은 [상세 리포트](docs/realism/README.md)에 있습니다.

## 사용한 글꼴과 라이브러리

- [Pretendard](https://github.com/orioncactus/pretendard): SIL Open Font License 1.1. 상용 한글 2,350자 부분 글꼴을 씁니다 ([라이선스](public/fonts/Pretendard-LICENSE.txt)).
- [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/): Apache License 2.0. Copyright (c) 2025 TradingView, Inc. https://www.tradingview.com/
