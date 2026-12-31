import { useState, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { overlay } from 'overlay-kit';
import { useStats, transformCategoryData } from '../hooks/useStats';
import ChangeHistoryModal from '../components/ChangeHistoryModal';
import { useRecordsController } from '../hooks/useRecordsController';
import { PieChart, Pie, Cell, AreaChart, Area, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, ReferenceDot } from 'recharts';
import YearMonthPickerModal from '../components/YearMonthPickerModal';
import { getCategoryIcon, getCategoryMeta } from '../lib/categoryMeta';
import { Button, IconButton } from '../components/Button';
import { EASE_OUT_EXPO, PageReveal, SPRING_SNAPPY } from '../components/MotionPrimitives';

type TabType = 'monthly' | 'yearly';
const EMPTY_BY_CATEGORY: Record<string, number> = {};
type TrendPeriod = 'daily' | 'monthly';

function toSafeNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function getProgressByDay(day: number, daysInMonth: number): number {
  if (daysInMonth <= 1) return 100;
  return ((day - 1) / (daysInMonth - 1)) * 100;
}

function getDayByProgress(progress: number, daysInMonth: number): number {
  if (daysInMonth <= 1) return 1;
  return Math.floor((progress / 100) * (daysInMonth - 1)) + 1;
}

function formatCompactKrw(value: number): string {
  if (value >= 10000) {
    const man = Math.round(value / 10000);
    return `${man.toLocaleString()}만원`;
  }
  return `${value.toLocaleString()}원`;
}

function enforceMonotonic(values: Array<number | null>): Array<number | null> {
  let last = 0;
  let hasValue = false;

  return values.map((value) => {
    if (value == null) return null;
    if (!hasValue) {
      last = value;
      hasValue = true;
      return value;
    }
    if (value < last) return last;
    last = value;
    return value;
  });
}

function getCumulativeAtProgress(
  daily: Array<{ amount: number }>,
  progress: number,
  daysInMonth: number,
  visibleDayLimit: number
): number | null {
  if (daysInMonth <= 0) return null;
  const mappedDay = Math.floor((progress / 100) * Math.max(daysInMonth - 1, 0)) + 1;
  if (mappedDay > visibleDayLimit) return null;

  const idx = Math.max(0, Math.min(mappedDay - 1, daily.length - 1));
  const current = daily[idx];
  if (current?.amount != null) {
    return Math.abs(toSafeNumber(current.amount));
  }

  for (let i = idx - 1; i >= 0; i -= 1) {
    const prev = daily[i];
    if (prev?.amount != null) {
      return Math.abs(toSafeNumber(prev.amount));
    }
  }

  return 0;
}

function ChartSkeleton({ height = 'h-48' }: { height?: string }) {
  return <div className={`skeleton-shimmer rounded-[16px] ${height}`} />;
}

function StatsCardSkeleton() {
  return (
    <div className="rounded-[16px] bg-[#F7F8FA] p-3.5 text-center">
      <div className="skeleton-shimmer mx-auto mb-1.5 h-6 w-16 rounded-md" />
      <div className="skeleton-shimmer mx-auto h-3 w-12 rounded-md" />
    </div>
  );
}

type CategoryTrendBucket = {
  label: string;
  byCategory: Record<string, number>;
};

function CategoryTrendChart({
  buckets,
  period,
  isLoading,
}: {
  buckets: CategoryTrendBucket[];
  period: TrendPeriod;
  isLoading: boolean;
}) {
  const categories = useMemo(() => {
    const totals = new Map<string, number>();
    buckets.forEach((bucket) => {
      Object.entries(bucket.byCategory).forEach(([category, amount]) => {
        const value = Math.max(0, toSafeNumber(amount));
        if (value <= 0) return;
        totals.set(category, (totals.get(category) || 0) + value);
      });
    });
    return Array.from(totals.entries()).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [buckets]);

  const [selected, setSelected] = useState<string[] | null>(null);
  const visibleCategories = selected === null
    ? categories.slice(0, 4)
    : selected.filter((category) => categories.includes(category));

  const chartData = useMemo(() => {
    if (period === 'monthly') {
      let firstActiveIndex = -1;
      let lastActiveIndex = -1;
      buckets.forEach((bucket, index) => {
        const hasExpense = Object.values(bucket.byCategory).some((amount) => toSafeNumber(amount) > 0);
        if (hasExpense) {
          if (firstActiveIndex === -1) firstActiveIndex = index;
          lastActiveIndex = index;
        }
      });

      return buckets.map((bucket, index) => {
        const point: Record<string, number | string> = { label: bucket.label };
        const isActiveRange = firstActiveIndex !== -1 && index >= firstActiveIndex && index <= lastActiveIndex;
        categories.forEach((category) => {
          const value = Math.max(0, toSafeNumber(bucket.byCategory[category]));
          if (value > 0) {
            point[category] = value;
          } else if (isActiveRange) {
            point[category] = 0;
          }
        });
        return point;
      });
    }

    return buckets.map((bucket) => {
      const point: Record<string, number | string> = { label: bucket.label };
      Object.entries(bucket.byCategory).forEach(([category, amount]) => {
        const value = Math.max(0, toSafeNumber(amount));
        if (value > 0) {
          point[category] = value;
        }
      });
      return point;
    });
  }, [buckets, categories, period]);

  const toggleCategory = (category: string) => {
    const current = selected ?? categories.slice(0, 4);
    setSelected(current.includes(category)
      ? current.filter((item) => item !== category)
      : [...current, category]);
  };

  if (isLoading) return <ChartSkeleton height="h-60" />;
  if (categories.length === 0) {
    return <div className="flex h-44 items-center justify-center text-[13.5px] text-[#8B95A1]">지출 데이터가 없습니다.</div>;
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1.5" aria-label="표시할 카테고리 선택">
        {categories.map((category, index) => {
          const active = visibleCategories.includes(category);
          const meta = getCategoryMeta(category, index);
          return (
            <motion.button
              key={category}
              type="button"
              whileTap={{ scale: 0.93 }}
              transition={SPRING_SNAPPY}
              onClick={() => toggleCategory(category)}
              aria-pressed={active}
              className={`inline-flex h-[30px] items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold transition-colors ${
                active
                  ? 'ring-1 ring-inset'
                  : 'bg-[#F2F4F6] text-[#8B95A1] hover:bg-[#E5E8EB] hover:text-[#4E5968]'
              }`}
              style={
                active
                  ? { backgroundColor: meta.softBg, color: meta.inkColor, boxShadow: `inset 0 0 0 1px ${meta.color}28` }
                  : undefined
              }
            >
              <span
                className="inline-block h-2 w-2 rounded-full transition-colors"
                style={{ backgroundColor: active ? meta.color : '#C5CCD4' }}
              />
              {category}
            </motion.button>
          );
        })}
      </div>
      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1} initialDimension={{ width: 1, height: 1 }}>
          <AreaChart data={chartData} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8B95A1' }} interval={period === 'daily' ? 4 : 1} />
            <YAxis tickFormatter={(value) => value >= 10000 ? `${Math.round(value / 10000)}만` : String(value)} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8B95A1' }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#191F28',
                border: 'none',
                borderRadius: 12,
                color: '#FFFFFF',
                fontSize: 12,
                padding: '8px 12px',
              }}
              itemStyle={{ color: '#FFFFFF' }}
              formatter={(value) => [`${toSafeNumber(value).toLocaleString()}원`, '']}
            />
            {visibleCategories.map((category) => {
              const index = categories.indexOf(category);
              const color = getCategoryMeta(category, index).color;
              return (
                <Area
                  key={category}
                  type="monotone"
                  dataKey={category}
                  name={category}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.07}
                  strokeWidth={2.3}
                  dot={{ r: 2.2, fill: color, strokeWidth: 0 }}
                  activeDot={{ r: 4.5, strokeWidth: 0 }}
                  connectNulls
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2.5 text-[12px] text-[#8B95A1]">
        {period === 'daily' ? '일별 지출이 집중된 시점을 카테고리별로 비교합니다.' : '월별 지출 변화와 계절 소비 패턴을 비교합니다.'}
      </p>
    </div>
  );
}

type CategoryRow = {
  key: string;
  label: string;
  value: number;
  rate: number;
  color: string;
  softBg: string;
  icon: ReactNode;
};

type CategoryDeltaRow = {
  key: string;
  label: string;
  current: number;
  previous: number;
  diff: number;
  absDiff: number;
  color: string;
  softBg: string;
  icon: ReactNode;
};

function Stats() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { restoreHistory } = useRecordsController();
  const now = new Date();
  const defaultYear = now.getFullYear();
  const defaultMonth = now.getMonth() + 1;

  const [activeTab, setActiveTab] = useState<TabType>('monthly');
  const [showExactSavingsRate, setShowExactSavingsRate] = useState(false);
  const [selectedYear, setSelectedYear] = useState(() => {
    const urlYear = Number(searchParams.get('year'));
    return Number.isInteger(urlYear) && urlYear >= 2000 && urlYear <= 9999 ? urlYear : defaultYear;
  });
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const urlMonth = Number(searchParams.get('month'));
    return Number.isInteger(urlMonth) && urlMonth >= 1 && urlMonth <= 12 ? urlMonth : defaultMonth;
  });

  const yearlyCutoffMonth = selectedYear < defaultYear ? 12 : defaultMonth;
  const statsMonth = activeTab === 'yearly' ? yearlyCutoffMonth : selectedMonth;
  const { data: stats, isPending, error, refetch } = useStats(selectedYear, statsMonth);
  const dailyCategoryBuckets = useMemo<CategoryTrendBucket[]>(() => {
    const raw = stats?.currentMonthDailyByCategory;
    if (raw && raw.length > 0) {
      return raw.map((item) => ({
        label: `${item.day}일`,
        byCategory: item.byCategory,
      }));
    }
    const days = getDaysInMonth(selectedYear, selectedMonth);
    return Array.from({ length: days }, (_, index) => ({
      label: `${index + 1}일`,
      byCategory: EMPTY_BY_CATEGORY,
    }));
  }, [stats?.currentMonthDailyByCategory, selectedYear, selectedMonth]);
  const monthlyCategoryBuckets = useMemo<CategoryTrendBucket[]>(() => {
    const raw = stats?.yearMonthlyByCategory;
    if (raw && raw.length > 0) {
      return raw.map((item) => ({
        label: `${item.month}월`,
        byCategory: item.byCategory,
      }));
    }
    return Array.from({ length: 12 }, (_, index) => ({
      label: `${index + 1}월`,
      byCategory: EMPTY_BY_CATEGORY,
    }));
  }, [stats?.yearMonthlyByCategory]);

  useEffect(() => {
    const currentYear = searchParams.get('year');
    const currentMonth = searchParams.get('month');
    const nextYear = String(selectedYear);
    const nextMonth = String(selectedMonth);

    if (currentYear === nextYear && currentMonth === nextMonth) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('year', nextYear);
    nextParams.set('month', nextMonth);
    setSearchParams(nextParams, { replace: true });
  }, [selectedYear, selectedMonth, searchParams, setSearchParams]);

  const currentYear = defaultYear;
  const minYear = Math.min(
    currentYear - 4,
    stats?.availableYearRange?.minYear ?? currentYear,
    selectedYear
  );
  const maxYear = Math.max(
    currentYear,
    stats?.availableYearRange?.maxYear ?? currentYear,
    selectedYear
  );
  const years = useMemo(
    () => Array.from({ length: maxYear - minYear + 1 }, (_, i) => maxYear - i),
    [minYear, maxYear]
  );
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const isPrevDisabled = selectedYear === minYear && selectedMonth === 1;
  const isNextDisabled = selectedYear === maxYear && selectedMonth === 12;

  const moveMonth = (direction: -1 | 1) => {
    if (direction === -1 && isPrevDisabled) return;
    if (direction === 1 && isNextDisabled) return;

    if (direction === -1) {
      if (selectedMonth === 1) {
        setSelectedYear(selectedYear - 1);
        setSelectedMonth(12);
        return;
      }
      setSelectedMonth(selectedMonth - 1);
      return;
    }

    if (selectedMonth === 12) {
      setSelectedYear(selectedYear + 1);
      setSelectedMonth(1);
      return;
    }
    setSelectedMonth(selectedMonth + 1);
  };

  const openMonthPicker = async () => {
    const selection = await overlay.openAsync<{ year: number; month: number } | null>(
      ({ isOpen, close, unmount }) => (
        <YearMonthPickerModal
          isOpen={isOpen}
          initialYear={selectedYear}
          initialMonth={selectedMonth}
          years={years}
          months={months}
          onClose={() => close(null)}
          onAfterClose={unmount}
          onApply={(next) => close(next)}
        />
      )
    );

    if (!selection) return;
    setSelectedYear(selection.year);
    setSelectedMonth(selection.month);
  };

  const safeCurrentMonth = {
    byCategory: stats?.currentMonth?.byCategory ?? EMPTY_BY_CATEGORY,
  };
  const safePreviousMonth = {
    byCategory: stats?.previousMonth?.byCategory ?? EMPTY_BY_CATEGORY,
  };
  const safeCurrentMonthDaily = stats?.currentMonthDaily ?? [];
  const safePreviousMonthDaily = stats?.previousMonthDaily ?? [];
  const currentCategoryData = transformCategoryData(safeCurrentMonth.byCategory);
  const yearSavings = toSafeNumber(stats?.yearSavings);
  const yearExpense = toSafeNumber(stats?.yearExpense);
  const yearIncome = stats?.yearIncome != null
    ? toSafeNumber(stats.yearIncome)
    : Math.max(0, yearSavings + yearExpense);
  const yearSavingsRateRaw = yearIncome > 0
    ? (yearSavings / yearIncome) * 100
    : 0;
  const yearSavingsRate = Math.round(yearSavingsRateRaw);
  const yearSavingsRateDisplay = showExactSavingsRate
    ? yearSavingsRateRaw.toFixed(2)
    : String(yearSavingsRate);

  const previousMonthDate = new Date(selectedYear, selectedMonth - 2, 1);
  const previousYear = previousMonthDate.getFullYear();
  const previousMonth = previousMonthDate.getMonth() + 1;
  const currentMonthDays = getDaysInMonth(selectedYear, selectedMonth);
  const previousMonthDays = getDaysInMonth(previousYear, previousMonth);
  const today = new Date();
  const isCurrentCalendarMonth =
    selectedYear === today.getFullYear() &&
    selectedMonth === today.getMonth() + 1;
  const currentVisibleDayLimit = isCurrentCalendarMonth
    ? Math.min(today.getDate(), currentMonthDays)
    : currentMonthDays;
  const referenceProgress = getProgressByDay(currentVisibleDayLimit, currentMonthDays);
  const referenceProgressPoint = Math.max(0, Math.min(100, Math.round(referenceProgress)));

  const rawComparisonData = stats
    ? Array.from({ length: 101 }, (_, progress) => ({
      progress,
      당월: getCumulativeAtProgress(
        safeCurrentMonthDaily,
        progress,
        currentMonthDays,
        currentVisibleDayLimit
      ),
      전월: getCumulativeAtProgress(
        safePreviousMonthDaily,
        progress,
        previousMonthDays,
        previousMonthDays
      ),
    }))
    : [];
  const monotonicCurrent = enforceMonotonic(rawComparisonData.map((item) => item.당월));
  const monotonicPrevious = enforceMonotonic(rawComparisonData.map((item) => item.전월));
  const dailyComparisonData = rawComparisonData.map((item, index) => ({
    progress: item.progress,
    당월: monotonicCurrent[index],
    전월: monotonicPrevious[index],
  }));
  const currentLineEnd = [...dailyComparisonData]
    .reverse()
    .find((item) => item.당월 != null);
  const currentComparedExpenseFromDaily = stats
    ? getCumulativeAtProgress(
      safeCurrentMonthDaily,
      referenceProgress,
      currentMonthDays,
      currentVisibleDayLimit
    ) ?? 0
    : 0;
  const previousComparedExpenseFromDaily = stats
    ? getCumulativeAtProgress(
      safePreviousMonthDaily,
      referenceProgress,
      previousMonthDays,
      previousMonthDays
    ) ?? 0
    : 0;
  const currentComparedExpense = currentComparedExpenseFromDaily;
  const previousComparedExpense = previousComparedExpenseFromDaily;
  const spendDiff = currentComparedExpense - previousComparedExpense;
  const spendDiffRate = previousComparedExpense > 0
    ? Math.round((spendDiff / previousComparedExpense) * 100)
    : 0;
  const comparisonAmounts = dailyComparisonData
    .flatMap((item) => [item.당월, item.전월])
    .filter((amount): amount is number => amount != null);
  const yMax = comparisonAmounts.length > 0 ? Math.max(...comparisonAmounts) : 0;
  const yPadding = yMax > 0 ? yMax * 0.08 : 1000;
  const yDomainMax = yMax + yPadding;
  const referencePointProgress = currentLineEnd?.progress ?? referenceProgressPoint;
  const referencePointAmount = currentLineEnd?.당월 ?? currentComparedExpenseFromDaily;
  const displayedExpense = currentLineEnd?.당월 ?? currentComparedExpenseFromDaily;
  const expenseFromCategory = Object.values(safeCurrentMonth.byCategory).reduce((sum, value) => {
    const amount = toSafeNumber(value);
    return sum + (amount > 0 ? amount : 0);
  }, 0);
  const expenseDisplayValue = displayedExpense > 0 ? displayedExpense : expenseFromCategory;
  const xTicks = Array.from(new Set([0, referenceProgressPoint, 100])).sort((a, b) => a - b);
  const headlineLabel = isCurrentCalendarMonth ? '오늘까지' : `${selectedMonth}월 말까지`;
  const positiveCategoryData = currentCategoryData
    .map(({ name, value }) => ({ name, value: Math.max(0, toSafeNumber(value)) }))
    .filter((item) => item.value > 0);
  const totalCategorySpend = positiveCategoryData.reduce((sum, item) => sum + item.value, 0);
  const topCategoryLimit = 4;
  const topCategories = positiveCategoryData.slice(0, topCategoryLimit);
  const remainingCategories = positiveCategoryData.slice(topCategoryLimit);
  const remainingTotal = remainingCategories.reduce((sum, item) => sum + item.value, 0);

  const categoryRows: CategoryRow[] = topCategories.map((item, index) => {
    const label = item.name;
    const meta = getCategoryMeta(label, index);
    const rate = totalCategorySpend > 0 ? (item.value / totalCategorySpend) * 100 : 0;

    return {
      key: `category-${item.name}`,
      label,
      value: item.value,
      rate,
      color: meta.color,
      softBg: meta.softBg,
      icon: getCategoryIcon(label, meta.color, 'h-[19px] w-[19px]'),
    };
  });

  if (remainingTotal > 0) {
    const etcLabel = `그 외 ${remainingCategories.length}개`;
    const meta = getCategoryMeta('기타', categoryRows.length);
    const rate = totalCategorySpend > 0 ? (remainingTotal / totalCategorySpend) * 100 : 0;

    categoryRows.push({
      key: 'category-etc',
      label: etcLabel,
      value: remainingTotal,
      rate,
      color: meta.color,
      softBg: meta.softBg,
      icon: getCategoryIcon(etcLabel, meta.color, 'h-[19px] w-[19px]'),
    });
  }

  const categoryDeltaRows: CategoryDeltaRow[] = Array.from(
    new Set([...Object.keys(safeCurrentMonth.byCategory), ...Object.keys(safePreviousMonth.byCategory)])
  )
    .map((label, index) => {
      const current = Math.max(0, toSafeNumber(safeCurrentMonth.byCategory[label]));
      const previous = Math.max(0, toSafeNumber(safePreviousMonth.byCategory[label]));
      const diff = current - previous;
      const meta = getCategoryMeta(label, index);

      return {
        key: `category-delta-${label}`,
        label,
        current,
        previous,
        diff,
        absDiff: Math.abs(diff),
        color: meta.color,
        softBg: meta.softBg,
        icon: getCategoryIcon(label, meta.color, 'h-[19px] w-[19px]'),
      };
    })
    .filter((row) => row.current > 0 || row.previous > 0)
    .sort((a, b) => b.absDiff - a.absDiff || b.current - a.current)
    .slice(0, 3);
  const deltaBarBase = Math.max(
    1,
    ...categoryDeltaRows.flatMap((row) => [row.previous, row.current])
  );

  const openHistoryModal = () =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <ChangeHistoryModal
        isOpen={isOpen}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onRestore={(entry) => restoreHistory(entry, { onRestored: async () => { await refetch(); } })}
      />
    ));

  const spendLineColor = spendDiff > 0 ? '#F04452' : '#3182F6';

  return (
    <div className="min-h-[100dvh] bg-[#F2F4F6]">
      <header className="clarity-header-glass safe-area-top fixed left-0 right-0 top-0 z-20">
        <div className="safe-area-x mx-auto flex h-[3.5rem] max-w-2xl items-center justify-between sm:px-6">
          <h1 className="text-[19px] font-extrabold tracking-[-0.03em] text-[#191F28]">통계</h1>
          <div className="-mr-1.5">
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void openHistoryModal()}
              aria-label="이력"
            >
              <svg className="h-[19px] w-[19px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.85} d="M12 8v4l2.5 2.5m6.5-2.5a9 9 0 11-3.2-6.9" />
              </svg>
            </IconButton>
          </div>
        </div>
      </header>

      <main className="safe-area-header safe-area-main-bottom safe-area-x mx-auto max-w-2xl sm:px-6">
        <PageReveal className="space-y-4">
          {/* Segmented Tab Switch */}
          <div className="relative grid grid-cols-2 rounded-[14px] bg-[#E5E8EB]/80 p-1">
            {(['monthly', 'yearly'] as const).map((tab) => {
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative z-10 h-10 rounded-[10px] text-[14px] font-bold tracking-[-0.015em] transition-colors ${
                    isActive ? 'text-[#191F28]' : 'text-[#6B7684] hover:text-[#333D4B]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="clarity-stats-tab"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 -z-10 rounded-[10px] bg-white shadow-[0_1px_3px_rgba(0,27,55,0.12),0_0_0_0.5px_rgba(0,27,55,0.04)]"
                    />
                  )}
                  {tab === 'monthly' ? '월별 리포트' : '연도별 리포트'}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {activeTab === 'monthly' ? (
              <motion.div
                key="monthly"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                className="space-y-4"
              >
                {/* Period Switcher */}
                <div className="clarity-card flex items-center justify-between rounded-[20px] px-3.5 py-2.5">
                  <IconButton
                    variant="tonal"
                    size="sm"
                    onClick={() => moveMonth(-1)}
                    disabled={isPrevDisabled}
                    aria-label="이전달"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </IconButton>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void openMonthPicker()}
                    className="h-9 px-3 text-[18px] font-extrabold tracking-[-0.03em] tabular-nums text-[#191F28]"
                    rightIcon={
                      <svg className="h-4 w-4 text-[#8B95A1]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="m6 9 6 6 6-6" />
                      </svg>
                    }
                  >
                    {selectedYear}년 {selectedMonth}월
                  </Button>
                  <IconButton
                    variant="tonal"
                    size="sm"
                    onClick={() => moveMonth(1)}
                    disabled={isNextDisabled}
                    aria-label="다음달"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 5l7 7-7 7" />
                    </svg>
                  </IconButton>
                </div>

                {error && (
                  <div className="rounded-[18px] bg-[#FFEBEE] p-4 text-center">
                    <p className="text-[13.5px] font-semibold text-[#E02E3D]">{error.message || '통계를 불러올 수 없습니다.'}</p>
                  </div>
                )}

                {/* Cumulative Spend Comparison */}
                <section className="clarity-card-elevated overflow-hidden rounded-[24px] p-5">
                  <div className="mb-4">
                    <p className="text-[12.5px] font-semibold text-[#6B7684]">{headlineLabel} 누적 지출</p>
                    <h3 className="mt-1 text-[27px] font-extrabold tracking-[-0.035em] tabular-nums text-[#191F28]">
                      {expenseDisplayValue.toLocaleString()}원
                    </h3>
                    <p className="mt-1 text-[13.5px] font-semibold tracking-[-0.015em] text-[#4E5968]">
                      지난달 같은 시점보다{' '}
                      <span className={spendDiff > 0 ? 'text-[#F04452]' : spendDiff < 0 ? 'text-[#3182F6]' : 'text-[#4E5968]'}>
                        {spendDiff === 0 ? '같은 수준' : `${formatCompactKrw(Math.abs(spendDiff))} ${spendDiff > 0 ? '더 쓰는 중' : '덜 쓰는 중'}`}
                      </span>
                    </p>
                  </div>

                  <div className="mb-5 h-48">
                    {isPending ? (
                      <ChartSkeleton />
                    ) : (
                      <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1} initialDimension={{ width: 1, height: 1 }}>
                        <AreaChart data={dailyComparisonData}>
                          <defs>
                            <linearGradient id="clarityPrevFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#94A3B8" stopOpacity={0.18} />
                              <stop offset="100%" stopColor="#94A3B8" stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="progress"
                            type="number"
                            domain={[0, 100]}
                            ticks={xTicks}
                            tickFormatter={(value: number) => `${selectedMonth}.${getDayByProgress(value, currentMonthDays)}`}
                            tick={{ fill: '#8B95A1', fontSize: 12 }}
                            tickLine={false}
                            axisLine={false}
                            dy={8}
                          />
                          <YAxis tick={false} tickLine={false} axisLine={false} width={0} domain={[0, yDomainMax]} />
                          <Area type="monotone" dataKey="전월" stroke="none" fill="url(#clarityPrevFill)" dot={false} isAnimationActive={false} legendType="none" />
                          <Line type="monotone" dataKey="전월" stroke="#CBD5E1" strokeWidth={2} dot={false} activeDot={false} connectNulls={false} animationDuration={350} />
                          <Line type="monotone" dataKey="당월" stroke={spendLineColor} strokeWidth={3} dot={false} activeDot={false} connectNulls={false} animationDuration={450} />
                          {currentComparedExpense != null && (
                            <ReferenceDot
                              x={referencePointProgress}
                              y={referencePointAmount}
                              r={0}
                              shape={(props) => {
                                const cx = props?.cx ?? 0;
                                const cy = props?.cy ?? 0;
                                return (
                                  <g>
                                    <circle cx={cx} cy={cy} r={6} fill={spendLineColor}>
                                      <animate attributeName="r" values="6;20" dur="1.8s" repeatCount="indefinite" />
                                      <animate attributeName="opacity" values="0.32;0" dur="1.8s" repeatCount="indefinite" />
                                    </circle>
                                    <circle cx={cx} cy={cy} r={4.5} fill={spendLineColor} stroke="#FFFFFF" strokeWidth={2} />
                                  </g>
                                );
                              }}
                            />
                          )}
                          <Legend verticalAlign="bottom" align="center" wrapperStyle={{ bottom: -6, fontSize: 12 }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {isPending ? (
                      <>
                        <StatsCardSkeleton />
                        <StatsCardSkeleton />
                      </>
                    ) : (
                      <>
                        <div className="rounded-[16px] bg-[#F7F8FA] px-4 py-3.5 text-center">
                          <div className={`text-[20px] font-extrabold tracking-[-0.03em] tabular-nums ${spendDiffRate > 0 ? 'text-[#F04452]' : spendDiffRate < 0 ? 'text-[#3182F6]' : 'text-[#4E5968]'}`}>
                            {spendDiffRate > 0 ? '+' : ''}{spendDiffRate}%
                          </div>
                          <div className="mt-0.5 text-[11.5px] font-semibold text-[#8B95A1]">전월 대비 증감</div>
                        </div>
                        <div className="rounded-[16px] bg-[#F7F8FA] px-4 py-3.5 text-center">
                          <div className="text-[20px] font-extrabold tracking-[-0.03em] tabular-nums text-[#191F28]">
                            {formatCompactKrw(expenseDisplayValue)}
                          </div>
                          <div className="mt-0.5 text-[11.5px] font-semibold text-[#8B95A1]">당월 누적 지출</div>
                        </div>
                      </>
                    )}
                  </div>
                </section>

                {/* Daily Category Trend */}
                <section className="clarity-card overflow-hidden rounded-[24px] p-5">
                  <div className="mb-4">
                    <h3 className="text-[16px] font-bold tracking-[-0.02em] text-[#191F28]">카테고리별 일간 추이</h3>
                    <p className="mt-0.5 text-[12px] text-[#8B95A1]">{selectedMonth}월 소비가 언제 집중됐는지 비교하세요</p>
                  </div>
                  <CategoryTrendChart
                    key={`daily-${selectedYear}-${selectedMonth}`}
                    buckets={dailyCategoryBuckets}
                    period="daily"
                    isLoading={isPending}
                  />
                </section>

                {/* Category Breakdown + Top 3 Delta */}
                <section className="clarity-card overflow-hidden rounded-[24px] p-5">
                  <h3 className="mb-4 text-[16px] font-bold tracking-[-0.02em] text-[#191F28]">카테고리별 지출 비중</h3>
                  {isPending ? (
                    <ChartSkeleton height="h-44" />
                  ) : categoryRows.length > 0 || categoryDeltaRows.length > 0 ? (
                    <div>
                      {categoryRows.length > 0 && (
                        <>
                          {/* Animated Stacked Bar */}
                          <div className="mb-6 flex h-3 gap-[2px] overflow-hidden rounded-full bg-[#F2F4F6] p-0.5">
                            {categoryRows.map((row, idx) => (
                              <motion.div
                                key={row.key}
                                initial={{ width: 0 }}
                                animate={{ width: `${row.rate}%` }}
                                transition={{ duration: 0.52, delay: idx * 0.05, ease: EASE_OUT_EXPO }}
                                className="h-full first:rounded-l-full last:rounded-r-full"
                                style={{ backgroundColor: row.color }}
                              />
                            ))}
                          </div>

                          <ul className="space-y-4">
                            {categoryRows.map((row) => (
                              <li key={row.key} className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <div
                                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px]"
                                    style={{ backgroundColor: row.softBg }}
                                    aria-hidden="true"
                                  >
                                    {row.icon}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[#191F28]">{row.label}</div>
                                    <div className="text-[12.5px] font-medium tabular-nums text-[#8B95A1]">{row.rate.toFixed(1)}%</div>
                                  </div>
                                </div>
                                <div className="shrink-0 text-right text-[15.5px] font-bold tracking-[-0.02em] tabular-nums text-[#191F28]">
                                  {row.value.toLocaleString()}원
                                </div>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}

                      {categoryDeltaRows.length > 0 && (
                        <div className={`${categoryRows.length > 0 ? 'mt-7 border-t border-[#F2F4F6] pt-6' : ''}`}>
                          <div className="mb-4 flex items-center justify-between gap-2">
                            <h4 className="text-[15px] font-bold tracking-[-0.015em] text-[#191F28]">전월 대비 증감 TOP 3</h4>
                            <p className="text-[11.5px] font-medium text-[#8B95A1]">증감 절대값 기준</p>
                          </div>
                          <ul className="space-y-4">
                            {categoryDeltaRows.map((row, idx) => (
                              <li key={row.key}>
                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex min-w-0 items-center gap-3">
                                    <div
                                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]"
                                      style={{ backgroundColor: row.softBg }}
                                      aria-hidden="true"
                                    >
                                      {row.icon}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="truncate text-[14px] font-semibold text-[#191F28]">{row.label}</div>
                                      <div className="text-[11.5px] tabular-nums text-[#8B95A1]">
                                        {row.previous.toLocaleString()}원 → {row.current.toLocaleString()}원
                                      </div>
                                    </div>
                                  </div>
                                  <span
                                    className={`shrink-0 text-right text-[14.5px] font-bold tabular-nums ${
                                      row.diff > 0 ? 'text-[#F04452]' : row.diff < 0 ? 'text-[#3182F6]' : 'text-[#4E5968]'
                                    }`}
                                  >
                                    {row.diff > 0 ? '+' : ''}{row.diff.toLocaleString()}원
                                  </span>
                                </div>
                                <div className="mt-2 space-y-1.5 pl-12">
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F2F4F6]">
                                    <motion.div
                                      initial={{ width: 0 }}
                                      animate={{ width: `${(row.previous / deltaBarBase) * 100}%` }}
                                      transition={{ duration: 0.45, delay: idx * 0.06, ease: EASE_OUT_EXPO }}
                                      className="h-full rounded-full bg-[#D1D6DB]"
                                    />
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F2F4F6]">
                                    <motion.div
                                      initial={{ width: 0 }}
                                      animate={{ width: `${(row.current / deltaBarBase) * 100}%` }}
                                      transition={{ duration: 0.55, delay: idx * 0.06 + 0.08, ease: EASE_OUT_EXPO }}
                                      className="h-full rounded-full"
                                      style={{ backgroundColor: row.color }}
                                    />
                                  </div>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-[13.5px] text-[#8B95A1]">데이터가 없습니다.</div>
                  )}
                </section>
              </motion.div>
            ) : (
              <motion.div
                key="yearly"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                className="space-y-4"
              >
                {/* Year Switcher */}
                <div className="clarity-card flex items-center justify-between rounded-[20px] px-3.5 py-2.5">
                  <IconButton
                    variant="tonal"
                    size="sm"
                    onClick={() => setSelectedYear((prev) => Math.max(minYear, prev - 1))}
                    disabled={selectedYear <= minYear}
                    aria-label="이전 연도"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </IconButton>
                  <h2 className="text-[18px] font-extrabold tracking-[-0.03em] tabular-nums text-[#191F28]">
                    {selectedYear}년
                  </h2>
                  <IconButton
                    variant="tonal"
                    size="sm"
                    onClick={() => setSelectedYear((prev) => Math.min(maxYear, prev + 1))}
                    disabled={selectedYear >= maxYear}
                    aria-label="다음 연도"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 5l7 7-7 7" />
                    </svg>
                  </IconButton>
                </div>

                {error && (
                  <div className="rounded-[18px] bg-[#FFEBEE] p-4 text-center">
                    <p className="text-[13.5px] font-semibold text-[#E02E3D]">{error.message || '통계를 불러올 수 없습니다.'}</p>
                  </div>
                )}

                {/* Annual Savings Rate + Summary */}
                <section className="clarity-card-elevated overflow-hidden rounded-[24px] p-5">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-[16px] font-bold tracking-[-0.02em] text-[#191F28]">연간 저축률</h3>
                    <span className="rounded-[8px] bg-[#E6F9F1] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#028A54]">
                      {selectedYear}년 누적
                    </span>
                  </div>

                  {isPending ? (
                    <ChartSkeleton height="h-52" />
                  ) : (
                    <>
                      <div className="relative mx-auto my-2 h-52 w-52">
                        <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1} initialDimension={{ width: 1, height: 1 }}>
                          <PieChart>
                            <Pie
                              data={[
                                { name: '저축', value: Math.max(0, yearSavings) },
                                { name: '지출', value: yearExpense },
                              ]}
                              cx="50%"
                              cy="50%"
                              innerRadius={64}
                              outerRadius={86}
                              paddingAngle={4}
                              cornerRadius={8}
                              dataKey="value"
                              stroke="none"
                              animationDuration={450}
                            >
                              <Cell fill="#03B26C" />
                              <Cell fill="#E5E8EB" />
                            </Pie>
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#191F28',
                                border: 'none',
                                borderRadius: 12,
                                color: '#FFFFFF',
                                fontSize: 12,
                              }}
                              itemStyle={{ color: '#FFFFFF' }}
                              formatter={(val) => [`${toSafeNumber(val).toLocaleString()}원`, '']}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            transition={SPRING_SNAPPY}
                            onClick={() => setShowExactSavingsRate((prev) => !prev)}
                            aria-pressed={showExactSavingsRate}
                            aria-label={showExactSavingsRate ? '저축률 정수로 보기' : '저축률 소수점 둘째 자리까지 보기'}
                            className="pointer-events-auto flex h-[118px] w-[118px] flex-col items-center justify-center rounded-full transition-colors hover:bg-[#F7F8FA]/85 active:bg-[#F2F4F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3182F6]"
                          >
                            <span
                              className={`font-extrabold leading-none tracking-[-0.04em] tabular-nums transition-all ${
                                showExactSavingsRate ? 'text-[23px]' : 'text-[34px]'
                              } ${yearSavingsRateRaw > 0 ? 'text-[#03B26C]' : 'text-[#F04452]'}`}
                            >
                              {yearSavingsRateDisplay}%
                            </span>
                            <span className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#8B95A1]">
                              <span>저축률</span>
                              <span className="rounded-[5px] bg-[#F2F4F6] px-1 py-[1px] text-[9.5px] font-bold tabular-nums text-[#6B7684]">
                                {showExactSavingsRate ? '0.00' : '정수'}
                              </span>
                            </span>
                          </motion.button>
                        </div>
                      </div>

                      <div className="mt-4 space-y-2.5">
                        <div className="flex items-center justify-between rounded-[16px] bg-[#EBF4FF] px-4 py-3.5">
                          <div className="text-[12.5px] font-semibold text-[#1B64DA]">연간 수입 합계</div>
                          <div className="text-[18px] font-extrabold tracking-[-0.03em] tabular-nums text-[#1B64DA]">
                            +{yearIncome.toLocaleString()}원
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-[16px] bg-[#E8FAF2] p-4 text-center">
                            <div className="text-[11.5px] font-semibold text-[#028A54]">연간 저축</div>
                            <div className="mt-1 truncate text-[17.5px] font-extrabold tracking-[-0.03em] tabular-nums text-[#03B26C]">
                              {yearSavings.toLocaleString()}원
                            </div>
                          </div>
                          <div className="rounded-[16px] bg-[#F7F8FA] p-4 text-center">
                            <div className="text-[11.5px] font-semibold text-[#6B7684]">연간 지출</div>
                            <div className="mt-1 truncate text-[17.5px] font-extrabold tracking-[-0.03em] tabular-nums text-[#191F28]">
                              {yearExpense.toLocaleString()}원
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </section>

                {/* Monthly Category Trend */}
                <section className="clarity-card overflow-hidden rounded-[24px] p-5">
                  <div className="mb-4">
                    <h3 className="text-[16px] font-bold tracking-[-0.02em] text-[#191F28]">카테고리별 월간 추이</h3>
                    <p className="mt-0.5 text-[12px] text-[#8B95A1]">계절에 따라 달라지는 소비 흐름을 비교해보세요</p>
                  </div>
                  <CategoryTrendChart
                    key={`monthly-${selectedYear}`}
                    buckets={monthlyCategoryBuckets}
                    period="monthly"
                    isLoading={isPending}
                  />
                </section>
              </motion.div>
            )}
          </AnimatePresence>
        </PageReveal>
      </main>
    </div>
  );
}

export default Stats;
