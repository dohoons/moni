import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { overlay } from 'overlay-kit';
import DetailEntry, { type Record as TransactionRecord } from '../components/DetailEntry';
import RecordListItem from '../components/RecordListItem';
import EmptyState from '../components/EmptyState';
import { useRecordsController } from '../hooks/useRecordsController';
import { api, type RecordsSummary } from '../services/api';
import { formatDate } from '../lib/date';
import { showAlert } from '../services/message-dialog';
import type { ParsedInput } from '../lib/parser';
import { Button } from '../components/Button';
import { PageReveal } from '../components/MotionPrimitives';

type SearchRecord = TransactionRecord & {
  _isSaving?: boolean;
  _original?: TransactionRecord;
};

const PAGE_SIZE = 40;

function dedupeSearchRecords(list: SearchRecord[]): SearchRecord[] {
  const seen = new Set<string>();
  const result: SearchRecord[] = [];
  for (const record of list) {
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    result.push(record);
  }
  return result;
}

function Search() {
  const { updateRecord, deleteRecord, toSnapshot } = useRecordsController();

  const [queryInput, setQueryInput] = useState('');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [records, setRecords] = useState<SearchRecord[]>([]);
  const [summary, setSummary] = useState<RecordsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const [titleBarBottom, setTitleBarBottom] = useState(60);

  const observerTarget = useRef<HTMLDivElement>(null);

  const executeSearch = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      await showAlert('검색어를 입력해주세요.');
      return;
    }

    setLoading(true);
    setError(null);
    setSearchedQuery(trimmed);

    try {
      const response = await api.searchRecords({
        q: trimmed,
        fields: ['memo', 'note'],
        limit: PAGE_SIZE,
      });
      const nextRecords = response.data || [];

      setRecords(nextRecords);
      setSummary(response.summary ?? null);

      if (response.page) {
        setCursor(response.page.hasMore ? response.page.nextCursor : null);
      } else if (nextRecords.length === PAGE_SIZE) {
        const lastRecord = nextRecords[nextRecords.length - 1];
        setCursor(`${lastRecord.date}|${lastRecord.id}`);
      } else {
        setCursor(null);
      }
    } catch (err) {
      console.error('Failed to search records:', err);
      setError(err instanceof Error && err.message ? err.message : '검색 중 오류가 발생했습니다.');
      setRecords([]);
      setSummary(null);
      setCursor(null);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = useEffectEvent(async () => {
    if (!searchedQuery || !cursor || loadingMore) return;

    setLoadingMore(true);
    setError(null);

    try {
      const response = await api.searchRecords({
        q: searchedQuery,
        fields: ['memo', 'note'],
        limit: PAGE_SIZE,
        cursor,
      });
      const nextRecords = response.data || [];

      if (nextRecords.length === 0) {
        setCursor(null);
        return;
      }

      if (response.page) {
        setCursor(response.page.hasMore ? response.page.nextCursor : null);
      } else if (nextRecords.length === PAGE_SIZE) {
        const lastRecord = nextRecords[nextRecords.length - 1];
        setCursor(`${lastRecord.date}|${lastRecord.id}`);
      } else {
        setCursor(null);
      }
      setRecords((prev) => dedupeSearchRecords([...prev, ...nextRecords]));
    } catch (err) {
      console.error('Failed to load more search results:', err);
      setError(err instanceof Error && err.message ? err.message : '검색 결과를 더 불러오지 못했습니다.');
      setCursor(null);
    } finally {
      setLoadingMore(false);
    }
  });

  useEffect(() => {
    const target = observerTarget.current;
    if (!target || !cursor || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          void loadMore();
        }
      },
      { threshold: 0, rootMargin: '200px 0px' }
    );

    observer.observe(target);
    return () => observer.unobserve(target);
  }, [cursor, loadingMore]);

  useEffect(() => {
    const header = headerRef.current;
    const updateTitleBarBottom = () => {
      const nextBottom = header?.getBoundingClientRect().bottom ?? 60;
      setTitleBarBottom((prev) => (Math.abs(prev - nextBottom) > 0.5 ? nextBottom : prev));
    };

    updateTitleBarBottom();
    const ro = header ? new ResizeObserver(updateTitleBarBottom) : null;
    if (header && ro) ro.observe(header);
    window.addEventListener('resize', updateTitleBarBottom);
    window.addEventListener('orientationchange', updateTitleBarBottom);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateTitleBarBottom);
      window.removeEventListener('orientationchange', updateTitleBarBottom);
    };
  }, []);

  const handleUpdate = async (id: string, parsed: Partial<ParsedInput>, date: string) => {
    const targetRecord = records.find((record) => record.id === id);
    const beforeSnapshot = targetRecord ? toSnapshot(targetRecord) : null;
    const prevSummary = summary;
    const nextAmount = parsed.amount !== undefined ? parsed.amount : targetRecord?.amount ?? 0;
    const nextMemo = parsed.memo !== undefined ? parsed.memo || '' : targetRecord?.memo ?? '';
    const nextNote = parsed.note !== undefined ? parsed.note || '' : targetRecord?.note ?? '';

    setRecords((old) =>
      old.map((record) =>
        record.id === id
          ? {
              ...record,
              _original: { ...record },
              amount: nextAmount,
              memo: nextMemo,
              note: nextNote,
              method: parsed.method !== undefined ? parsed.method : record.method,
              category: parsed.category !== undefined ? parsed.category : record.category,
              date,
              _isSaving: true,
            }
          : record
      )
    );

    try {
      const result = await updateRecord(id, parsed, date, beforeSnapshot);
      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      const loweredQuery = searchedQuery.toLowerCase();
      const stillMatches =
        nextMemo.toLowerCase().includes(loweredQuery) ||
        nextNote.toLowerCase().includes(loweredQuery);

      if (targetRecord && prevSummary) {
        const oldAmount = targetRecord.amount;
        const oldIncome = oldAmount > 0 ? oldAmount : 0;
        const oldExpense = oldAmount < 0 ? Math.abs(oldAmount) : 0;
        const newIncome = stillMatches && nextAmount > 0 ? nextAmount : 0;
        const newExpense = stillMatches && nextAmount < 0 ? Math.abs(nextAmount) : 0;
        const newAmount = stillMatches ? nextAmount : 0;

        setSummary({
          ...prevSummary,
          totalCount: Math.max(0, prevSummary.totalCount - (stillMatches ? 0 : 1)),
          totalAmount: prevSummary.totalAmount - oldAmount + newAmount,
          incomeTotal: Math.max(0, prevSummary.incomeTotal - oldIncome + newIncome),
          expenseTotal: Math.max(0, prevSummary.expenseTotal - oldExpense + newExpense),
        });
      }

      setRecords((old) =>
        old
          .map((record) =>
            record.id === id
              ? {
                  ...record,
                  _isSaving: false,
                  _original: undefined,
                }
              : record
          )
          .filter(
            (record) =>
              record.memo.toLowerCase().includes(loweredQuery) ||
              (record.note || '').toLowerCase().includes(loweredQuery)
          )
      );
    } catch (err) {
      console.error('Failed to update record:', err);
      await showAlert('기록 수정에 실패했습니다: ' + (err instanceof Error && err.message ? err.message : '알 수 없는 오류'));

      setSummary(prevSummary);
      setRecords((old) =>
        old.map((record) =>
          record._original && record.id === id
            ? { ...record._original, _isSaving: false }
            : record
        )
      );
    }
  };

  const handleDelete = async (id: string) => {
    const targetRecord = records.find((record) => record.id === id);
    const beforeSnapshot = targetRecord ? toSnapshot(targetRecord) : null;
    const prevSummary = summary;

    setRecords((old) =>
      old.map((record) => (record.id === id ? { ...record, _original: { ...record }, _isSaving: true } : record))
    );

    try {
      const result = await deleteRecord(id, beforeSnapshot);
      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      if (targetRecord && prevSummary) {
        const oldAmount = targetRecord.amount;
        setSummary({
          ...prevSummary,
          totalCount: Math.max(0, prevSummary.totalCount - 1),
          totalAmount: prevSummary.totalAmount - oldAmount,
          incomeTotal: Math.max(0, prevSummary.incomeTotal - (oldAmount > 0 ? oldAmount : 0)),
          expenseTotal: Math.max(0, prevSummary.expenseTotal - (oldAmount < 0 ? Math.abs(oldAmount) : 0)),
        });
      }

      setRecords((old) => old.filter((record) => record.id !== id));
    } catch (err) {
      console.error('Failed to delete record:', err);
      await showAlert('기록 삭제에 실패했습니다: ' + (err instanceof Error && err.message ? err.message : '알 수 없는 오류'));

      setSummary(prevSummary);
      setRecords((old) =>
        old.map((record) =>
          record._original && record.id === id
            ? { ...record._original, _isSaving: false }
            : record
        )
      );
    }
  };

  const openDetailEntry = ({ editRecord }: { editRecord: SearchRecord }) =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <DetailEntry
        isOpen={isOpen}
        editRecord={editRecord}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onSubmit={() => {}}
        onUpdate={(id, parsed, date) => {
          close(undefined);
          void handleUpdate(id, parsed, date);
        }}
        onDelete={(id) => {
          close(undefined);
          void handleDelete(id);
        }}
      />
    ));

  const groupedRecords = useMemo(() => {
    const groups: { [key: string]: SearchRecord[] } = {};
    records.forEach((record) => {
      if (!groups[record.date]) {
        groups[record.date] = [];
      }
      groups[record.date].push(record);
    });

    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [records]);

  const loadedTotal = useMemo(() => records.reduce((sum, r) => sum + r.amount, 0), [records]);
  const totalCount = summary ? summary.totalCount : records.length;
  const resultTotal = summary ? summary.totalAmount : loadedTotal;

  return (
    <div className="min-h-[100dvh] bg-[#F2F4F6]">
      <header ref={headerRef} className="clarity-header-glass safe-area-top fixed left-0 right-0 top-0 z-20">
        <div className="safe-area-x mx-auto flex h-[3.5rem] max-w-2xl items-center justify-between sm:px-6">
          <h1 className="text-[19px] font-extrabold tracking-[-0.03em] text-[#191F28]">검색</h1>
          {searchedQuery && totalCount > 0 && (
            <span className="rounded-[9px] bg-[#E8F3FF] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[#1B64DA]">
              {totalCount.toLocaleString()}건 · {resultTotal >= 0 ? '+' : ''}{resultTotal.toLocaleString()}원
            </span>
          )}
        </div>
      </header>

      <main className="safe-area-header safe-area-main-bottom safe-area-x mx-auto max-w-2xl sm:px-6">
        <PageReveal>
          <section
            className="sticky z-[10] -mx-1 mb-6 bg-[#F2F4F6]/94 px-1 pb-2 pt-0.5 backdrop-blur-md"
            style={{ top: `${titleBarBottom + 4}px` }}
          >
            <form
              className="clarity-card-elevated flex items-center gap-2 rounded-[20px] p-2"
              onSubmit={(e) => {
                e.preventDefault();
                void executeSearch(queryInput);
              }}
            >
              <div className="relative flex flex-1 items-center">
                <svg className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#8B95A1]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" strokeWidth={2} />
                  <path strokeLinecap="round" strokeWidth={2} d="m20 20-4.2-4.2" />
                </svg>
                <input
                  type="text"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="메모 키워드 입력 (예: 커피, 점심)"
                  className="h-11 w-full rounded-[13px] border border-transparent bg-[#F2F4F6] pl-10 pr-3 text-[15px] font-medium text-[#191F28] outline-none transition-all placeholder:font-normal placeholder:text-[#8B95A1] focus:border-[#3182F6] focus:bg-white focus:ring-[3px] focus:ring-[#3182F6]/12"
                />
              </div>
              <Button type="submit" variant="primary" size="md" className="h-11 px-4">
                검색
              </Button>
            </form>
          </section>

          {!searchedQuery && !loading && (
            <EmptyState
              message="어떤 소비를 찾고 계신가요?"
              submessage="메모 키워드를 입력하면 전체 기록에서 바로 찾아드려요"
            />
          )}

          {loading && (
            <div className="clarity-card rounded-[24px] p-10 text-center">
              <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-[#3182F6] border-t-transparent" />
              <p className="text-[13.5px] font-medium text-[#6B7684]">기록을 검색하고 있어요...</p>
            </div>
          )}

          {!loading && error && (
            <div className="clarity-card rounded-[24px] p-8 text-center">
              <p className="text-[14px] font-semibold text-[#F04452]">{error}</p>
              <Button
                variant="primary"
                size="md"
                onClick={() => void executeSearch(searchedQuery || queryInput)}
                className="mt-4"
              >
                다시 시도
              </Button>
            </div>
          )}

          {!loading && !error && searchedQuery && records.length === 0 && (
            <EmptyState
              message={`"${searchedQuery}" 일치 기록 없음`}
              submessage="다른 키워드로 다시 검색해보세요"
            />
          )}

          {!loading && records.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between px-1">
                <h2 className="text-[13.5px] font-bold text-[#4E5968]">
                  “{searchedQuery}” 검색 결과
                </h2>
                <span className="text-[12px] font-semibold tabular-nums text-[#8B95A1]">
                  {totalCount.toLocaleString()}건
                </span>
              </div>

              <div className="space-y-5">
                {groupedRecords.map(([date, dateRecords]) => (
                  <div key={date}>
                    <h3 className="mb-2 px-2 text-[12.5px] font-bold text-[#4E5968]">{formatDate(date)}</h3>
                    <div className="clarity-card divide-y divide-[#F2F4F6] overflow-hidden rounded-[22px]">
                      {dateRecords.map((record) => (
                        <RecordListItem
                          key={record.id}
                          record={record}
                          onClick={(rec) => void openDetailEntry({ editRecord: rec })}
                          variant="archive"
                          isGrouped
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div ref={observerTarget} className="h-10" />

              {loadingMore && (
                <div className="py-3 text-center text-[13px] font-medium text-[#8B95A1]">더 불러오는 중...</div>
              )}
            </section>
          )}
        </PageReveal>
      </main>
    </div>
  );
}

export default Search;
