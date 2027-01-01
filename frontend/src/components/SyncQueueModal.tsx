import { useState, useEffect } from 'react';
import { api } from '../services/api';
import { getPendingRecords, clearPendingRecords, removePendingRecordByIndex, getPendingRecordByIndex, removePendingRecord, updateLastSyncTime, isOnline } from '../services/sync';
import type { PendingRecord } from '../services/sync';
import { showAlert, showConfirm } from '../services/message-dialog';
import { getTodayDate } from '../lib/date';
import ModalShell from './ModalShell';
import { Button, IconButton } from './Button';

interface SyncQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  onRecordsUpdated?: () => void;
}

function SyncQueueModal({ isOpen, onClose, onAfterClose, onRecordsUpdated }: SyncQueueModalProps) {
  const [records, setRecords] = useState(getPendingRecords());
  const [syncingIndex, setSyncingIndex] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setRecords(getPendingRecords());
    }
  }, [isOpen]);

  const refreshRecords = () => {
    setRecords(getPendingRecords());
  };

  const handleSyncOne = async (index: number) => {
    if (!isOnline()) {
      await showAlert('오프라인 상태입니다. 네트워크 연결을 확인해주세요.');
      return;
    }

    const record = getPendingRecordByIndex(index);
    if (!record) return;

    setSyncingIndex(index);

    try {
      if (record.action === 'delete') {
        await api.deleteRecord(record.id);
      } else if (record.action === 'update') {
        await api.updateRecord(record.id, {
          amount: record.data.amount,
          date: record.data.date,
          memo: record.data.memo ?? null,
          note: record.data.note,
          method: record.data.method ?? null,
          category: record.data.category ?? null,
        });
      } else {
        await api.createRecord({
          amount: record.data.amount ?? 0,
          date: record.data.date ?? getTodayDate(),
          memo: record.data.memo ?? null,
          note: record.data.note,
          method: record.data.method ?? null,
          category: record.data.category ?? null,
        });
      }

      removePendingRecord(record.id);
      updateLastSyncTime();
      refreshRecords();
      onRecordsUpdated?.();
    } catch (error) {
      console.error('Failed to sync record:', error);
      await showAlert(`동기화 실패: ${error instanceof Error ? error.message : '알 수 없는 오류'}`);
    } finally {
      setSyncingIndex(null);
    }
  };

  const handleRemove = (index: number) => {
    removePendingRecordByIndex(index);
    refreshRecords();
    onRecordsUpdated?.();
  };

  const handleClearAll = async () => {
    if (
      await showConfirm('모든 대기 작업을 취소하시겠습니까?', {
        primaryLabel: '전체 취소',
        secondaryLabel: '닫기',
        tone: 'danger',
      })
    ) {
      clearPendingRecords();
      refreshRecords();
      onRecordsUpdated?.();
    }
  };

  const getActionBadge = (action?: string) => {
    switch (action) {
      case 'create':
        return { label: '새 기록', cls: 'bg-[#E6F9F1] text-[#028A54]' };
      case 'update':
        return { label: '수정', cls: 'bg-[#E8F3FF] text-[#1B64DA]' };
      case 'delete':
        return { label: '삭제', cls: 'bg-[#FFEBEE] text-[#E02E3D]' };
      default:
        return { label: '기록', cls: 'bg-[#F2F4F6] text-[#4E5968]' };
    }
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    return `${date.getMonth() + 1}월 ${date.getDate()}일`;
  };

  const renderRecordDetails = (record: PendingRecord) => {
    const { data } = record;
    const amount = data.amount ?? 0;

    return (
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-[14.5px] font-semibold text-[#191F28]">
            {data.memo || (record.action === 'delete' ? '기록 삭제 요청' : '메모 없음')}
          </p>
          {data.amount !== undefined && (
            <span className={`shrink-0 text-[14.5px] font-bold tabular-nums ${amount > 0 ? 'text-[#03B26C]' : 'text-[#191F28]'}`}>
              {amount > 0 ? '+' : ''}{amount.toLocaleString()}원
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#6B7684]">
          {data.date && <span className="tabular-nums">{formatDate(data.date)}</span>}
          {data.category && (
            <span className="rounded-[6px] bg-[#E8F3FF] px-1.5 py-0.5 font-medium text-[#1B64DA]">
              {data.category}
            </span>
          )}
          {data.method && (
            <span className="rounded-[6px] bg-[#F2F4F6] px-1.5 py-0.5 font-medium text-[#4E5968]">
              {data.method}
            </span>
          )}
        </div>
      </div>
    );
  };

  const formatTimestamp = (timestamp: number) => {
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (days > 0) return `${days}일 전`;
    if (hours > 0) return `${hours}시간 전`;
    if (minutes > 0) return `${minutes}분 전`;
    return '방금 전';
  };

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      adjustForViewport
      pullToClose
    >
      <ModalShell.SheetHandle />
      <div className="flex items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <div>
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">
            동기화 대기열 <span className="tabular-nums text-[#3182F6]">({records.length})</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[#6B7684]">네트워크가 복구되면 자동으로 반영돼요</p>
        </div>
        <IconButton
          variant="tonal"
          size="xs"
          onClick={onClose}
          aria-label="닫기"
          className="rounded-full"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </IconButton>
      </div>

      <ModalShell.Body safeAreaBottom={records.length === 0} className="px-5 py-4">
        {records.length === 0 ? (
          <div className="rounded-[18px] bg-[#F7F8FA] py-10 text-center text-[13.5px] text-[#6B7684]">
            대기 중인 작업이 없습니다.
          </div>
        ) : (
          <div className="space-y-2.5">
            {records.map((record, index) => {
              const isSyncing = syncingIndex === index;
              const badge = getActionBadge(record.action);
              return (
                <div
                  key={record.id}
                  className="rounded-[18px] bg-[#F7F8FA] p-4"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-[7px] px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-[11.5px] tabular-nums text-[#8B95A1]">
                        {formatTimestamp(record.timestamp)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="primary"
                        size="xs"
                        loading={isSyncing}
                        disabled={isSyncing || !isOnline()}
                        onClick={() => handleSyncOne(index)}
                      >
                        {isSyncing ? '동기화 중' : '동기화'}
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => handleRemove(index)}
                      >
                        취소
                      </Button>
                    </div>
                  </div>
                  {renderRecordDetails(record)}
                </div>
              );
            })}
          </div>
        )}
      </ModalShell.Body>

      {records.length > 0 && (
        <ModalShell.Footer className="px-5">
          <Button variant="weak-danger" size="lg" fullWidth onClick={handleClearAll}>
            대기 작업 모두 취소
          </Button>
        </ModalShell.Footer>
      )}
    </ModalShell>
  );
}

export default SyncQueueModal;
