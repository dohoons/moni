import { useState, useMemo, useRef, useEffect, useEffectEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { overlay } from 'overlay-kit';
import { api, type Template } from '../services/api';
import { useRecordsController } from '../hooks/useRecordsController';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useAuth } from '../contexts/AuthContext';
import SmartEntry from '../components/SmartEntry';
import DetailEntry, { type Record } from '../components/DetailEntry';
import RecordListItem from '../components/RecordListItem';
import SkeletonItem from '../components/SkeletonItem';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';
import SyncIndicator from '../components/SyncIndicator';
import SyncQueueModal from '../components/SyncQueueModal';
import ChangeHistoryModal from '../components/ChangeHistoryModal';
import SettingsModal from '../components/SettingsModal';
import { useTemplatePicker } from '../components/TemplatePickerModal';
import { useTemplateSave } from '../components/TemplateSaveModal';
import { IconButton } from '../components/Button';
import { PageReveal } from '../components/MotionPrimitives';
import type { ParsedInput } from '../lib/parser';
import { getTodayDate, formatDate } from '../lib/date';
import { showAlert, showConfirm } from '../services/message-dialog';

const PAGE_SIZE = 40;
type RecordWithMeta = Record & { _isSaving?: boolean; _original?: Record };

function dedupeRecordsById(list: RecordWithMeta[]): RecordWithMeta[] {
  const seen = new Set<string>();
  const result: RecordWithMeta[] = [];
  for (const record of list) {
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    result.push(record);
  }
  return result;
}

