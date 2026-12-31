import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import ModalShell from './ModalShell';
import { Button } from './Button';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface YearMonthPickerModalProps {
  isOpen: boolean;
  initialYear: number;
  initialMonth: number;
  years: number[];
  months?: number[];
  onClose: () => void;
  onAfterClose?: () => void;
  onApply: (selection: { year: number; month: number }) => void;
}

function YearMonthPickerModal({
  isOpen,
  initialYear,
  initialMonth,
  years,
  months = Array.from({ length: 12 }, (_, i) => i + 1),
  onClose,
  onAfterClose,
  onApply,
}: YearMonthPickerModalProps) {
  const [draftYear, setDraftYear] = useState(initialYear);
  const [draftMonth, setDraftMonth] = useState(initialMonth);

  useEffect(() => {
    if (!isOpen) return;
    setDraftYear(initialYear);
    setDraftMonth(initialMonth);
  }, [isOpen, initialYear, initialMonth]);

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      sheetZIndexClassName="z-50"
      sheetBackdropClassName="bg-[#191F28]/38 backdrop-blur-[5px]"
      sheetPanelMaxWidthClassName="sm:max-w-sm"
      adjustForViewport
      pullToClose
    >
      <ModalShell.SheetHandle />
      <div className="flex items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">년월 선택</h3>
        <span className="rounded-[8px] bg-[#E8F3FF] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[#1B64DA]">
          {draftYear}년 {draftMonth}월
        </span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-3.5 overflow-y-auto p-5">
        <div>
          <div className="mb-2 px-1 text-[11.5px] font-semibold text-[#6B7684]">연도</div>
          <div className="h-52 overflow-y-auto rounded-[16px] bg-[#F7F8FA] p-1.5">
            {years.map((year) => (
              <motion.button
                key={year}
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={() => setDraftYear(year)}
                className={`mb-1 w-full rounded-[10px] px-3 py-2.5 text-[14px] tabular-nums transition-colors ${
                  draftYear === year
                    ? 'bg-[#3182F6] font-semibold text-white shadow-[0_2px_8px_-2px_rgba(49,130,246,0.45)]'
                    : 'text-[#4E5968] hover:bg-white'
                }`}
              >
                {year}년
              </motion.button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 px-1 text-[11.5px] font-semibold text-[#6B7684]">월</div>
          <div className="h-52 overflow-y-auto rounded-[16px] bg-[#F7F8FA] p-1.5">
            {months.map((month) => (
              <motion.button
                key={month}
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                onClick={() => setDraftMonth(month)}
                className={`mb-1 w-full rounded-[10px] px-3 py-2.5 text-[14px] tabular-nums transition-colors ${
                  draftMonth === month
                    ? 'bg-[#3182F6] font-semibold text-white shadow-[0_2px_8px_-2px_rgba(49,130,246,0.45)]'
                    : 'text-[#4E5968] hover:bg-white'
                }`}
              >
                {month}월
              </motion.button>
            ))}
          </div>
        </div>
      </div>
      <ModalShell.Footer className="px-5">
        <div className="flex gap-2.5">
          <Button variant="secondary" size="lg" onClick={onClose} className="flex-1">
            취소
          </Button>
          <Button
            variant="primary"
            size="lg"
            onClick={() => onApply({ year: draftYear, month: draftMonth })}
            className="flex-[1.5]"
          >
            이동하기
          </Button>
        </div>
      </ModalShell.Footer>
    </ModalShell>
  );
}

export default YearMonthPickerModal;
