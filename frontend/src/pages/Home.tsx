import { useState, useMemo, useRef, useEffect, useEffectEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { overlay } from 'overlay-kit';
import { api, type Template } from '../services/api';
import { useRecordsController } from '../hooks/useRecordsController';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useAuth } from '../contexts/AuthContext';
import SmartEntry from '../components/SmartEntry';
import DetailEntry, { type Record } from '../components/DetailEntry';
import RecordListItem from '../components/RecordListItem';
import SkeletonItem from '../components/SkeletonItem';
import RefreshFab from '../components/RefreshFab';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';
import SyncIndicator from '../components/SyncIndicator';
import SyncQueueModal from '../components/SyncQueueModal';
import ChangeHistoryModal from '../components/ChangeHistoryModal';
import { useTemplatePicker } from '../components/TemplatePickerModal';
import { useTemplateSave } from '../components/TemplateSaveModal';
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
  const [setupRequired, setSetupRequired] = useState(false);
  const [quickParsed, setQuickParsed] = useState<ParsedInput | null>(null);
  const [quickEntryResetSignal, setQuickEntryResetSignal] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [bottomTriggerMargin, setBottomTriggerMargin] = useState(0);
  const [titleBarBottom, setTitleBarBottom] = useState(() => {
    return document.querySelector('header')?.getBoundingClientRect().bottom ?? 76;
  });
  const scrollAnchorRef = useRef<{ id: string; top: number } | null>(null);
  // 진행 중이거나 초기 로딩 중 완료된 낙관적 생성 항목 추적 (tempId -> RecordWithMeta)
  const inFlightCreatesRef = useRef<Map<string, RecordWithMeta>>(new Map());
  const loadingMoreRef = useRef(false);

  // Intersection Observer용 ref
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
    const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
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

  // Records Query - React Query로 캐싱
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
      if (serverRecords.length === PAGE_SIZE) {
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
          // 서버 응답에 이미 포함된 항목은 중복 방지를 위해 제거
          inFlightCreatesRef.current.delete(tempKey);
          continue;
        }
        preserved.push(rec);
        if (!rec._isSaving) {
          // 초기 로딩 중 이미 저장 완료된 항목은 이번 병합으로 캐시에 반영되므로 정리
          inFlightCreatesRef.current.delete(tempKey);
        }
      }

      return dedupeRecordsById([...preserved, ...serverRecords]);
    },
    staleTime: 1 * 60 * 1000, // 1분 캐시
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

  // Templates Query - 템플릿 모달을 위한 미리 로딩
  useQuery({
    queryKey: ['templates'],
    queryFn: async () => {
      const response = await api.getTemplates();
      return response.data || [];
    },
    staleTime: 5 * 60 * 1000, // 5분 캐시
  });

  // 레코드를 일자별로 그룹화
  const groupedRecords = useMemo(() => {
    const groups: { [key: string]: RecordWithMeta[] } = {};
    records.forEach((record) => {
      if (!groups[record.date]) {
        groups[record.date] = [];
      }
      groups[record.date].push(record);
    });
    // 날짜 내림차순 정렬 (최신 날짜 먼저)
    return Object.entries(groups).sort(([a], [b]) => b.localeCompare(a));
  }, [records]);

  // 추가 로드
  const loadMore = useEffectEvent(async () => {
    if (loadingMoreRef.current || !cursor) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const response = await api.getRecords({ limit: PAGE_SIZE, cursor });
      const nextRecords = response.data || [];
      if (nextRecords.length > 0) {
        const lastRecord = nextRecords[nextRecords.length - 1];
        setCursor(nextRecords.length === PAGE_SIZE ? `${lastRecord.date}|${lastRecord.id}` : null);
        // 기존 데이터에 ID 중복 제거 후 추가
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

    // iOS Safari/PWA에서 IntersectionObserver가 늦게 반응하는 경우를 대비한 폴백
    if (rect.top <= viewportHeight + bottomTriggerMargin) {
      void loadMore();
    }
  });

  useEffect(() => {
    // env(safe-area-inset-bottom)을 실제 px 값으로 측정
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.left = '0';
    probe.style.bottom = '0';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.paddingBottom = 'env(safe-area-inset-bottom)';

    document.body.appendChild(probe);
    const measured = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
    document.body.removeChild(probe);

    setBottomTriggerMargin(Math.max(0, Math.round(measured)));
  }, []);

  // Intersection Observer 설정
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
    const updateTitleBarBottom = () => {
      const nextBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 76;
      setTitleBarBottom((prev) => (Math.abs(prev - nextBottom) > 0.5 ? nextBottom : prev));
    };

    updateTitleBarBottom();
    window.addEventListener('resize', updateTitleBarBottom);
    window.addEventListener('orientationchange', updateTitleBarBottom);
    return () => {
      window.removeEventListener('resize', updateTitleBarBottom);
      window.removeEventListener('orientationchange', updateTitleBarBottom);
    };
  }, []);

  const handleSetup = async () => {
    try {
      const response = await api.setup();
      if (response.success) {
        await showAlert('Google 시트가 생성되었습니다!');
        setSetupRequired(false);
        await loadRecords();
      }
    } catch (error) {
      console.error('Setup failed:', error);
      await showAlert('설정에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
    }
  };

  const handleLogout = async () => {
    if (!(await showConfirm('로그아웃하시겠습니까?'))) {
      return;
    }
    logout();
    navigate('/login', { replace: true });
  };

  const handleEntrySubmit = async (parsed: ParsedInput, templateUseId: string | null = null) => {
    // 빠른기록 입력창/파싱 상태 초기화 (상세기록에서 전송한 경우 포함)
    setQuickParsed(null);
    setQuickEntryResetSignal((prev) => prev + 1);

    const date = getTodayDate();
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const resolvedCategory = parsed.category || (parsed.amount < 0 ? '식비' : null);

    // 낙관적 업데이트를 위한 레코드 객체 (변경이력용)
    const optimisticRecord: RecordWithMeta = {
      id: tempId,
      date,
      amount: parsed.amount,
      memo: parsed.memo || '',
      method: parsed.method || null,
      category: resolvedCategory,
      created: new Date().toISOString(),
    };

    const savingRecord: RecordWithMeta = { ...optimisticRecord, _isSaving: true };
    inFlightCreatesRef.current.set(tempId, savingRecord);

    // 캐시가 이미 있으면 진행 중이던 백그라운드 재조회를 취소해 낙관적 항목이 덮어써지지 않게 함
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

      // 온라인 상태에서 실제 ID를 받은 경우 즉시 완료 반영 (stale isPending 클로저 대신 최신 캐시 상태 기준)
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
          // 초기 로딩이 아직 진행 중이면 완료 상태로 갱신해 queryFn 병합 시 반영 + 중복 제거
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

      // 템플릿 사용 카운트는 기록 완료 UI를 막지 않도록 백그라운드에서 반영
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
      // 실패 시 진행 중 추적 및 목록에서 제거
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

    // 원본 레코드 저장 (롤백용) + 낙관적 업데이트 즉시 반영
    queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
      return old.map(r => {
        if (r.id === id) {
          return {
            ...r,
            _original: { ...r },
            amount: parsed.amount !== undefined ? parsed.amount : r.amount,
            memo: parsed.memo !== undefined ? (parsed.memo || '') : r.memo,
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

      // 저장 완료 후 로딩 상태 제거
      queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
        return old.map(r => r.id === id ? { ...r, _isSaving: false, _original: undefined } : r);
      });

      restoreScrollAnchor();
    } catch (error) {
      console.error('Failed to update record:', error);
      await showAlert('기록 수정에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      // 실패 시 롤백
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

    // 원본 레코드 저장 (롤백용) + 로딩 상태 표시
    queryClient.setQueryData(['records'], (old: RecordWithMeta[] = []) => {
      return old.map(r => r.id === id ? { ...r, _original: { ...r }, _isSaving: true } : r);
    });

    try {
      const result = await deleteRecord(id, beforeSnapshot);

      if (result.queued) {
        await showAlert('오프라인 상태입니다. 동기화 대기열에 추가되었습니다.');
      }

      // 성공 시 목록에서 완전히 제거
      queryClient.setQueryData(['records'], (old: Record[] = []) => {
        return old.filter(r => r.id !== id);
      });
    } catch (error) {
      console.error('Failed to delete record:', error);
      await showAlert('기록 삭제에 실패했습니다: ' + (error instanceof Error ? error.message : '알 수 없는 오류'));
      // 실패 시 롤백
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

  if (setupRequired) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <h1 className="mb-2 text-3xl font-bold text-gray-900">Moni</h1>
            <p className="text-gray-600">Google 시트를 생성해야 합니다</p>
          </div>

          <div className="overflow-hidden rounded-2xl bg-white shadow-lg">
            <div className="p-8 text-center">
              <div className="mb-6 flex justify-center">
                <div className="rounded-full bg-blue-100 p-4">
                  <svg className="h-8 w-8 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
              </div>

              <button
                onClick={handleSetup}
                disabled={isPending}
                className="w-full rounded-xl bg-blue-600 px-6 py-4 font-medium text-white transition-all hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-blue-400"
              >
                {isPending ? '생성 중...' : '시트 생성'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="fixed left-0 right-0 top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur safe-area-top">
        <div className="mx-auto max-w-2xl px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">Moni</h1>
                <div className="relative">
                  <span
                    className={`block h-2 w-2 rounded-full ${
                      isOnline ? 'bg-green-500' : 'bg-red-500'
                    }`}
                  />
                  {isOnline && (
                    <span className="absolute inset-0 block h-2 w-2 animate-ping rounded-full bg-green-400 opacity-75" />
                  )}
                </div>
                <span className="text-xs text-gray-400">
                  {isOnline ? '온라인' : '오프라인'}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => navigate('/search')}
                aria-label="검색"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-700 transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35m1.85-4.65a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </button>
              <button
                onClick={() => navigate('/archive')}
                aria-label="월별 보기"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-700 transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </button>
              <button
                onClick={() => navigate('/stats')}
                aria-label="통계 보기"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-700 transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              </button>
              <button
                onClick={handleLogout}
                aria-label="로그아웃"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 text-gray-700 transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className="mx-auto max-w-2xl px-4 safe-area-header pb-24 sm:px-6"
        onTouchStart={handleMainTouchStart}
        onTouchMove={handleMainTouchMove}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={handleMainTouchEnd}
      >
        {(pullDistance > 0 || (isRefreshing && refreshSource === 'pull')) && (
          <div className="mb-3 flex justify-center">
            <div className="rounded-full bg-white px-3 py-1 text-xs font-medium text-gray-600 shadow-sm">
              {isRefreshing
                ? '새로고침 중...'
                : pullDistance >= 56
                  ? '손을 놓으면 새로고침'
                  : '아래로 당겨서 새로고침'}
            </div>
          </div>
        )}
        {pendingCount > 0 && (
          <SyncIndicator onRecordsUpdated={loadRecords} onQueueOpen={() => void openSyncQueueModal()} />
        )}

        {/* Quick Entry Section */}
        <section className="mb-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">빠른 기록</h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleOpenTemplatePicker()}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-700 transition-all hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
              >
                템플릿
              </button>
              <button
                onClick={() => {
                  void openDetailEntry({ initialParsed: quickParsed });
                }}
                className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 transition-all hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                상세 기록
              </button>
            </div>
          </div>
          <SmartEntry
            key={quickEntryResetSignal}
            onSubmit={handleEntrySubmit}
            onParsedChange={setQuickParsed}
          />
        </section>

        {/* Recent Records Section */}
        <section>
          <div className="mb-4 flex items-center">
            <div className="flex items-center gap-1.5">
              <h3 className="text-lg font-semibold text-gray-900">최근 기록</h3>
            <button
              onClick={() => void openHistoryModal()}
              aria-label="이력"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-700 transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l2.5 2.5m6.5-2.5a9 9 0 11-3.2-6.9" />
              </svg>
            </button>
            </div>
          </div>
          {isPending && !records.length ? (
            <div className="space-y-6">
              {/* 스켈레톤: 3개 날짜 그룹 */}
              {[1, 2, 3].map((i) => (
                <div key={i}>
                  <div className="mb-3 px-1">
                    <div className="h-4 w-24 animate-pulse rounded bg-gray-200" />
                  </div>
                  <div className="space-y-2">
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
            <EmptyState message="아직 기록이 없습니다." submessage="위에서 첫 기록을 추가해보세요!" />
          ) : (
            <div className="space-y-6">
              {groupedRecords.map(([date, dateRecords]) => (
                <div key={date}>
                  {/* 날짜 소제목 */}
                  <h4
                    className="sticky z-[1] mb-3 -mx-1 bg-gray-50 px-1 py-1 text-sm font-semibold text-gray-500"
                    style={{ top: `${titleBarBottom}px` }}
                  >
                    {formatDate(date)}
                  </h4>
                  {/* 해당 날짜의 레코드들 */}
                  <div className="space-y-2">
                    {dateRecords.map((record) => {
                      return (
                        <RecordListItem
                          key={record.id}
                          dataRecordId={record.id}
                          record={record}
                          onClick={handleRecordClick}
                          variant="home"
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
              {/* Intersection Observer 타겟 + 로딩 표시 */}
              <div ref={observerTarget} className="space-y-2 py-6">
                {loadingMore && (
                  <>
                    {Array.from({ length: 2 }).map((_, i) => (
                      <SkeletonItem key={i} />
                    ))}
                  </>
                )}
                {!cursor && records.length > 0 && !loadingMore && (
                  <p className="text-center text-xs text-gray-400">모든 기록을 불러왔습니다</p>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <RefreshFab isRefreshing={isRefreshing || (isFetching && !isPending)} onRefresh={() => void handleManualRefresh()} />
    </div>
  );
}

export default Home;
