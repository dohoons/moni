import { motion } from 'motion/react';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface RefreshFabProps {
  isRefreshing: boolean;
  isLoading?: boolean;
  onRefresh: () => void;
}

export default function RefreshFab({ isRefreshing, isLoading, onRefresh }: RefreshFabProps) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.9 }}
      transition={SPRING_SNAPPY}
      onClick={onRefresh}
      disabled={isRefreshing || isLoading}
      aria-label={isRefreshing ? '새로고침 중' : '새로고침'}
      className="safe-area-fab clarity-dock-surface fixed z-20 flex h-11 w-11 items-center justify-center rounded-full text-[#4E5968] transition-colors hover:text-[#191F28] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3182F6] disabled:cursor-not-allowed disabled:opacity-55"
    >
      <motion.svg
        animate={isRefreshing ? { rotate: 360 } : { rotate: 0 }}
        transition={isRefreshing ? { repeat: Infinity, duration: 0.85, ease: 'linear' } : { duration: 0.25 }}
        className="h-[18px] w-[18px]"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
        />
      </motion.svg>
    </motion.button>
  );
}
