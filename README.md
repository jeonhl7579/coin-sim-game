# Coin Sim

가상 코인 10개를 혼자 사고파는 데스크톱 웹 게임입니다.

- 시세는 실제 암호화폐 시장의 1시간 캔들을 가공해 만든 통계(변동성, 상승·하락·횡보 흐름, 급등락과 전파, 폭락과 회복)로 매 게임 새로 생성합니다. 같은 시드면 같은 시장이 나옵니다.
- 코인 이름과 뉴스는 모두 가상입니다. 실제 코인 이름·티커와 겹치지 않게 거릅니다.
- 서버·로그인 없이 브라우저에서만 동작하고, 기록은 브라우저(localStorage)에 저장됩니다.

> 개발 중입니다. 지금은 화면 뼈대만 있고, 시세 생성 엔진부터 차례로 만들고 있습니다.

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

## 기술 스택

React 19, Vite, TypeScript(strict), Zustand, React Router, lightweight-charts, Vitest. 배포는 Vercel.

## 데이터

`data/stats/stats.json`은 원본 시세가 아니라 가공한 통계만 담습니다. 분포는 분위수로, 가격 흐름은 코인·시점 정보 없이 표준화한 36시간 조각으로만 들어 있습니다. 실제 코인 이름은 해시값으로만 들어 있습니다.
