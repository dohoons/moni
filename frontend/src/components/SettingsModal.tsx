import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import ModalShell from './ModalShell';
import { useAuth } from '../contexts/AuthContext';
import {
  api,
  type ActiveSession,
  type ApiRecord,
  type ApiTokenMeta,
  type AuditLogEntry,
  type SheetsBackupStatus,
  type TokenScope,
} from '../services/api';
import { showAlert, showConfirm } from '../services/message-dialog';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  onDataImported?: () => Promise<void> | void;
}

type SettingsTab = 'data' | 'audit' | 'sessions' | 'tokens';
type AuditFilter = 'all' | 'pat' | 'session';

const SCOPE_OPTIONS: Array<{
  value: TokenScope;
  label: string;
  desc: string;
}> = [
  { value: 'read', label: '조회 전용 (read)', desc: '기록·통계·백업 조회 (AI 에이전트/지출 분석용)' },
  { value: 'append', label: '추가 전용 (append)', desc: '새 기록 등록만 가능 (아이폰 단축어/결제 자동 기입용)' },
  { value: 'write', label: '전체 권한 (write)', desc: '조회·등록·수정·삭제 모두 허용 (모든 변경 자동 기록)' },
];

const SCOPE_BADGE_LABELS: Record<TokenScope, string> = {
  read: '조회',
  append: '추가',
  write: '전체',
};

const ACTION_LABELS: Record<AuditLogEntry['action'], string> = {
  create: '생성',
  update: '수정',
  delete: '삭제',
  restore: '복구',
};

function formatDate(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ko-KR', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function summarizeRecord(rec: ApiRecord | null): string {
  if (!rec) return '(없음)';
  const sign = rec.amount > 0 ? '+' : '';
  const amountText = `${sign}${Number(rec.amount).toLocaleString('ko-KR')}원`;
  const parts = [rec.date, amountText, rec.memo || rec.category || ''];
  return parts.filter(Boolean).join(' · ');
}

