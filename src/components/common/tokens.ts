// 토큰 CSS 변수 읽기. 연출 시간 같은 값을 JS에 다시 적지 않고 tokens.css에서 읽는다 (D-94).

/** 시간 토큰(`600ms`, `0.4s`)을 ms로. 읽지 못하면 0 (연출 없이 바로 진행) */
export function readDurationMs(name: `--${string}`): number {
  const text = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const value = Number.parseFloat(text);
  if (!Number.isFinite(value)) return 0;
  return text.endsWith('ms') ? value : text.endsWith('s') ? value * 1000 : value;
}

/** 색 등 토큰 값 그대로 (차트 라이브러리처럼 CSS 변수를 직접 못 쓰는 곳에 넘길 때). 없으면 '' */
export function readToken(name: `--${string}`): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