function Home() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { logout } = useAuth();
  const [loadingMore, setLoadingMore] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [quickParsed, setQuickParsed] = useState<ParsedInput | null>(null);
  const [quickEntryResetSignal, setQuickEntryResetSignal] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [bottomTriggerMargin, setBottomTriggerMargin] = useState(0);
  const headerRef = useRef<HTMLElement>(null);
  const [titleBarBottom, setTitleBarBottom] = useState(60);
  const scrollAnchorRef = useRef<{ id: string; top: number } | null>(null);
  const inFlightCreatesRef = useRef<Map<string, RecordWithMeta>>(new Map());
  const loadingMoreRef = useRef(false);

  const observerTarget = useRef<HTMLDivElement>(null);

  const {
    createRecord,
    updateRecord,
    deleteRecord,
    restoreHistory,
    toSnapshot,
    isOnline,
    pendingCount,
  } = useRecordsController();

  const { openTemplatePickerModal } = useTemplatePicker();
  const { openTemplateSaveModal } = useTemplateSave();

  const captureScrollAnchor = () => {
    const headerBottom = headerRef.current?.getBoundingClientRect().bottom ?? 0;
    const elements = document.querySelectorAll<HTMLElement>('[data-record-id]');

    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      if (rect.bottom > headerBottom + 8 && rect.top < window.innerHeight) {
        const id = element.dataset.recordId;
        if (id) {
          scrollAnchorRef.current = { id, top: rect.top };
        }
        return;
      }
    }
  };

  const restoreScrollAnchor = () => {
    const anchor = scrollAnchorRef.current;
    if (!anchor) return;

    const restore = () => {
      const target = document.querySelector<HTMLElement>(`[data-record-id="${anchor.id}"]`);
      if (!target) return;
      const currentTop = target.getBoundingClientRect().top;
      const delta = currentTop - anchor.top;
      if (Math.abs(delta) > 1) {
        window.scrollBy({ top: delta });
      }
    };

    requestAnimationFrame(() => {
      restore();
      requestAnimationFrame(() => {
        restore();
        scrollAnchorRef.current = null;
      });
    });
  };

  const {
    data: records = [],
    isPending,
    isFetching,
    error,
    refetch: loadRecords,
  } = useQuery<RecordWithMeta[]>({
    queryKey: ['records'],
    queryFn: async () => {
      const response = await api.getRecords({ limit: PAGE_SIZE });
      const serverRecords = response.data || [];
      if (response.page) {
        setCursor(response.page.hasMore ? response.page.nextCursor : null);
      } else if (serverRecords.length === PAGE_SIZE) {
        const lastRecord = serverRecords[serverRecords.length - 1];
        setCursor(`${lastRecord.date}|${lastRecord.id}`);
      } else {
        setCursor(null);
      }

      if (inFlightCreatesRef.current.size === 0) {
        return serverRecords;
      }

      const serverIds = new Set(serverRecords.map((r) => r.id));
      const preserved: RecordWithMeta[] = [];
      for (const [tempKey, rec] of inFlightCreatesRef.current.entries()) {
        if (serverIds.has(rec.id)) {
          inFlightCreatesRef.current.delete(tempKey);
          continue;
        }
        preserved.push(rec);
        if (!rec._isSaving) {
          inFlightCreatesRef.current.delete(tempKey);
        }
      }

      return dedupeRecordsById([...preserved, ...serverRecords]);
    },
    staleTime: 1 * 60 * 1000,
  });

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
    setIsRefreshing,
  });

  useQuery({
    queryKey: ['templates'],
    queryFn: async () => {
      const response = await api.getTemplates();
      return response.data || [];
    },
    staleTime: 5 * 60 * 1000,
  });

  const groupedRecords = useMemo(() => {
    const groups: { [key: string]: RecordWithMeta[] } = {};
    records.forEach((record) => {
      if (!groups[record.date]) {
        groups[record.date] = [];
      }
      groups[record.date].push(record);
    });
    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [records]);

  const loadMore = useEffectEvent(async () => {
    if (loadingMoreRef.current || !cursor) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const response = await api.getRecords({ limit: PAGE_SIZE, cursor });
      const nextRecords = response.data || [];
      if (nextRecords.length > 0) {
        if (response.page) {
          setCursor(response.page.hasMore ? response.page.nextCursor : null);
        } else {
          const lastRecord = nextRecords[nextRecords.length - 1];
          setCursor(nextRecords.length === PAGE_SIZE ? `${lastRecord.date}|${lastRecord.id}` : null);
        }
        queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) =>
          dedupeRecordsById([...old, ...nextRecords])
        );
      } else {
        setCursor(null);
      }
    } catch (error) {
      console.error('Failed to load more records:', error);
      setCursor(null);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  });

  const tryLoadMoreIfNeeded = useEffectEvent(() => {
    if (!observerTarget.current || loadingMoreRef.current || !cursor) return;

    const rect = observerTarget.current.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;

    if (rect.top <= viewportHeight + bottomTriggerMargin) {
      void loadMore();
    }
  });

  useEffect(() => {
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.left = '0';
    probe.style.bottom = '0';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.paddingBottom = 'var(--sab, env(safe-area-inset-bottom, 0px))';

    document.body.appendChild(probe);
    const measured = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
    document.body.removeChild(probe);

    setBottomTriggerMargin(Math.max(0, Math.round(measured)));
  }, []);

  useEffect(() => {
    const target = observerTarget.current;
    if (!target || !cursor) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingMoreRef.current) {
          void loadMore();
        }
      },
      {
        threshold: 0,
        rootMargin: `0px 0px ${bottomTriggerMargin}px 0px`,
      }
    );

    observer.observe(target);

    return () => {
      observer.unobserve(target);
    };
  }, [cursor, loadingMore, bottomTriggerMargin]);

  useEffect(() => {
    const onScrollOrResize = () => {
      tryLoadMoreIfNeeded();
    };

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    window.addEventListener('orientationchange', onScrollOrResize, { passive: true });

    onScrollOrResize();

    return () => {
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('orientationchange', onScrollOrResize);
    };
  }, []);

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

  const handleLogout = async () => {
    if (!(await showConfirm('로그아웃하시겠습니까?', { primaryLabel: '로그아웃', tone: 'danger' }))) {
      return;
    }
    await logout();
    navigate('/login', { replace: true });
  };

  const handleEntrySubmit = async (parsed: ParsedInput, templateUseId: string | null = null) => {
    setQuickParsed(null);
    setQuickEntryResetSignal((prev) => prev + 1);

    const date = getTodayDate();
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const resolvedCategory = parsed.category || (parsed.amount < 0 ? '식비' : null);

    const optimisticRecord: RecordWithMeta = {
      id: tempId,
      date,
      amount: parsed.amount,
      memo: parsed.memo || '',
      note: parsed.note || '',
      method: parsed.method || null,
      category: resolvedCategory,
      created: new Date().toISOString(),
    };

    const savingRecord: RecordWithMeta = { ...optimisticRecord, _isSaving: true };
    inFlightCreatesRef.current.set(tempId, savingRecord);

    if (queryClient.getQueryData<RecordWithMeta[]>(['records']) !== undefined) {
      await queryClient.cancelQueries({ queryKey: ['records'] });
      queryClient.setQueryData<RecordWithMeta[]>(['records'], (old = []) =>
        dedupeRecordsById([savingRecord, ...old])
      );
    }

    try {
      const result = await createRecord({
        parsed,
        date,
        tempId,
        historyAfterSnapshot: toSnapshot(optimisticRecord),
      });

      if (result.createdId) {
        const completedRecord: RecordWithMeta = {
          ...optimisticRecord,
          id: result.createdId,
          _isSaving: false,
        };
        const hasCache = queryClient.getQueryData<RecordWithMeta[]>(['records']) !== undefined;
        if (hasCache) {
          inFlightCreatesRef.current.delete(tempId);
          queryClient.setQueryData<RecordWithMeta[]>(['records'], (old = []) => {
            const hasTemp = old.some((r) => r.id === tempId);
            const updated = hasTemp
              ? old.map((r) => (r.id === tempId ? completedRecord : r))
              : [completedRecord, ...old];
            return dedupeRecordsById(updated);
          });
        } else {
          inFlightCreatesRef.current.set(tempId, completedRecord);
        }
      } else if (result.queued) {
        inFlightCreatesRef.current.delete(tempId);
        if (queryClient.getQueryData<RecordWithMeta[]>(['records']) !== undefined) {
          queryClient.setQueryData<RecordWithMeta[]>(['records'], (old = []) =>
            old.map((r) => (r.id === tempId ? { ...r, _isSaving: false } : r))
          );
        }
      }

      if (templateUseId) {
        void (async () => {
          try {
            await api.markTemplateUsed(templateUseId);
            await queryClient.invalidateQueries({ queryKey: ['templates'] });
          } catch (templateError) {
            console.error('Failed to mark template used:', templateError);
          }
        })();
      }

      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }
    } catch (error) {
      console.error('Failed to create record:', error);
      await showAlert('기록 저장에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      inFlightCreatesRef.current.delete(tempId);
      queryClient.setQueryData(['records'], (old: Record[] = []) => {
        return old.filter(r => r.id !== tempId);
      });
    }
  };

  const handleUpdate = async (id: string, parsed: Partial<ParsedInput>, date: string) => {
    captureScrollAnchor();
    await queryClient.cancelQueries({ queryKey: ['records'] });
    const currentRecords = queryClient.getQueryData<RecordWithMeta[]>(['records']);
    const targetRecord = currentRecords?.find((record) => record.id === id);
    const beforeSnapshot = targetRecord ? toSnapshot(targetRecord) : null;

    queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
      return old.map(r => {
        if (r.id === id) {
          return {
            ...r,
            _original: { ...r },
            amount: parsed.amount !== undefined ? parsed.amount : r.amount,
            memo: parsed.memo !== undefined ? (parsed.memo || '') : r.memo,
            note: parsed.note !== undefined ? (parsed.note || '') : (r.note || ''),
            method: parsed.method !== undefined ? parsed.method : r.method,
            category: parsed.category !== undefined ? parsed.category : r.category,
            date,
            _isSaving: true,
          };
        }
        return r;
      });
    });

    try {
      const result = await updateRecord(id, parsed, date, beforeSnapshot);

      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
        return old.map(r => r.id === id ? { ...r, _isSaving: false, _original: undefined } : r);
      });

      restoreScrollAnchor();
    } catch (error) {
      console.error('Failed to update record:', error);
      await showAlert('기록 수정에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
        return old.map(r => r._original && r.id === id ? r._original : r);
      });
      restoreScrollAnchor();
    }
  };

  const handleDelete = async (id: string) => {
    await queryClient.cancelQueries({ queryKey: ['records'] });
    const currentRecords = queryClient.getQueryData<RecordWithMeta[]>(['records']);
    const targetRecord = currentRecords?.find((record) => record.id === id);
    const beforeSnapshot = targetRecord ? toSnapshot(targetRecord) : null;

    queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
      return old.map(r => r.id === id ? { ...r, _original: { ...r }, _isSaving: true } : r);
    });

    try {
      const result = await deleteRecord(id, beforeSnapshot);

      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      queryClient.setQueryData(['records'], (old: Record[] = []) => {
        return old.filter(r => r.id !== id);
      });
    } catch (error) {
      console.error('Failed to delete record:', error);
      await showAlert('기록 삭제에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
        return old.map(r => r._original && r.id === id ? { ...r._original, _isSaving: false } : r);
      });
    }
  };

  const openDetailEntry = ({
    editRecord = null,
    initialParsed = null,
    initialTemplate = null,
    templateUseId = null,
  }: {
    editRecord?: Record | null;
    initialParsed?: ParsedInput | null;
    initialTemplate?: Template | null;
    templateUseId?: string | null;
  } = {}) =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <DetailEntry
        isOpen={isOpen}
        editRecord={editRecord}
        initialParsed={editRecord ? null : initialParsed}
        initialTemplate={editRecord ? null : initialTemplate}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onSubmit={(parsed) => {
          close(undefined);
          void handleEntrySubmit(parsed, templateUseId);
        }}
        onUpdate={(id, parsed, date) => {
          close(undefined);
          void handleUpdate(id, parsed, date);
        }}
        onDelete={(id) => {
          close(undefined);
          void handleDelete(id);
        }}
        openTemplateSaveModal={openTemplateSaveModal}
      />
    ));

  const handleRecordClick = (record: Record) => {
    setQuickParsed(null);
    void openDetailEntry({ editRecord: record });
  };

  const handleOpenTemplatePicker = async () => {
    const selectedTemplate = await openTemplatePickerModal();

    if (!selectedTemplate) return;

    setQuickParsed(null);
    void openDetailEntry({
      initialTemplate: selectedTemplate,
      templateUseId: selectedTemplate.id,
    });
  };

  const openSyncQueueModal = () =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <SyncQueueModal
        isOpen={isOpen}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onRecordsUpdated={loadRecords}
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

  const openSettingsModal = () =>
    overlay.openAsync<void>(({ isOpen, close, unmount }) => (
      <SettingsModal
        isOpen={isOpen}
        onClose={() => close(undefined)}
        onAfterClose={unmount}
        onDataImported={async () => {
          await loadRecords();
        }}
      />
    ));

  return (
    <div className="min-h-[100dvh] bg-[#F2F4F6]">
      {/* Frosted Cool-Light Header with Frameless Action Icons */}
      <header ref={headerRef} className="clarity-header-glass safe-area-top fixed left-0 right-0 top-0 z-20">
        <div className="safe-area-x mx-auto flex h-[3.5rem] max-w-2xl items-center justify-between sm:px-6">
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-extrabold leading-none tracking-[-0.035em] text-[#191F28]">Moni</h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                isOnline
                  ? 'bg-[#E6F9F1] text-[#028A54]'
                  : 'bg-[#FFEBEE] text-[#E02E3D]'
              }`}
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className={`block h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-[#03B26C]' : 'bg-[#F04452]'}`} />
                {isOnline && <span className="animate-soft-ring absolute inset-0 rounded-full bg-[#03B26C]" />}
              </span>
              {isOnline ? '실시간' : '오프라인'}
            </span>
          </div>

          <div className="-mr-1.5 flex items-center gap-0.5">
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void handleManualRefresh()}
              disabled={isRefreshing || (isFetching && !isPending)}
              aria-label={isRefreshing || (isFetching && !isPending) ? '새로고침 중' : '새로고침'}
            >
              <motion.svg
                animate={isRefreshing || (isFetching && !isPending) ? { rotate: 360 } : { rotate: 0 }}
                transition={isRefreshing || (isFetching && !isPending) ? { repeat: Infinity, duration: 0.85, ease: 'linear' } : { duration: 0.25 }}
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
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void openSettingsModal()}
              aria-label="데이터 및 API 설정"
            >
              <svg className="h-[19px] w-[19px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.85} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.85} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </IconButton>
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void handleLogout()}
              aria-label="로그아웃"
              className="hover:text-[#F04452]"
            >
              <svg className="h-[19px] w-[19px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.85} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </IconButton>
          </div>
        </div>
      </header>

      {/* Main Content */}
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
                  <span
                    className={`block h-3.5 w-3.5 rounded-full border-2 border-[#3182F6] border-t-transparent ${
                      isRefreshing ? 'animate-spin' : ''
                    }`}
                    style={!isRefreshing ? { transform: `rotate(${pullDistance * 4}deg)` } : undefined}
                  />
                  <span>
                    {isRefreshing
                      ? '최신 내역 불러오는 중...'
                      : pullDistance >= 56
                        ? '놓으면 새로고침'
                        : '아래로 당겨서 새로고침'}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {pendingCount > 0 && (
            <SyncIndicator onRecordsUpdated={loadRecords} onQueueOpen={() => void openSyncQueueModal()} />
          )}

          {/* Quick Entry Composer */}
          <section className="mb-6">
            <SmartEntry
              key={quickEntryResetSignal}
              onSubmit={handleEntrySubmit}
              onParsedChange={setQuickParsed}
              onOpenTemplates={() => void handleOpenTemplatePicker()}
              onOpenDetail={() => {
                void openDetailEntry({ initialParsed: quickParsed });
              }}
            />
          </section>

          {/* Recent Records Section */}
          <section>
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2 className="text-[13.5px] font-bold tracking-[-0.01em] text-[#4E5968]">최근 기록</h2>
              {records.length > 0 && (
                <span className="text-[12px] font-medium tabular-nums text-[#8B95A1]">
                  {records.length}건 표시 중
                </span>
              )}
            </div>

            {isPending && !records.length ? (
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
            ) : error && !records.length ? (
              <ErrorState message={error.message} onRetry={() => void handleManualRefresh()} />
            ) : !records.length ? (
              <EmptyState message="아직 기록이 없어요" submessage="위 입력창에 '5000 커피'처럼 가볍게 적어보세요" />
            ) : (
              <div className="space-y-5">
                {groupedRecords.map(([date, dateRecords]) => {
                  const dailyNet = dateRecords.reduce((sum, rec) => sum + rec.amount, 0);
                  return (
                    <div key={date}>
                      {/* Sticky Date Header with Daily Subtotal */}
                      <div
                        className="sticky z-[5] -mx-1 mb-2 flex items-center justify-between bg-[#F2F4F6]/92 px-2 py-1.5 backdrop-blur-md"
                        style={{ top: `${titleBarBottom}px` }}
                      >
                        <h3 className="text-[12.5px] font-bold tracking-[-0.01em] text-[#4E5968]">
                          {formatDate(date)}
                        </h3>
                        <span
                          className={`text-[12px] font-semibold tabular-nums ${
                            dailyNet > 0 ? 'text-[#03B26C]' : 'text-[#8B95A1]'
                          }`}
                        >
                          {dailyNet > 0 ? '+' : ''}
                          {dailyNet.toLocaleString()}원
                        </span>
                      </div>

                      {/* Clean Borderless Grouped White Card */}
                      <div className="clarity-card divide-y divide-[#F2F4F6] overflow-hidden rounded-[22px]">
                        {dateRecords.map((record) => (
                          <RecordListItem
                            key={record.id}
                            dataRecordId={record.id}
                            record={record}
                            onClick={handleRecordClick}
                            variant="home"
                            isGrouped
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                <div ref={observerTarget} className="py-5">
                  {loadingMore && (
                    <div className="clarity-card divide-y divide-[#F2F4F6] overflow-hidden rounded-[22px]">
                      <SkeletonItem />
                      <SkeletonItem />
                    </div>
                  )}
                  {!cursor && records.length > 0 && !loadingMore && (
                    <p className="text-center text-[12px] font-medium text-[#8B95A1]">
                      모든 기록을 불러왔습니다
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        </PageReveal>
      </main>
    </div>
  );
}

export default Home;
