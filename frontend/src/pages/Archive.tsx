import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { overlay } from 'overlay-kit';
import DetailEntry, { type Record as TransactionRecord } from '../components/DetailEntry';
import ChangeHistoryModal from '../components/ChangeHistoryModal';
import RecordListItem from '../components/RecordListItem';
import SkeletonItem from '../components/SkeletonItem';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';
import { useRecordsController } from '../hooks/useRecordsController';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { api, type RecordsSummary } from '../services/api';
import { formatDate, getMonthRange } from '../lib/date';
import type { ParsedInput } from '../lib/parser';
import { showAlert } from '../services/message-dialog';
import YearMonthPickerModal from '../components/YearMonthPickerModal';
import { Button, IconButton } from '../components/Button';
import { PageReveal } from '../components/MotionPrimitives';

const getCurrentYearMonth = () => {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  };
};

type ArchiveRecord = TransactionRecord & {
  _isSaving?: boolean;
  _original?: TransactionRecord;
};

type ArchivePage = {
  records: ArchiveRecord[];
  nextCursor: string | null;
  summary?: RecordsSummary;
};

const isDateInCurrentMonth = (date: string, yearMonth: { year: number; month: number }) => {
  const monthPrefix = `${yearMonth.year}-${String(yearMonth.month).padStart(2, '0')}`;
  return date.startsWith(monthPrefix);
};

function dedupeArchiveRecords(list: ArchiveRecord[]): ArchiveRecord[] {
  const seen = new Set<string>();
  const result: ArchiveRecord[] = [];
  for (const record of list) {
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    result.push(record);
  }
  return result;
}

function adjustSummary(
  summary: RecordsSummary | undefined,
  oldAmount: number,
  nextAmount: number | null
): RecordsSummary | undefined {
  if (!summary) return summary;
  const oldIncome = oldAmount > 0 ? oldAmount : 0;
  const oldExpense = oldAmount < 0 ? Math.abs(oldAmount) : 0;
  const newIncome = nextAmount !== null && nextAmount > 0 ? nextAmount : 0;
  const newExpense = nextAmount !== null && nextAmount < 0 ? Math.abs(nextAmount) : 0;
  const newTotal = nextAmount !== null ? nextAmount : 0;

  return {
    ...summary,
    totalCount: Math.max(0, summary.totalCount - (nextAmount === null ? 1 : 0)),
    totalAmount: summary.totalAmount - oldAmount + newTotal,
    incomeTotal: Math.max(0, summary.incomeTotal - oldIncome + newIncome),
    expenseTotal: Math.max(0, summary.expenseTotal - oldExpense + newExpense),
  };
}

const PAGE_SIZE = 60;
const STICKY_TITLEBAR_GAP = 8;

