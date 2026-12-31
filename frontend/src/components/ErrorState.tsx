import { motion } from 'motion/react';
import { Button } from './Button';
import { EASE_OUT_EXPO } from './MotionPrimitives';

interface ErrorStateProps {
  message?: string;
  onRetry: () => void;
}

export default function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
      className="clarity-card flex items-center justify-center rounded-[24px] px-6 py-12"
    >
      <div className="text-center">
        <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-[15px] bg-[#FFEBEE] text-[#F04452]">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <p className="text-[15px] font-semibold text-[#191F28]">기록을 불러오지 못했어요</p>
        {message && <p className="mt-1 text-[12.5px] text-[#6B7684]">{message}</p>}
        <Button variant="primary" size="md" onClick={onRetry} className="mt-5">
          다시 시도
        </Button>
      </div>
    </motion.div>
  );
}
