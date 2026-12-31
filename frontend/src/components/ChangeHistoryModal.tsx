import { useEffect, useState } from 'react';
import {
  clearChangeHistory,
  getChangeHistory,
  HISTORY_FIELD_LABELS,
  removeChangeHistoryEntry,
  type ChangeHistoryEntry,
  type HistoryField,
} from '../services/change-history';
import { showAlert, showConfirm } from '../services/message-dialog';
import ModalShell from './ModalShell';
import { Button, IconButton } from './Button';

interface ChangeHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  onRestore: (entry: ChangeHistoryEntry) => Promise<void>;
}

function ChangeHistoryModal({ isOpen, onClose, onAfterClose, onRestore }: ChangeHistoryModalProps) {
  const [entries, setEntries] = useState<ChangeHistoryEntry[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setEntries(getChangeHistory());
    }
  }, [isOpen]);

  const handleRestore = async (entry: ChangeHistoryEntry) => {
    setRestoringId(entry.id);
    try {
      await onRestore(entry);
      setEntries(getChangeHistory());
      onClose();
    } catch (error) {
      await showAlert(error instanceof Error ? error.message : '복원에 실패했습니다.');
    } finally {
      setRestoringId(null);
    }
  };

  const handleClear = async () => {
    if (
      await showConfirm('변경 이력을 모두 삭제하시겠습니까?', {
        primaryLabel: '전체 삭제',
        secondaryLabel: '취소',
        tone: 'danger',
      })
    ) {
      clearChangeHistory();
      setEntries([]);
    }
  };

  const handleDeleteEntry = async (entry: ChangeHistoryEntry) => {
    const confirmed = await showConfirm('이 변경 이력을 삭제하시겠습니까?', {
      primaryLabel: '삭제',
      secondaryLabel: '취소',
      tone: 'danger',
    });

    if (!confirmed) return;

    setDeletingId(entry.id);
    try {
      removeChangeHistoryEntry(entry.id);
      setEntries(getChangeHistory());
    } finally {
      setDeletingId(null);
    }
  };

  const renderActionStyle = (action: ChangeHistoryEntry['action']) => {
    if (action === 'create') return { label: '추가', cls: 'bg-[#E6F9F1] text-[#028A54]' };
    if (action === 'update') return { label: '수정', cls: 'bg-[#E8F3FF] text-[#1B64DA]' };
    return { label: '삭제', cls: 'bg-[#FFEBEE] text-[#E02E3D]' };
  };

  const formatFieldValue = (field: HistoryField, value: unknown) => {
    if (field === 'amount') {
      const amount = Number(value || 0);
      return `${amount.toLocaleString()}원`;
    }
    if (field === 'date') {
      const date = typeof value === 'string' ? value : '';
      if (!date) return '-';
      return date;
    }
    if (value === null || value === undefined || value === '') return '-';
    return String(value);
  };

  const formatHistoryDate = (isoString: string) => {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;

    const year = String(date.getFullYear()).slice(-2);
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}.${month}.${day} ${hours}:${minutes}`;
  };

  const getFieldDiffLines = (entry: ChangeHistoryEntry) => {
    if (!entry.before || !entry.after) return [];

    return entry.changedFields
      .filter((field): field is HistoryField => field in HISTORY_FIELD_LABELS)
      .map((field) => {
        const beforeValue = formatFieldValue(field, entry.before?.[field]);
        const afterValue = formatFieldValue(field, entry.after?.[field]);
        return `${HISTORY_FIELD_LABELS[field]}: ${beforeValue} → ${afterValue}`;
      });
  };

  const canRestore = (entry: ChangeHistoryEntry) => {
    if (entry.action === 'delete') return !!entry.before;
    if (entry.action === 'update') return !!entry.before;
    return !!entry.after;
  };

  const formattedEntries = entries.slice(0, 100);

  return (
    <ModalShell
      open={isOpen}
      onAfterClose={onAfterClose}
      onBackdropClick={onClose}
      variant="sheet"
      sheetPanelMaxWidthClassName="sm:max-w-lg"
      adjustForViewport
      pullToClose
    >
      <ModalShell.SheetHandle />
      <div className="flex items-center justify-between border-b border-[#F2F4F6] px-5 pb-3.5 pt-2 sm:px-6 sm:py-4">
        <div>
          <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#191F28]">변경 이력</h3>
          <p className="mt-0.5 text-[12px] text-[#6B7684]">최근 편집 내역을 한 번에 복원할 수 있어요</p>
        </div>
        <div className="flex items-center gap-1.5">
          {formattedEntries.length > 0 && (
            <Button variant="weak-danger" size="xs" onClick={handleClear}>
              전체 삭제
            </Button>
          )}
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
      </div>

      <ModalShell.Body safeAreaBottom className="space-y-2.5 px-5 py-4">
        {formattedEntries.length === 0 ? (
          <div className="rounded-[18px] bg-[#F7F8FA] px-4 py-10 text-center text-[13.5px] text-[#6B7684]">
            저장된 변경 이력이 없습니다.
          </div>
        ) : (
          formattedEntries.map((entry) => {
            const actionStyle = renderActionStyle(entry.action);
            const amount = entry.after?.amount ?? entry.before?.amount ?? 0;
            return (
              <div key={entry.id} className="rounded-[18px] bg-[#F7F8FA] p-4">
                <div className="mb-2.5 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-[7px] px-2 py-0.5 text-[11px] font-semibold ${actionStyle.cls}`}>
                      {actionStyle.label}
                    </span>
                    <p className="text-[12px] tabular-nums text-[#8B95A1]">{formatHistoryDate(entry.createdAt)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <IconButton
                      variant="weak-danger"
                      size="xs"
                      onClick={() => void handleDeleteEntry(entry)}
                      disabled={restoringId === entry.id || deletingId === entry.id}
                      aria-label="변경 이력 삭제"
                      title="삭제"
                    >
                      {deletingId === entry.id ? (
                        <span className="block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : (
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M6 7h12m-9 0V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0 1 12a1 1 0 0 0 1 .917h6a1 1 0 0 0 1-.917L17 7M10 11v6m4-6v6"
                          />
                        </svg>
                      )}
                    </IconButton>
                    <Button
                      variant="weak-primary"
                      size="xs"
                      loading={restoringId === entry.id}
                      onClick={() => void handleRestore(entry)}
                      disabled={!canRestore(entry) || restoringId === entry.id || deletingId === entry.id}
                      aria-label="변경 이력 복원"
                      title="복원"
                      leftIcon={
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 14 4 9l5-5" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 9h8a6 6 0 1 1 0 12h-1" />
                        </svg>
                      }
                    >
                      복원
                    </Button>
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-[14.5px] font-semibold text-[#191F28]">
                    {entry.after?.memo || entry.before?.memo || '(메모 없음)'}
                  </p>
                  <p className={`shrink-0 text-[14.5px] font-bold tabular-nums ${amount > 0 ? 'text-[#03B26C]' : 'text-[#191F28]'}`}>
                    {amount > 0 ? '+' : ''}{amount.toLocaleString()}원
                  </p>
                </div>
                {entry.action === 'update' && getFieldDiffLines(entry).length > 0 ? (
                  <div className="mt-2 space-y-1 rounded-[12px] bg-white px-3 py-2 text-[12px] text-[#4E5968]">
                    {getFieldDiffLines(entry).map((line) => (
                      <p key={line} className="tabular-nums">{line}</p>
                    ))}
                  </div>
                ) : entry.changedFields.length > 0 ? (
                  <p className="mt-1.5 text-[12px] text-[#6B7684]">변경 필드: {entry.changedFields.join(', ')}</p>
                ) : null}
              </div>
            );
          })
        )}
      </ModalShell.Body>
    </ModalShell>
  );
}

export default ChangeHistoryModal;
