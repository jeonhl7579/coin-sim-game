// 게임 로고 (D-134): 굵은 반원과 가는 호 둘로 된 C. 큰 크기용 모양이다(파비콘은 public/favicon.svg의 작은 크기용).
// 선 색은 currentColor라 쓰는 곳의 CSS에서 color로 정한다(보통 강조색 토큰). 꾸밈 그림이라 화면 읽기에서 뺀다

interface LogoProps {
  className?: string;
}

export function Logo({ className }: LogoProps) {
  return (
    <svg className={className} viewBox="2.2 8 80 80" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor">
        <path d="M52.9 20.4A28 28 0 1 0 52.9 75.6" strokeWidth={18} />
        <path d="M51 20.2A28 28 0 0 1 70.9 31.9M51 75.8A28 28 0 0 0 70.9 64.1" strokeWidth={6} />
      </g>
    </svg>
  );
}
