import { motion } from 'motion/react';
import { useSync } from '../hooks/useSync';
import { Button } from './Button';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface SyncIndicatorProps {
  onRecordsUpdated?: () => void;
  onQueueOpen?: () => void;
}

function SyncIndicator({ onRecordsUpdated, onQueueOpen }: SyncIndicatorProps) {
  const { isOnline, pendingCount, isSyncing, syncNow } = useSync();

  const handleSync = async () => {
    await syncNow();
    onRecordsUpdated?.();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      whileTap={{ scale: 0.988 }}
      transition={SPRING_SNAPPY}
      onClick={() => onQueueOpen?.()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onQueueOpen?.();
        }
      }}
      className={`mb-4 flex cursor-pointer items-center justify-between gap-3 rounded-[20px] px-4 py-3.5 transition-colors ${
        isOnline
          ? 'bg-[#E8FAF2]'
          : 'bg-[#FFF3E6]'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
          <span
            className={`block h-2.5 w-2.5 rounded-full ${
              isOnline ? 'bg-[#03B26C]' : 'bg-[#EB7B18]'
            }`}
          />
          {isOnline && (
            <span className="animate-soft-ring absolute inset-0 rounded-full bg-[#03B26C]" />
          )}
        </div>
        <div className="flex flex-col">
          <span
            className={`text-[13.5px] font-semibold tracking-[-0.01em] ${
              isOnline ? 'text-[#027A48]' : 'text-[#A65307]'
            }`}
          >
            {isOnline ? '동기화 대기 항목 있음' : '오프라인 모드'}
          </span>
          {pendingCount > 0 && (
            <span className={`text-[12px] tabular-nums ${isOnline ? 'text-[#02985C]' : 'text-[#C25E0A]'}`}>
              {pendingCount}건의 기록이 서버 반영을 기다리고 있어요 · 탭하여 확인
            </span>
          )}
        </div>
      </div>

      {pendingCount > 0 && (
        <Button
          variant="primary"
          size="sm"
          loading={isSyncing}
          disabled={isSyncing || !isOnline}
          onClick={(e) => {
            e.stopPropagation();
            void handleSync();
          }}
        >
          {isSyncing ? '동기화 중' : '지금 동기화'}
        </Button>
      )}
    </motion.div>
  );
}

export default SyncIndicator;
