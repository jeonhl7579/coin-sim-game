import { Outlet } from 'react-router';
import { MobileNotice } from '@/components/common/MobileNotice';
import { useIsMobile } from '@/store/device';

// 루트 라우트: 모바일 기기면 어느 주소든 S-01을 보여 준다 (F-34, D-98 ⑦)
export function RootLayout() {
  return useIsMobile() ? <MobileNotice /> : <Outlet />;
}
