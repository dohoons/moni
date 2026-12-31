import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { WEEKDAYS } from '../constants';
import { getTodayDate, isValidDateString } from '../lib/date';
import ModalShell from './ModalShell';
import { Button, IconButton } from './Button';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface DatePickerModalProps {
  isOpen: boolean;
  value: string;
  onClose: () => void;
  onAfterClose?: () => void;
  onSelect: (date: string) => void;
}

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);
const TOTAL_CALENDAR_CELLS = 42;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDateString(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function parseYearMonth(dateString: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})/.exec(dateString);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;

  return { year, month };
}

function resolveInitialYearMonth(value: string, today: string): { year: number; month: number } {
  if (isValidDateString(value)) {
    const parsed = parseYearMonth(value);
    if (parsed) return parsed;
  }

  const partial = parseYearMonth(value);
  if (partial) return partial;

  return parseYearMonth(today) ?? { year: new Date().getFullYear(), month: new Date().getMonth() + 1 };
}

function DatePickerModal({
  isOpen,
  value,
  onClose,
  onAfterClose,
  onSelect,
}: DatePickerModalProps) {
  const today = useMemo(() => getTodayDate(), []);
  const todayYearMonth = useMemo(
    () => parseYearMonth(today) ?? { year: new Date().getFullYear(), month: new Date().getMonth() + 1 },
    [today]
  );
  const selectedDate = isValidDateString(value) ? value : null;

  const [view, setView] = useState(() => resolveInitialYearMonth(value, today));
  const [isYearMonthMode, setIsYearMonthMode] = useState(false);

  const years = useMemo(() => {
    const maxYear = Math.max(todayYearMonth.year + 2, view.year + 2);
    const minYear = Math.min(todayYearMonth.year - 10, view.year - 5);
    return Array.from({ length: maxYear - minYear + 1 }, (_, index) => maxYear - index);
  }, [todayYearMonth.year, view.year]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(view.year, view.month - 1, 1).getDay();
    const daysInMonth = new Date(view.year, view.month, 0).getDate();

    return Array.from({ length: TOTAL_CALENDAR_CELLS }, (_, index) => {
      const dayNumber = index - firstDayOfWeek + 1;
      if (dayNumber < 1 || dayNumber > daysInMonth) {
        return null;
      }

      const dateString = formatDateString(view.year, view.month, dayNumber);
      const dayOfWeek = index % 7;

      return {
        day: dayNumber,
        dateString,
        dayOfWeek,
        isSelected: selectedDate === dateString,
        isToday: today === dateString,
      };
    });
  }, [selectedDate, today, view.month, view.year]);

  const handlePrevMonth = () => {
    setView((prev) =>
      prev.month === 1
        ? { year: prev.year - 1, month: 12 }
        : { year: prev.year, month: prev.month - 1 }
    );
  };

  const handleNextMonth = () => {
    setView((prev) =>
      prev.month === 12
        ? { year: prev.year + 1, month: 1 }
        : { year: prev.year, month: prev.month + 1 }
    );
  };

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      sheetZIndexClassName="z-[70]"
      sheetBackdropClassName="bg-[#191F28]/40 backdrop-blur-[5px]"
      sheetPanelMaxWidthClassName="sm:max-w-sm"
      pullToClose
    >
      <ModalShell.SheetHandle />
      <div className="flex items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">날짜 선택</h3>
        <Button variant="weak-primary" size="xs" onClick={() => onSelect(today)}>
          오늘
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
        <div className="mb-4 flex items-center justify-between">
          <IconButton variant="tonal" size="sm" onClick={handlePrevMonth} aria-label="이전 달">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
            </svg>
          </IconButton>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsYearMonthMode((prev) => !prev)}
            aria-expanded={isYearMonthMode}
            className="text-[16px] font-bold tracking-[-0.02em] tabular-nums text-[#191F28]"
            rightIcon={
              <svg
                className={`h-4 w-4 text-[#8B95A1] transition-transform duration-200 ${isYearMonthMode ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="m6 9 6 6 6-6" />
              </svg>
            }
          >
            {view.year}년 {view.month}월
          </Button>

          <IconButton variant="tonal" size="sm" onClick={handleNextMonth} aria-label="다음 달">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 5l7 7-7 7" />
            </svg>
          </IconButton>
        </div>

        {isYearMonthMode ? (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="mb-2 px-1 text-[11.5px] font-semibold text-[#6B7684]">연도</div>
              <div className="h-[244px] overflow-y-auto rounded-[16px] bg-[#F7F8FA] p-1.5">
                {years.map((year) => (
                  <button
                    key={year}
                    type="button"
                    onClick={() => setView((prev) => ({ ...prev, year }))}
                    className={`mb-1 w-full rounded-[10px] px-3 py-2 text-[14px] tabular-nums transition-colors ${
                      view.year === year
                        ? 'bg-[#3182F6] font-semibold text-white'
                        : 'text-[#4E5968] hover:bg-white'
                    }`}
                  >
                    {year}년
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 px-1 text-[11.5px] font-semibold text-[#6B7684]">월</div>
              <div className="h-[244px] overflow-y-auto rounded-[16px] bg-[#F7F8FA] p-1.5">
                {MONTHS.map((month) => (
                  <button
                    key={month}
                    type="button"
                    onClick={() => {
                      setView((prev) => ({ ...prev, month }));
                      setIsYearMonthMode(false);
                    }}
                    className={`mb-1 w-full rounded-[10px] px-3 py-2 text-[14px] tabular-nums transition-colors ${
                      view.month === month
                        ? 'bg-[#3182F6] font-semibold text-white'
                        : 'text-[#4E5968] hover:bg-white'
                    }`}
                  >
                    {month}월
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-2 grid grid-cols-7 text-center text-[11.5px] font-semibold">
              {WEEKDAYS.map((weekday, index) => (
                <div
                  key={weekday}
                  className={`py-1 ${
                    index === 0 ? 'text-[#F04452]' : index === 6 ? 'text-[#3182F6]' : 'text-[#8B95A1]'
                  }`}
                >
                  {weekday}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-y-1.5">
              {calendarCells.map((cell, index) => {
                if (!cell) {
                  return <div key={`empty-${index}`} className="h-10" aria-hidden="true" />;
                }

                const dayColorClass = cell.isSelected
                  ? 'bg-[#3182F6] font-bold text-white shadow-[0_4px_12px_-3px_rgba(49,130,246,0.5)]'
                  : cell.isToday
                    ? 'bg-[#E8F3FF] font-bold text-[#1B64DA] hover:bg-[#D6E9FF]'
                    : cell.dayOfWeek === 0
                      ? 'text-[#F04452] hover:bg-[#F2F4F6]'
                      : cell.dayOfWeek === 6
                        ? 'text-[#3182F6] hover:bg-[#F2F4F6]'
                        : 'text-[#191F28] hover:bg-[#F2F4F6]';

                return (
                  <div key={cell.dateString} className="flex items-center justify-center">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => onSelect(cell.dateString)}
                      aria-label={`${view.year}년 ${view.month}월 ${cell.day}일`}
                      aria-pressed={cell.isSelected}
                      aria-current={cell.isToday ? 'date' : undefined}
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-[14px] tabular-nums transition-colors ${dayColorClass}`}
                    >
                      {cell.day}
                    </motion.button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ModalShell.Footer className="px-5">
        <Button variant="secondary" size="lg" fullWidth onClick={onClose}>
          닫기
        </Button>
      </ModalShell.Footer>
    </ModalShell>
  );
}

export default DatePickerModal;
