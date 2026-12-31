import { useLocation, useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { SPRING_SNAPPY } from './MotionPrimitives';

const NAV_ITEMS = [
  {
    path: '/',
    label: '홈',
    icon: (active: boolean) => (
      <svg className="h-[20px] w-[20px]" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'} stroke="currentColor" aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={active ? 1.7 : 1.9}
          d="M3.75 10.75 12 4l8.25 6.75V19a1.75 1.75 0 0 1-1.75 1.75h-4.25v-5.25a1.25 1.25 0 0 0-1.25-1.25h-2a1.25 1.25 0 0 0-1.25 1.25v5.25H5.5A1.75 1.75 0 0 1 3.75 19v-8.25Z"
        />
      </svg>
    ),
  },
  {
    path: '/archive',
    label: '월별',
    icon: (active: boolean) => (
      <svg className="h-[20px] w-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="3.75" y="5.25" width="16.5" height="15" rx="2.75" strokeWidth={active ? 2.1 : 1.85} fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.12 : 0} />
        <path strokeLinecap="round" strokeWidth={active ? 2.1 : 1.85} d="M8 3.25v3.5M16 3.25v3.5M3.75 10.25h16.5" />
        {active && <circle cx="12" cy="15" r="1.65" fill="currentColor" stroke="none" />}
      </svg>
    ),
  },
  {
    path: '/stats',
    label: '통계',
    icon: (active: boolean) => (
      <svg className="h-[20px] w-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={active ? 2.1 : 1.85}
          d="M5 19.5V13a1 1 0 0 1 1-1h2.25a1 1 0 0 1 1 1v6.5m2.75 0V9a1 1 0 0 1 1-1h2.25a1 1 0 0 1 1 1v10.5"
        />
        <rect x="16.5" y="4.75" width="3.5" height="14.75" rx="1" strokeWidth={active ? 2.1 : 1.85} fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.22 : 0} />
        <path strokeLinecap="round" strokeWidth={active ? 2.1 : 1.85} d="M3.5 19.5h17" />
      </svg>
    ),
  },
  {
    path: '/search',
    label: '검색',
    icon: (active: boolean) => (
      <svg className="h-[20px] w-[20px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <circle cx="11" cy="11" r="6.75" strokeWidth={active ? 2.2 : 1.85} fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.12 : 0} />
        <path strokeLinecap="round" strokeWidth={active ? 2.2 : 1.85} d="m20 20-4.15-4.15" />
      </svg>
    ),
  },
] as const;

export default function BottomDock() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <>
      {/* Clean cool-mist gradient scrim over Home Indicator safe area */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20"
        style={{
          height: 'calc(5rem + var(--sab))',
          background:
            'linear-gradient(to top, rgba(242, 244, 246, 0.96) 28%, rgba(242, 244, 246, 0.72) 64%, rgba(242, 244, 246, 0) 100%)',
        }}
      />

      <nav
        aria-label="주요 메뉴"
        className="safe-area-dock pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4"
      >
        <div className="clarity-dock-surface pointer-events-auto grid w-full max-w-[332px] grid-cols-4 items-center rounded-[24px] p-1.5">
          {NAV_ITEMS.map((item) => {
            const isActive = item.path === '/' ? pathname === '/' : pathname.startsWith(item.path);
            return (
              <motion.button
                key={item.path}
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={SPRING_SNAPPY}
                onClick={() => {
                  if (!isActive) navigate(item.path);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-[18px] text-[11px] font-semibold tracking-[-0.01em] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3182F6] ${
                  isActive ? 'text-[#3182F6]' : 'text-[#6B7684] hover:text-[#191F28]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="clarity-dock-active-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-[18px] bg-[#EBF4FF]"
                  />
                )}
                <span className="relative z-10 flex items-center justify-center">
                  {item.icon(isActive)}
                </span>
                <span className="relative z-10 leading-none">{item.label}</span>
              </motion.button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
