import { motion } from 'motion/react';
import { EASE_OUT_EXPO } from './MotionPrimitives';

interface EmptyStateProps {
  message: string;
  submessage?: string;
}

export default function EmptyState({ message, submessage }: EmptyStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
      className="clarity-card flex items-center justify-center rounded-[24px] px-6 py-14"
    >
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-13 w-13 items-center justify-center rounded-[16px] bg-[#F2F4F6] text-[#8B95A1]">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        </div>
        <p className="text-[15px] font-semibold tracking-[-0.015em] text-[#191F28]">{message}</p>
        {submessage && <p className="mt-1.5 text-[13px] text-[#6B7684]">{submessage}</p>}
      </div>
    </motion.div>
  );
}
