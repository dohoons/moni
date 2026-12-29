import { useMemo, useState } from 'react';
import { WEEKDAYS } from '../constants';
import { getTodayDate, isValidDateString } from '../lib/date';
import ModalShell from './ModalShell';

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
      sheetBackdropClassName="bg-black/45"
      sheetPanelMaxWidthClassName="sm:max-w-sm"
      sheetPanelMaxHeightClassName="max-h-[85dvh]"
      pullToClose
    >
      <ModalShell.SheetHandle className="px-5" />
      <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
        <h3 className="text-base font-semibold text-gray-900">날짜 선택</h3>
        <button
          type="button"
          onClick={() => onSelect(today)}
          className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus:ring-offset-2"
        >
          오늘
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="이전 달"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-700 transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setIsYearMonthMode((prev) => !prev)}
            aria-expanded={isYearMonthMode}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-base font-semibold text-gray-900 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <span>
              {view.year}년 {view.month}월
            </span>
            <span
              aria-hidden="true"
              className={`text-xs text-gray-500 transition-transform ${isYearMonthMode ? 'rotate-180' : ''}`}
            >
              ▼
            </span>
          </button>

          <button
            type="button"
            onClick={handleNextMonth}
            aria-label="다음 달"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-700 transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        {isYearMonthMode ? (
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div>
              <div className="mb-2 text-xs font-semibold text-gray-500">년도</div>
              <div className="h-[244px] overflow-y-auto rounded-lg border border-gray-200 p-1">
                {years.map((year) => (
                  <button
                    key={year}
                    type="button"
                    onClick={() => setView((prev) => ({ ...prev, year }))}
                    className={`mb-1 w-full rounded-md px-3 py-2 text-sm transition-colors ${
                      view.year === year
                        ? 'bg-blue-600 font-semibold text-white'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {year}년
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 text-xs font-semibold text-gray-500">월</div>
              <div className="h-[244px] overflow-y-auto rounded-lg border border-gray-200 p-1">
                {MONTHS.map((month) => (
                  <button
                    key={month}
                    type="button"
                    onClick={() => {
                      setView((prev) => ({ ...prev, month }));
                      setIsYearMonthMode(false);
                    }}
                    className={`mb-1 w-full rounded-md px-3 py-2 text-sm transition-colors ${
                      view.month === month
                        ? 'bg-blue-600 font-semibold text-white'
                        : 'text-gray-700 hover:bg-gray-100'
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
            <div className="mb-1.5 grid grid-cols-7 text-center text-xs font-medium">
              {WEEKDAYS.map((weekday, index) => (
                <div
                  key={weekday}
                  className={`py-1 ${
                    index === 0 ? 'text-red-500' : index === 6 ? 'text-blue-500' : 'text-gray-500'
                  }`}
                >
                  {weekday}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-y-1">
              {calendarCells.map((cell, index) => {
                if (!cell) {
                  return <div key={`empty-${index}`} className="h-10" aria-hidden="true" />;
                }

                const dayColorClass = cell.isSelected
                  ? 'bg-blue-600 font-semibold text-white shadow-sm'
                  : cell.isToday
                    ? 'bg-blue-50 font-semibold text-blue-700 ring-1 ring-inset ring-blue-300 hover:bg-blue-100'
                    : cell.dayOfWeek === 0
                      ? 'text-red-500 hover:bg-gray-100'
                      : cell.dayOfWeek === 6
                        ? 'text-blue-600 hover:bg-gray-100'
                        : 'text-gray-900 hover:bg-gray-100';

                return (
                  <div key={cell.dateString} className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => onSelect(cell.dateString)}
                      aria-label={`${view.year}년 ${view.month}월 ${cell.day}일`}
                      aria-pressed={cell.isSelected}
                      aria-current={cell.isToday ? 'date' : undefined}
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${dayColorClass}`}
                    >
                      {cell.day}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ModalShell.Footer className="px-5">
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl border-2 border-gray-200 px-4 py-3 font-medium text-gray-700 transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2"
        >
          닫기
        </button>
      </ModalShell.Footer>
    </ModalShell>
  );
}

export default DatePickerModal;