function Archive() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const now = new Date();
  const defaultYear = now.getFullYear();
  const {
    updateRecord,
    deleteRecord,
    restoreHistory,
    toSnapshot,
  } = useRecordsController();
  const [yearMonth, setYearMonth] = useState(() => {
    const current = getCurrentYearMonth();
    const urlYear = Number(searchParams.get('year'));
    const urlMonth = Number(searchParams.get('month'));
    const year = Number.isInteger(urlYear) && urlYear >= 2000 && urlYear <= 9999 ? urlYear : current.year;
    const month = Number.isInteger(urlMonth) && urlMonth >= 1 && urlMonth <= 12 ? urlMonth : current.month;
    return { year, month };
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const monthSummaryRef = useRef<HTMLDivElement>(null);
  const observerTarget = useRef<HTMLDivElement>(null);
  const [stickyOffsets, setStickyOffsets] = useState({
    titleBarBottom: 60,
    dayHeadingTop: 184,
  });

  const {
    data,
    isPending,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    error,
    refetch: loadRecords,
    fetchNextPage,
  } = useInfiniteQuery<ArchivePage, Error, InfiniteData<ArchivePage>, readonly ['archive', number, number], string | null>({
    queryKey: ['archive', yearMonth.year, yearMonth.month] as const,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      const { startDate, endDate } = getMonthRange(yearMonth.year, yearMonth.month);
      const response = await api.getRecords({
        startDate,
        endDate,
        limit: PAGE_SIZE,
        cursor: pageParam ?? undefined,
        includeSummary: !pageParam,
      });
      const pageRecords = response.data || [];
      const nextCursor = response.page
        ? response.page.hasMore
          ? response.page.nextCursor
          : null
        : pageRecords.length === PAGE_SIZE && pageRecords.length > 0
          ? `${pageRecords[pageRecords.length - 1].date}|${pageRecords[pageRecords.length - 1].id}`
          : null;

      return {
        records: pageRecords,
        nextCursor,
        summary: response.summary,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 5 * 60 * 1000,
  });

  const records = useMemo(
    () => dedupeArchiveRecords((data?.pages ?? []).flatMap((page) => page.records)),
    [data]
  );
  const monthSummary = data?.pages[0]?.summary;

  useEffect(() => {
    const target = observerTarget.current;
    if (!target || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          void fetchNextPage();
        }
      },
      { threshold: 0, rootMargin: '240px 0px' }
    );

    observer.observe(target);
    return () => observer.unobserve(target);
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const {
    refreshSource,
    pullDistance,
    handleManualRefresh,
    handleMainTouchStart,
    handleMainTouchMove,
    handleMainTouchEnd,
  } = usePullToRefresh({
    onRefresh: async () => { await loadRecords(); },
    isRefreshing,
    isLoading: isPending,
    setIsRefreshing,
  });

  useEffect(() => {
    const currentYear = searchParams.get('year');
    const currentMonth = searchParams.get('month');
    const nextYear = String(yearMonth.year);
    const nextMonth = String(yearMonth.month);

    if (currentYear === nextYear && currentMonth === nextMonth) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('year', nextYear);
    nextParams.set('month', nextMonth);
    setSearchParams(nextParams, { replace: true });
  }, [yearMonth.year, yearMonth.month, searchParams, setSearchParams]);

  useEffect(() => {
    const header = headerRef.current;
    const summary = monthSummaryRef.current;
    const updateStickyOffsets = () => {
      const titleBarBottom = header?.getBoundingClientRect().bottom ?? 60;
      const monthSummaryHeight = summary?.offsetHeight ?? 112;

      setStickyOffsets((prev) => {
        const next = {
          titleBarBottom,
          dayHeadingTop: titleBarBottom + monthSummaryHeight + STICKY_TITLEBAR_GAP,
        };
        if (
          Math.abs(prev.titleBarBottom - next.titleBarBottom) <= 0.5 &&
          Math.abs(prev.dayHeadingTop - next.dayHeadingTop) <= 0.5
        ) {
          return prev;
        }
        return next;
      });
    };

    updateStickyOffsets();
    const ro = new ResizeObserver(updateStickyOffsets);
    if (header) ro.observe(header);
    if (summary) ro.observe(summary);
    window.addEventListener('resize', updateStickyOffsets);
    window.addEventListener('orientationchange', updateStickyOffsets);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateStickyOffsets);
      window.removeEventListener('orientationchange', updateStickyOffsets);
    };
  }, [yearMonth.year, yearMonth.month, records.length]);

  const groupedRecords = useMemo(() => {
    const groups: { [key: string]: ArchiveRecord[] } = {};
    records.forEach((record) => {
      if (!groups[record.date]) {
        groups[record.date] = [];
      }
      groups[record.date].push(record);
    });
    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [records]);

  const { monthlyIncome, monthlyExpense, monthlyTotal } = useMemo(() => {
    if (monthSummary) {
      return {
        monthlyIncome: monthSummary.incomeTotal,
        monthlyExpense: monthSummary.expenseTotal,
        monthlyTotal: monthSummary.totalAmount,
      };
    }
    let income = 0;
    let expense = 0;
    records.forEach((r) => {
      if (r.amount > 0) income += r.amount;
      else expense += Math.abs(r.amount);
    });
    return { monthlyIncome: income, monthlyExpense: expense, monthlyTotal: income - expense };
  }, [monthSummary, records]);

  const handlePrevMonth = () => {
    setYearMonth((prev) => {
      let newMonth = prev.month - 1;
      let newYear = prev.year;
      if (newMonth < 1) {
        newMonth = 12;
        newYear -= 1;
      }
      return { year: newYear, month: newMonth };
    });
  };

  const handleNextMonth = () => {
    setYearMonth((prev) => {
      let newMonth = prev.month + 1;
      let newYear = prev.year;
      if (newMonth > 12) {
        newMonth = 1;
        newYear += 1;
      }
      return { year: newYear, month: newMonth };
    });
  };

  const years = useMemo(() => {
    const minYear = Math.min(defaultYear - 6, monthSummary?.minYear ?? defaultYear, yearMonth.year);
    const maxYear = Math.max(defaultYear, monthSummary?.maxYear ?? defaultYear, yearMonth.year);
    return Array.from({ length: maxYear - minYear + 1 }, (_, i) => maxYear - i);
  }, [defaultYear, monthSummary?.minYear, monthSummary?.maxYear, yearMonth.year]);

  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => i + 1), []);

  const openMonthPicker = async () => {
    const selection = await overlay.openAsync<{ year: number; month: number } | null>(
      ({ isOpen, close, unmount }) => (
        <YearMonthPickerModal
          isOpen={isOpen}
          initialYear={yearMonth.year}
          initialMonth={yearMonth.month}
          years={years}
          months={months}
          onClose={() => close(null)}
          onAfterClose={unmount}
          onApply={(next) => close(next)}
        />
      )
    );

    if (!selection) return;
    setYearMonth(selection);
  };

  const handleUpdate = async (id: string, parsed: Partial<ParsedInput>, date: string) => {
    const archiveQueryKey = ['archive', yearMonth.year, yearMonth.month] as const;
    await queryClient.cancelQueries({ queryKey: archiveQueryKey });
    const previousData = queryClient.getQueryData<InfiniteData<ArchivePage>>(archiveQueryKey);
    const targetRecord = records.find((record) => record.id === id);
    const beforeSnapshot = targetRecord ? toSnapshot(targetRecord) : null;
    const nextAmount = parsed.amount !== undefined ? parsed.amount : targetRecord?.amount ?? 0;
    const staysInMonth = isDateInCurrentMonth(date, yearMonth);

    queryClient.setQueryData<InfiniteData<ArchivePage>>(archiveQueryKey, (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page, pageIndex) => ({
          ...page,
          summary:
            pageIndex === 0 && targetRecord
              ? adjustSummary(page.summary, targetRecord.amount, staysInMonth ? nextAmount : null)
              : page.summary,
          records: page.records.map((r) => {
            if (r.id === id) {
              return {
                ...r,
                _original: { ...r },
                amount: nextAmount,
                memo: parsed.memo !== undefined ? (parsed.memo || '') : r.memo,
                note: parsed.note !== undefined ? (parsed.note || '') : (r.note || ''),
                method: parsed.method !== undefined ? parsed.method : r.method,
                category: parsed.category !== undefined ? parsed.category : r.category,
                date,
                _isSaving: true,
              };
            }
            return r;
          }),
        })),
      };
    });

    try {
      const result = await updateRecord(id, parsed, date, beforeSnapshot);

      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      queryClient.setQueryData<InfiniteData<ArchivePage>>(archiveQueryKey, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            records: staysInMonth
              ? page.records.map((r) =>
                  r.id === id ? { ...r, _isSaving: false, _original: undefined } : r
                )
              : page.records.filter((r) => r.id !== id),
          })),
        };
      });

      if (!staysInMonth) {
        await loadRecords();
      }
    } catch (error) {
      console.error('Failed to update record:', error);
      await showAlert('기록 수정에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      queryClient.setQueryData(archiveQueryKey, previousData);
    }
  };

  const handleDelete = async (id: string) => {
    const archiveQueryKey = ['archive', yearMonth.year, yearMonth.month] as const;
    await queryClient.cancelQueries({ queryKey: archiveQueryKey });
    const previousData = queryClient.getQueryData<InfiniteData<ArchivePage>>(archiveQueryKey);
    const targetRecord = records.find((record) => record.id === id);
    const beforeSnapshot = targetRecord ? toSnapshot(targetRecord) : null;

    queryClient.setQueryData<InfiniteData<ArchivePage>>(archiveQueryKey, (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page, pageIndex) => ({
          ...page,
          summary:
            pageIndex === 0 && targetRecord
              ? adjustSummary(page.summary, targetRecord.amount, null)
              : page.summary,
          records: page.records.map((r) =>
            r.id === id ? { ...r, _original: { ...r }, _isSaving: true } : r
          ),
        })),
      };
    });

    try {
      const result = await deleteRecord(id, beforeSnapshot);

      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      queryClient.setQueryData<InfiniteData<ArchivePage>>(archiveQueryKey, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            records: page.records.filter((r) => r.id !== id),
          })),
        };
      });
    } catch (error) {
      console.error('Failed to delete record:', error);
      await showAlert('기록 삭제에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      queryClient.setQueryData(archiveQueryKey, previousData);
    }
  };

  const openDetailEntry = (editRecord: ArchiveRecord) =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <DetailEntry
        isOpen={isOpen}
        editRecord={editRecord}
        initialParsed={null}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onSubmit={() => undefined}
        onUpdate={(id, parsed, date) => {
          close(undefined);
          void handleUpdate(id, parsed, date);
        }}
        onDelete={(id) => {
          close(undefined);
          void handleDelete(id);
        }}
        showTemplateSaveButton={false}
      />
    ));

  const openHistoryModal = () =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <ChangeHistoryModal
        isOpen={isOpen}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onRestore={(entry) => restoreHistory(entry, { onRestored: async () => { await loadRecords(); } })}
      />
    ));

  return (
    <div className="min-h-[100dvh] bg-[#F2F4F6]">
      <header ref={headerRef} className="clarity-header-glass safe-area-top fixed left-0 right-0 top-0 z-20">
        <div className="safe-area-x mx-auto flex h-[3.5rem] max-w-2xl items-center justify-between sm:px-6">
          <h1 className="text-[19px] font-extrabold tracking-[-0.03em] text-[#191F28]">월별 보기</h1>
          <div className="-mr-1.5 flex items-center gap-0.5">
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void handleManualRefresh()}
              disabled={isRefreshing || (isFetching && !isPending && !isFetchingNextPage) || isPending}
              aria-label={isRefreshing || (isFetching && !isPending && !isFetchingNextPage) ? '새로고침 중' : '새로고침'}
            >
              <motion.svg
                animate={isRefreshing || (isFetching && !isPending && !isFetchingNextPage) ? { rotate: 360 } : { rotate: 0 }}
                transition={isRefreshing || (isFetching && !isPending && !isFetchingNextPage) ? { repeat: Infinity, duration: 0.85, ease: 'linear' } : { duration: 0.25 }}
                className="h-[18px] w-[18px]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </motion.svg>
            </IconButton>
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

      <main
        className="safe-area-header safe-area-main-bottom safe-area-x mx-auto max-w-2xl sm:px-6"
        onTouchStart={handleMainTouchStart}
        onTouchMove={handleMainTouchMove}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={handleMainTouchEnd}
      >
        <PageReveal>
          <AnimatePresence>
            {(pullDistance > 0 || (isRefreshing && refreshSource === 'pull')) && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-3 flex justify-center overflow-hidden"
              >
                <div className="clarity-card flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-[#4E5968]">
                  <span className={`block h-3.5 w-3.5 rounded-full border-2 border-[#3182F6] border-t-transparent ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>
                    {isRefreshing ? '새로고침 중...' : pullDistance >= 56 ? '놓으면 새로고침' : '아래로 당겨서 새로고침'}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Sticky Month Selector + Income/Expense Summary Card */}
          <div
            ref={monthSummaryRef}
            className="clarity-card-elevated sticky z-[10] mb-6 rounded-[24px] p-4"
            style={{ top: `${stickyOffsets.titleBarBottom + STICKY_TITLEBAR_GAP}px` }}
          >
            <div className="flex items-center justify-between">
              <IconButton variant="tonal" size="sm" onClick={handlePrevMonth} aria-label="이전달">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
                </svg>
              </IconButton>

              <Button
                variant="ghost"
                size="md"
                onClick={() => void openMonthPicker()}
                className="h-auto flex-col gap-0.5 px-3 py-1"
              >
                <div className="flex items-center justify-center gap-1.5">
                  <h2 className="text-[19px] font-extrabold tracking-[-0.03em] tabular-nums text-[#191F28]">
                    {yearMonth.year}년 {yearMonth.month}월
                  </h2>
                  <svg className="h-4 w-4 text-[#8B95A1]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="m6 9 6 6 6-6" />
                  </svg>
                </div>
                <p className={`text-[13.5px] font-bold tabular-nums ${monthlyTotal >= 0 ? 'text-[#03B26C]' : 'text-[#4E5968]'}`}>
                  순계 {monthlyTotal >= 0 ? '+' : ''}{monthlyTotal.toLocaleString()}원
                </p>
              </Button>

              <IconButton variant="tonal" size="sm" onClick={handleNextMonth} aria-label="다음달">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 5l7 7-7 7" />
                </svg>
              </IconButton>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2.5 border-t border-[#F2F4F6] pt-3">
              <div className="rounded-[14px] bg-[#F7F8FA] px-3 py-2.5 text-center">
                <span className="block text-[11px] font-semibold text-[#8B95A1]">수입</span>
                <span className="mt-0.5 block text-[14.5px] font-bold tabular-nums text-[#03B26C]">
                  +{monthlyIncome.toLocaleString()}원
                </span>
              </div>
              <div className="rounded-[14px] bg-[#F7F8FA] px-3 py-2.5 text-center">
                <span className="block text-[11px] font-semibold text-[#8B95A1]">지출</span>
                <span className="mt-0.5 block text-[14.5px] font-bold tabular-nums text-[#191F28]">
                  -{monthlyExpense.toLocaleString()}원
                </span>
              </div>
            </div>
          </div>

          {isPending ? (
            <div className="space-y-5">
              {[1, 2, 3].map((i) => (
                <div key={i}>
                  <div className="mb-2 px-1">
                    <div className="skeleton-shimmer h-3.5 w-24 rounded-md" />
                  </div>
                  <div className="clarity-card divide-y divide-[#F2F4F6] overflow-hidden rounded-[22px]">
                    {Array.from({ length: i % 2 + 2 }).map((_, j) => (
                      <SkeletonItem key={j} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <ErrorState message={error.message} onRetry={() => void handleManualRefresh()} />
          ) : records.length === 0 ? (
            <EmptyState message="이달의 기록이 없습니다" submessage="다른 월을 선택하거나 홈에서 기록을 추가해보세요" />
          ) : (
            <div className="space-y-5">
              {groupedRecords.map(([date, dateRecords]) => {
                const dailyNet = dateRecords.reduce((sum, r) => sum + r.amount, 0);
                return (
                  <div key={date}>
                    <div
                      className="sticky z-[5] -mx-1 mb-2 flex items-center justify-between bg-[#F2F4F6]/92 px-2 py-1.5 backdrop-blur-md"
                      style={{ top: `${stickyOffsets.dayHeadingTop}px` }}
                    >
                      <h4 className="text-[12.5px] font-bold tracking-[-0.01em] text-[#4E5968]">{formatDate(date)}</h4>
                      <span className={`text-[12px] font-semibold tabular-nums ${dailyNet > 0 ? 'text-[#03B26C]' : 'text-[#8B95A1]'}`}>
                        {dailyNet > 0 ? '+' : ''}{dailyNet.toLocaleString()}원
                      </span>
                    </div>
                    <div className="clarity-card divide-y divide-[#F2F4F6] overflow-hidden rounded-[22px]">
                      {dateRecords.map((record) => (
                        <RecordListItem
                          key={record.id}
                          record={record}
                          onClick={(rec) => void openDetailEntry(rec)}
                          isGrouped
                        />
                      ))}
                    </div>
                  </div>
                );
              })}

              <div ref={observerTarget} className="h-6" />

              {isFetchingNextPage && (
                <div className="py-2 text-center text-[13px] font-medium text-[#8B95A1]">더 불러오는 중...</div>
              )}
            </div>
          )}
        </PageReveal>
      </main>
    </div>
  );
}

export default Archive;
