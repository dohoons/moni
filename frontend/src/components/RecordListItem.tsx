import { motion } from 'motion/react';
import type { Record as TransactionRecord } from './DetailEntry';
import { getCategoryIcon, getCategoryMeta } from '../lib/categoryMeta';
import { SPRING_SNAPPY } from './MotionPrimitives';

type ListRecord = TransactionRecord & { _isSaving?: boolean };

interface RecordListItemProps {
  record: ListRecord;
  onClick: (record: ListRecord) => void;
  dataRecordId?: string;
  variant?: 'home' | 'archive';
  isGrouped?: boolean;
}

function RecordListItem({
  record,
  onClick,
  dataRecordId,
  variant = 'archive',
  isGrouped = true,
}: RecordListItemProps) {
  const isSaving = Boolean(record._isSaving);
  const isIncome = record.amount > 0;
  const detailNote = !isIncome ? (record.note?.trim() || '') : '';
  const hasMemo = Boolean(record.memo?.trim());
  const displayMemo = !hasMemo && record.category === '식비'
    ? '식비'
    : (record.memo || record.category || '내역 없음');

  const categoryLabel = record.category || (isIncome ? '수입' : '기타');
  const categoryMeta = getCategoryMeta(categoryLabel);

  const amountColorClass = isSaving && variant === 'home'
    ? 'text-[#8B95A1]'
    : isIncome
      ? 'text-[#03B26C]'
      : 'text-[#191F28]';

  return (
    <motion.div
      layout="position"
      whileTap={isSaving ? undefined : { scale: 0.985, backgroundColor: 'rgba(25, 31, 40, 0.035)' }}
      transition={SPRING_SNAPPY}
      data-record-id={dataRecordId}
      onClick={() => !isSaving && onClick(record)}
      role="button"
      tabIndex={isSaving ? -1 : 0}
      onKeyDown={(e) => {
        if (!isSaving && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick(record);
        }
      }}
      className={`group flex items-center justify-between gap-3 px-4 py-3.5 transition-colors focus:outline-none focus-visible:bg-[#F2F4F6] ${
        isGrouped
          ? ''
          : 'clarity-card rounded-[20px]'
      } ${isSaving ? 'cursor-default opacity-65' : 'cursor-pointer hover:bg-[#F7F8FA]'}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        {/* Category Squircle Icon */}
        <div
          className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] transition-transform duration-150 group-hover:scale-[1.03]"
          style={{ backgroundColor: categoryMeta.softBg }}
          aria-hidden="true"
        >
          {isSaving ? (
            <span className="block h-4 w-4 animate-spin rounded-full border-2 border-[#3182F6] border-t-transparent" />
          ) : (
            getCategoryIcon(categoryLabel, categoryMeta.color, 'h-[19px] w-[19px]')
          )}
        </div>

        {/* Title & Metadata */}
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[15px] font-semibold tracking-[-0.015em] ${
              isSaving ? 'text-[#8B95A1]' : 'text-[#191F28]'
            }`}
          >
            {displayMemo}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[#6B7684]">
            {record.category && (
              <span className="font-medium" style={{ color: categoryMeta.inkColor }}>
                {record.category}
              </span>
            )}
            {record.category && record.method && (
              <span className="text-[#D1D6DB]" aria-hidden="true">·</span>
            )}
            {record.method && (
              <span className="text-[#8B95A1]">{record.method}</span>
            )}
          </div>
          {detailNote && (
            <p className="mt-0.5 truncate text-[12px] text-[#6B7684]">
              {detailNote}
            </p>
          )}
        </div>
      </div>

      {/* Tabular Amount */}
      <div className={`shrink-0 text-right text-[15.5px] font-bold tracking-[-0.02em] tabular-nums ${amountColorClass}`}>
        {isIncome ? '+' : ''}
        {Math.abs(record.amount).toLocaleString()}
        <span className="ml-0.5 text-[13px] font-semibold opacity-75">원</span>
      </div>
    </motion.div>
  );
}

export default RecordListItem;