function renderDeviceIcon(deviceLabel: string) {
  if (/iPhone|Android/i.test(deviceLabel)) {
    return (
      <svg className="h-4 w-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    );
  }
  if (/iPad/i.test(deviceLabel)) {
    return (
      <svg className="h-4 w-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 18h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  );
}

function SettingsModal({ isOpen, onClose, onAfterClose, onDataImported }: SettingsModalProps) {
  const queryClient = useQueryClient();
  const { logout } = useAuth();
  const [activeTab, setActiveTab] = useState<SettingsTab>('data');

  // Google Sheets backup state
  const [isBackingUpSheets, setIsBackingUpSheets] = useState(false);

  // CSV Import state
  const [importTarget, setImportTarget] = useState<'records' | 'templates'>('records');
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Audit filter & restore state
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [restoringAuditId, setRestoringAuditId] = useState<string | null>(null);

  // Active sessions state
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  // PAT creation state
  const [tokenName, setTokenName] = useState('');
  const [selectedScope, setSelectedScope] = useState<TokenScope>('read');
  const [expiresInDays, setExpiresInDays] = useState<string>('365');
  const [isCreatingToken, setIsCreatingToken] = useState(false);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const {
    data: backupStatus,
    refetch: refetchBackupStatus,
  } = useQuery<SheetsBackupStatus | null>({
    queryKey: ['sheets-backup-status'],
    queryFn: async () => {
      const res = await api.getSheetsBackupStatus();
      return res.data ?? null;
    },
    enabled: isOpen && activeTab === 'data',
  });

  const {
    data: auditLogs = [],
    isLoading: isAuditLoading,
    refetch: refetchAuditLogs,
  } = useQuery<AuditLogEntry[]>({
    queryKey: ['audit-logs', auditFilter],
    queryFn: async () => {
      const res = await api.getAuditLogs({
        limit: 60,
        actorType: auditFilter === 'all' ? undefined : auditFilter,
      });
      return res.data || [];
    },
    enabled: isOpen && activeTab === 'audit',
  });

  const {
    data: sessions = [],
    isLoading: isSessionsLoading,
    refetch: refetchSessions,
  } = useQuery<ActiveSession[]>({
    queryKey: ['auth-sessions'],
    queryFn: async () => {
      const res = await api.getSessions();
      return res.data || [];
    },
    enabled: isOpen && activeTab === 'sessions',
  });

  const {
    data: tokens = [],
    isLoading: isTokensLoading,
    refetch: refetchTokens,
  } = useQuery<ApiTokenMeta[]>({
    queryKey: ['api-tokens'],
    queryFn: async () => {
      const res = await api.getTokens();
      return res.data || [];
    },
    enabled: isOpen && activeTab === 'tokens',
  });

  const handleRunSheetsBackup = async () => {
    if (isBackingUpSheets) return;
    setIsBackingUpSheets(true);
    try {
      const res = await api.runSheetsBackup(false);
      await refetchBackupStatus();
      await showAlert(res.data?.message || 'Google Sheets 백업을 완료했습니다.');
    } catch (err) {
      await refetchBackupStatus();
      await showAlert(
        'Google Sheets 백업 실패: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    } finally {
      setIsBackingUpSheets(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImporting(true);
    try {
      const csvText = await file.text();
      const res = await api.importCsv(importTarget, csvText);
      const result = res.data;
      await showAlert(
        `${importTarget === 'records' ? '가계부 내역' : '템플릿'} ${result?.imported ?? 0}건을 가져왔습니다.` +
          (result?.skipped ? ` (건너뜀 ${result.skipped}건)` : '')
      );
      await queryClient.invalidateQueries({ queryKey: ['records'] });
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
      await queryClient.invalidateQueries({ queryKey: ['stats'] });
      await onDataImported?.();
    } catch (err) {
      await showAlert(
        'CSV 가져오기에 실패했습니다: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleRestoreAudit = async (entry: AuditLogEntry) => {
    const desc =
      entry.before
        ? `이 기록을 변경 전 상태(${summarizeRecord(entry.before)})로 복구하시겠습니까?`
        : `새로 생성된 기록(${summarizeRecord(entry.after)})을 삭제해 되돌리시겠습니까?`;
    if (!(await showConfirm(desc))) {
      return;
    }

    setRestoringAuditId(entry.id);
    try {
      await api.restoreAuditLog(entry.id);
      await refetchAuditLogs();
      await queryClient.invalidateQueries({ queryKey: ['records'] });
      await queryClient.invalidateQueries({ queryKey: ['stats'] });
      await onDataImported?.();
      await showAlert('변경 이력을 복구했습니다.');
    } catch (err) {
      await showAlert(
        '복구에 실패했습니다: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    } finally {
      setRestoringAuditId(null);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tokenName.trim();
    if (!trimmed || isCreatingToken) return;

    setIsCreatingToken(true);
    try {
      const days = expiresInDays === 'never' ? null : Number(expiresInDays);
      const res = await api.createToken({
        name: trimmed,
        scopes: [selectedScope],
        expiresInDays: days,
      });
      if (res.data?.token) {
        setNewlyCreatedToken(res.data.token);
        setCopiedToken(false);
        setTokenName('');
        await refetchTokens();
      }
    } catch (err) {
      await showAlert(
        '토큰 발급에 실패했습니다: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    } finally {
      setIsCreatingToken(false);
    }
  };

  const handleCopyToken = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(true);
    } catch {
      await showAlert('클립보드 복사에 실패했습니다. 직접 선택해 복사해주세요.');
    }
  };

  const handleRevokeToken = async (token: ApiTokenMeta) => {
    if (!(await showConfirm(`'${token.name}' 토큰을 즉시 폐기하시겠습니까?`))) {
      return;
    }
    try {
      await api.revokeToken(token.id);
      await refetchTokens();
    } catch (err) {
      await showAlert(
        '토큰 폐기에 실패했습니다: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    }
  };

  const handleRevokeSession = async (session: ActiveSession) => {
    const prompt = session.isCurrent
      ? '현재 사용 중인 기기에서 로그아웃하시겠습니까?'
      : `'${session.deviceLabel}' 기기를 원격 로그아웃하시겠습니까?`;
    if (!(await showConfirm(prompt))) {
      return;
    }

    setRevokingSessionId(session.id);
    try {
      const res = await api.revokeSession(session.id);
      if (res.data?.revokedCurrent || session.isCurrent) {
        onClose();
        await logout();
        return;
      }
      await refetchSessions();
    } catch (err) {
      await showAlert(
        '세션 로그아웃에 실패했습니다: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    const otherCount = sessions.filter((s) => !s.isCurrent).length;
    if (otherCount === 0 || isRevokingOthers) return;

    if (
      !(await showConfirm(
        `현재 기기를 제외한 다른 ${otherCount}개 기기를 모두 원격 로그아웃하시겠습니까?`
      ))
    ) {
      return;
    }

    setIsRevokingOthers(true);
    try {
      const res = await api.revokeOtherSessions();
      await refetchSessions();
      await showAlert(`다른 기기 ${res.data?.revokedCount ?? otherCount}개를 로그아웃했습니다.`);
    } catch (err) {
      await showAlert(
        '일괄 로그아웃에 실패했습니다: ' + (err instanceof Error ? err.message : '알 수 없는 오류')
      );
    } finally {
      setIsRevokingOthers(false);
    }
  };

  const otherSessionCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <ModalShell
      open={isOpen}
      onBackdropClick={onClose}
      onAfterClose={onAfterClose}
      variant="sheet"
      sheetPanelMaxWidthClassName="sm:max-w-lg"
      pullToClose
    >
      <ModalShell.SheetHandle />
      <ModalShell.Header className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">데이터 · 보안 · API 설정</h2>
          <p className="text-xs text-gray-500">백업·복원, 변경 이력, 로그인 기기 및 PAT 관리</p>
        </div>
        <button
          onClick={onClose}
          aria-label="닫기"
          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </ModalShell.Header>

      {/* Tabs */}
      <div className="flex overflow-x-auto border-b border-gray-200 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => setActiveTab('data')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium transition-colors sm:text-sm ${
            activeTab === 'data'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          백업 · 복원
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium transition-colors sm:text-sm ${
            activeTab === 'audit'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          변경 이력 · 복구
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sessions')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium transition-colors sm:text-sm ${
            activeTab === 'sessions'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          기기 · 세션
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tokens')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium transition-colors sm:text-sm ${
            activeTab === 'tokens'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          자동화 토큰 (PAT)
        </button>
      </div>

      <ModalShell.Body className="space-y-6">
        {activeTab === 'data' && (
          <>
            {/* Google Sheets Periodic Backup */}
            <section className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">Google Sheets 자동 백업</h3>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {backupStatus?.schedule || '매일 새벽 04:00 (KST)'} · 단일 백업 시트에 덮어쓰기 (구글 시트 버전 기록 자동 보관)
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    backupStatus?.configured
                      ? 'bg-green-100 text-green-700'
                      : 'bg-gray-200 text-gray-600'
                  }`}
                >
                  {backupStatus?.configured ? '연결됨' : '미설정'}
                </span>
              </div>

              {backupStatus?.lastBackupAt && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs ${
                    backupStatus.lastResult === 'error'
                      ? 'bg-red-50 text-red-700'
                      : backupStatus.lastResult === 'skipped'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-white text-gray-700'
                  }`}
                >
                  <div>
                    최근 백업: {formatDateTime(backupStatus.lastBackupAt)} (
                    {backupStatus.lastTrigger === 'cron' ? '자동' : '수동'})
                  </div>
                  {backupStatus.message && <div className="mt-0.5">{backupStatus.message}</div>}
                </div>
              )}

              {backupStatus?.configured ? (
                <button
                  type="button"
                  disabled={isBackingUpSheets}
                  onClick={() => void handleRunSheetsBackup()}
                  className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:bg-blue-300"
                >
                  {isBackingUpSheets ? 'Google Sheets 백업 중...' : '지금 Google Sheets 백업'}
                </button>
              ) : (
                <p className="text-xs text-gray-500">
                  Cloudflare Worker 시크릿(Service Account + 백업 시트 ID)을 등록하면 매일 자동 백업과 수동 백업이 활성화됩니다.
                </p>
              )}
            </section>

            {/* Local Export */}
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">파일로 즉시 백업</h3>
                <p className="text-xs text-gray-500">
                  엑셀에서 바로 열리는 CSV 또는 어디든 이관 가능한 표준 SQLite 덤프로 내려받습니다.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <a
                  href={api.getExportUrl('csv')}
                  download
                  className="flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50"
                >
                  <span>가계부 CSV (엑셀용)</span>
                </a>
                <a
                  href={api.getExportUrl('sql')}
                  download
                  className="flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-100"
                >
                  <span>SQLite 전체 백업 (.sql)</span>
                </a>
              </div>
              <a
                href={api.getExportUrl('templates-csv')}
                download
                className="block text-center text-xs text-gray-500 underline hover:text-gray-700"
              >
                템플릿 목록만 CSV로 내려받기
              </a>
            </section>

            {/* CSV Import */}
            <section className="space-y-3 border-t border-gray-100 pt-5">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">CSV 백업 복원 · 가져오기</h3>
                <p className="text-xs text-gray-500">
                  내보낸 CSV 또는 백업 시트에서 다운로드한 Data / Templates CSV를 불러옵니다. (동일 ID는 중복 없이 갱신)
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setImportTarget('records')}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium ${
                    importTarget === 'records'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-gray-300 text-gray-600'
                  }`}
                >
                  Data (가계부 내역)
                </button>
                <button
                  type="button"
                  onClick={() => setImportTarget('templates')}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium ${
                    importTarget === 'templates'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-gray-300 text-gray-600'
                  }`}
                >
                  Templates (템플릿)
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={isImporting}
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-xl bg-gray-900 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:bg-gray-400"
              >
                {isImporting
                  ? '가져오는 중...'
                  : `${importTarget === 'records' ? 'Data' : 'Templates'} CSV 파일 선택`}
              </button>
            </section>
          </>
        )}

        {activeTab === 'audit' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">서버 DB 변경 이력</h3>
                <p className="text-xs text-gray-500">
                  웹과 AI 에이전트(PAT)의 모든 생성·수정·삭제 스냅샷을 보관하며 클릭 한 번으로 복구합니다.
                </p>
              </div>
            </div>

            <div className="flex gap-1.5">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'pat', label: 'PAT(에이전트)' },
                  { id: 'session', label: '웹' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAuditFilter(item.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    auditFilter === item.id
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {isAuditLoading ? (
              <p className="py-6 text-center text-xs text-gray-400">이력을 불러오는 중...</p>
            ) : auditLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">기록된 변경 이력이 없습니다.</p>
            ) : (
              <div className="space-y-2">
                {auditLogs.map((entry) => (
                  <div key={entry.id} className="rounded-xl border border-gray-200 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            entry.actorType === 'pat'
                              ? 'bg-purple-100 text-purple-700'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {entry.actorType === 'pat' ? `PAT: ${entry.actorName}` : '웹'}
                        </span>
                        <span className="font-semibold text-gray-900">{ACTION_LABELS[entry.action]}</span>
                        <span className="text-[11px] text-gray-400">{formatDateTime(entry.createdAt)}</span>
                      </div>
                      <button
                        type="button"
                        disabled={restoringAuditId === entry.id}
                        onClick={() => void handleRestoreAudit(entry)}
                        className="shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        {restoringAuditId === entry.id ? '복구 중...' : '되돌리기'}
                      </button>
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[11px] text-gray-600">
                      {entry.before && (
                        <div className="truncate">
                          <span className="text-gray-400">전:</span> {summarizeRecord(entry.before)}
                        </div>
                      )}
                      {entry.after && (
                        <div className="truncate">
                          <span className="text-gray-400">후:</span> {summarizeRecord(entry.after)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'sessions' && (
          <section className="space-y-4">
            <div className="flex items-start justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">로그인된 기기 ({sessions.length})</h3>
                <p className="mt-0.5 text-xs text-gray-500">
                  180일 슬라이딩 세션이 자동 연장됩니다. 모르는 기기나 분실한 기기는 즉시 원격 로그아웃할 수 있습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refetchSessions()}
                className="shrink-0 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                새로고침
              </button>
            </div>

            {otherSessionCount > 0 && (
              <button
                type="button"
                disabled={isRevokingOthers}
                onClick={() => void handleRevokeOtherSessions()}
                className="w-full rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
              >
                {isRevokingOthers
                  ? '다른 기기 로그아웃 중...'
                  : `현재 기기 외 다른 기기 모두 로그아웃 (${otherSessionCount}대)`}
              </button>
            )}

            {isSessionsLoading ? (
              <p className="py-6 text-center text-xs text-gray-400">기기 목록을 불러오는 중...</p>
            ) : sessions.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">활성 세션이 없습니다.</p>
            ) : (
              <div className="space-y-2">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 ${
                      session.isCurrent
                        ? 'border-blue-200 bg-blue-50/40'
                        : 'border-gray-200 bg-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderDeviceIcon(session.deviceLabel)}
                        <span className="truncate text-sm font-semibold text-gray-900">
                          {session.deviceLabel}
                        </span>
                        {session.isCurrent && (
                          <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700">
                            현재 기기
                          </span>
                        )}
                      </div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-gray-500">
                        <div>
                          최근 활동: {formatDateTime(session.lastSeenAt)}
                          {session.ipHint ? ` · ${session.ipHint}` : ''}
                        </div>
                        <div>
                          최초 로그인: {formatDate(session.createdAt)} · 만료 예정: {formatDate(session.expiresAt)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={revokingSessionId === session.id}
                      onClick={() => void handleRevokeSession(session)}
                      className="shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {revokingSessionId === session.id ? '처리 중...' : '로그아웃'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'tokens' && (
          <>
            <form onSubmit={(e) => void handleCreateToken(e)} className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">새 PAT 발급</h3>
                <p className="text-xs text-gray-500">
                  AI 에이전트, 아이폰 단축어 등 자동화 도구에서{' '}
                  <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px]">Authorization: Bearer</code>로
                  호출할 수 있습니다.
                </p>
              </div>

              <input
                type="text"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="토큰 이름 (예: pickle-read, apple-pay)"
                maxLength={60}
                required
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />

              <div className="space-y-1.5">
                {SCOPE_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition-colors ${
                      selectedScope === opt.value
                        ? 'border-blue-500 bg-blue-50/60'
                        : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="pat-scope"
                      value={opt.value}
                      checked={selectedScope === opt.value}
                      onChange={() => setSelectedScope(opt.value)}
                      className="mt-0.5 accent-blue-600"
                    />
                    <div>
                      <div className="font-medium text-gray-900">{opt.label}</div>
                      <div className="text-gray-500">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                  className="rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-700"
                >
                  <option value="90">90일 후 만료</option>
                  <option value="365">1년 후 만료</option>
                  <option value="never">만료 없음</option>
                </select>
                <button
                  type="submit"
                  disabled={isCreatingToken || !tokenName.trim()}
                  className="flex-1 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:bg-blue-300"
                >
                  {isCreatingToken ? '발급 중...' : 'PAT 발급'}
                </button>
              </div>
            </form>

            {newlyCreatedToken && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs">
                <p className="mb-1.5 font-semibold text-amber-900">
                  이 토큰은 지금 한 번만 표시됩니다. 안전하게 복사해 두세요.
                </p>
                <div className="flex items-center gap-2">
                  <code className="block flex-1 break-all rounded-lg bg-white px-2.5 py-2 font-mono text-[11px] text-gray-900">
                    {newlyCreatedToken}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyToken(newlyCreatedToken)}
                    className="shrink-0 rounded-lg bg-amber-600 px-3 py-2 font-medium text-white hover:bg-amber-700"
                  >
                    {copiedToken ? '복사됨' : '복사'}
                  </button>
                </div>
              </div>
            )}

            <section className="space-y-2 border-t border-gray-100 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900">활성 토큰 ({tokens.length})</h3>
                <a
                  href="/openapi.json"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-blue-600 underline hover:text-blue-800"
                >
                  OpenAPI 명세 보기
                </a>
              </div>

              {isTokensLoading ? (
                <p className="py-4 text-center text-xs text-gray-400">불러오는 중...</p>
              ) : tokens.length === 0 ? (
                <p className="py-4 text-center text-xs text-gray-400">발급된 API 토큰이 없습니다.</p>
              ) : (
                <div className="space-y-2">
                  {tokens.map((token) => (
                    <div
                      key={token.id}
                      className="flex items-center justify-between rounded-xl border border-gray-200 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-gray-900">{token.name}</span>
                          {token.scopes.map((scope) => (
                            <span
                              key={scope}
                              className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-700"
                            >
                              {SCOPE_BADGE_LABELS[scope]}
                            </span>
                          ))}
                        </div>
                        <div className="mt-0.5 text-[11px] text-gray-500">
                          <span className="font-mono">{token.tokenPrefix}…</span>
                          {' · '}만료: {token.expiresAt ? formatDate(token.expiresAt) : '없음'}
                          {' · '}최근 사용: {formatDate(token.lastUsedAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRevokeToken(token)}
                        className="ml-3 shrink-0 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        폐기
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </ModalShell.Body>
    </ModalShell>
  );
}

export default SettingsModal;
