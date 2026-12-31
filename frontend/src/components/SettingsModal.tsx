import { useState, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
import { Button, IconButton } from './Button';
import { EASE_OUT_EXPO, SPRING_SNAPPY } from './MotionPrimitives';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAfterClose?: () => void;
  onDataImported?: () => Promise<void> | void;
}

type SettingsTab = 'data' | 'audit' | 'sessions' | 'tokens';
type AuditFilter = 'all' | 'pat' | 'session';

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'data', label: '백업 · 복원' },
  { id: 'audit', label: '변경 이력' },
  { id: 'sessions', label: '기기 · 세션' },
  { id: 'tokens', label: 'API 토큰' },
];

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
      <svg className="h-4 w-4 text-[#4E5968]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    );
  }
  if (/iPad/i.test(deviceLabel)) {
    return (
      <svg className="h-4 w-4 text-[#4E5968]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 18h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4 text-[#4E5968]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  );
}

function SettingsModal({ isOpen, onClose, onAfterClose, onDataImported }: SettingsModalProps) {
  const queryClient = useQueryClient();
  const { logout } = useAuth();
  const [activeTab, setActiveTab] = useState<SettingsTab>('data');

  const [isBackingUpSheets, setIsBackingUpSheets] = useState(false);

  const [importTarget, setImportTarget] = useState<'records' | 'templates'>('records');
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [restoringAuditId, setRestoringAuditId] = useState<string | null>(null);

  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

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
    if (!(await showConfirm(`'${token.name}' 토큰을 즉시 폐기하시겠습니까?`, { primaryLabel: '폐기', tone: 'danger' }))) {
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
    if (!(await showConfirm(prompt, { primaryLabel: '로그아웃', tone: 'danger' }))) {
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
        `현재 기기를 제외한 다른 ${otherCount}개 기기를 모두 원격 로그아웃하시겠습니까?`,
        { primaryLabel: '모두 로그아웃', tone: 'danger' }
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
      <div className="flex items-center justify-between px-5 pb-3 pt-2 sm:px-6 sm:py-4">
        <div>
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#191F28]">데이터 · 보안 설정</h2>
          <p className="mt-0.5 text-[12px] text-[#6B7684]">백업, 서버 이력 복구, 로그인 기기 및 PAT 관리</p>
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

      {/* Sliding Segmented Tabs */}
      <div className="border-b border-[#F2F4F6] px-5 pb-3">
        <div className="no-scrollbar grid grid-cols-4 gap-1 rounded-[12px] bg-[#F2F4F6] p-1">
          {SETTINGS_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative z-10 h-8 whitespace-nowrap rounded-[9px] px-1.5 text-[12px] font-semibold tracking-[-0.01em] transition-colors ${
                  isActive ? 'text-[#191F28]' : 'text-[#6B7684] hover:text-[#191F28]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="clarity-settings-tab-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 -z-10 rounded-[9px] bg-white shadow-[0_1px_3px_rgba(0,27,55,0.12),0_0_0_0.5px_rgba(0,27,55,0.04)]"
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <ModalShell.Body safeAreaBottom className="px-5 py-4">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
            className="space-y-4"
          >
            {activeTab === 'data' && (
              <>
                <section className="space-y-3 rounded-[20px] bg-[#F7F8FA] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[#191F28]">Google Sheets 자동 백업</h3>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-[#6B7684]">
                        {backupStatus?.schedule || '매일 새벽 04:00 (KST)'} · 단일 시트 덮어쓰기 및 버전 자동 누적
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-[7px] px-2 py-0.5 text-[11px] font-semibold ${
                        backupStatus?.configured
                          ? 'bg-[#E6F9F1] text-[#028A54]'
                          : 'bg-[#E5E8EB] text-[#4E5968]'
                      }`}
                    >
                      {backupStatus?.configured ? '연결됨' : '미설정'}
                    </span>
                  </div>

                  {backupStatus?.lastBackupAt && (
                    <div
                      className={`rounded-[12px] px-3.5 py-2.5 text-[12px] leading-relaxed ${
                        backupStatus.lastResult === 'error'
                          ? 'bg-[#FFEBEE] text-[#E02E3D]'
                          : backupStatus.lastResult === 'skipped'
                            ? 'bg-[#FFF3E6] text-[#B45309]'
                            : 'bg-white text-[#4E5968]'
                      }`}
                    >
                      <div className="font-semibold tabular-nums text-[#191F28]">
                        최근 백업: {formatDateTime(backupStatus.lastBackupAt)} ({backupStatus.lastTrigger === 'cron' ? '자동' : '수동'})
                      </div>
                      {backupStatus.message && <div className="mt-0.5 text-[#4E5968]">{backupStatus.message}</div>}
                    </div>
                  )}

                  {backupStatus?.configured ? (
                    <Button
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={isBackingUpSheets}
                      onClick={() => void handleRunSheetsBackup()}
                    >
                      {isBackingUpSheets ? 'Google Sheets 백업 중...' : '지금 Google Sheets 백업'}
                    </Button>
                  ) : (
                    <p className="text-[12px] leading-relaxed text-[#6B7684]">
                      Cloudflare Worker 시크릿(Service Account + 백업 시트 ID)을 등록하면 매일 자동 백업과 수동 백업이 활성화됩니다.
                    </p>
                  )}
                </section>

                <section className="space-y-3 rounded-[20px] bg-[#F7F8FA] p-4">
                  <div>
                    <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[#191F28]">파일로 즉시 백업</h3>
                    <p className="mt-0.5 text-[12px] text-[#6B7684]">
                      엑셀용 CSV 또는 어디든 이관 가능한 표준 SQLite 덤프
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={api.getExportUrl('csv')}
                      download
                      className="inline-flex h-[44px] items-center justify-center gap-1.5 rounded-[12px] bg-white px-3 text-[13.5px] font-semibold text-[#191F28] shadow-[0_1px_2px_rgba(0,27,55,0.05)] transition-all hover:bg-[#F2F4F6] active:scale-[0.97]"
                    >
                      <svg className="h-4 w-4 text-[#4E5968]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V4" />
                      </svg>
                      가계부 CSV
                    </a>
                    <a
                      href={api.getExportUrl('sql')}
                      download
                      className="inline-flex h-[44px] items-center justify-center gap-1.5 rounded-[12px] bg-[#E8F3FF] px-3 text-[13.5px] font-semibold text-[#1B64DA] transition-all hover:bg-[#D6E9FF] active:scale-[0.97]"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V4" />
                      </svg>
                      SQLite (.sql)
                    </a>
                  </div>
                  <a
                    href={api.getExportUrl('templates-csv')}
                    download
                    className="flex h-[36px] w-full items-center justify-center rounded-[10px] text-[12.5px] font-semibold text-[#4E5968] transition-colors hover:bg-white hover:text-[#191F28]"
                  >
                    템플릿 목록만 CSV로 내려받기
                  </a>
                </section>

                <section className="space-y-3 rounded-[20px] bg-[#F7F8FA] p-4">
                  <div>
                    <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[#191F28]">CSV 백업 복원 · 가져오기</h3>
                    <p className="mt-0.5 text-[12px] text-[#6B7684]">
                      동일 ID는 중복 없이 안전하게 갱신됩니다.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-1 rounded-[12px] bg-[#E5E8EB]/75 p-1">
                    <button
                      type="button"
                      onClick={() => setImportTarget('records')}
                      className={`h-9 rounded-[9px] text-[12.5px] font-semibold transition-all ${
                        importTarget === 'records'
                          ? 'bg-white text-[#191F28] shadow-[0_1px_3px_rgba(0,27,55,0.1)]'
                          : 'text-[#6B7684]'
                      }`}
                    >
                      Data (가계부 내역)
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportTarget('templates')}
                      className={`h-9 rounded-[9px] text-[12.5px] font-semibold transition-all ${
                        importTarget === 'templates'
                          ? 'bg-white text-[#191F28] shadow-[0_1px_3px_rgba(0,27,55,0.1)]'
                          : 'text-[#6B7684]'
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
                  <Button
                    variant="outline"
                    size="lg"
                    fullWidth
                    loading={isImporting}
                    onClick={() => fileInputRef.current?.click()}
                    leftIcon={
                      <svg className="h-4 w-4 text-[#4E5968]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M17 9l-5-5-5 5M12 4v11" />
                      </svg>
                    }
                  >
                    {isImporting
                      ? '가져오는 중...'
                      : `${importTarget === 'records' ? 'Data' : 'Templates'} CSV 파일 선택`}
                  </Button>
                </section>
              </>
            )}

            {activeTab === 'audit' && (
              <section className="space-y-3.5">
                <div>
                  <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[#191F28]">서버 DB 변경 이력</h3>
                  <p className="mt-0.5 text-[12px] text-[#6B7684]">
                    웹과 AI 에이전트(PAT)의 모든 변경 스냅샷을 원클릭 복구합니다.
                  </p>
                </div>

                <div className="flex gap-1.5">
                  {(
                    [
                      { id: 'all', label: '전체' },
                      { id: 'pat', label: 'PAT(에이전트)' },
                      { id: 'session', label: '웹' },
                    ] as const
                  ).map((item) => (
                    <Button
                      key={item.id}
                      variant={auditFilter === item.id ? 'primary' : 'secondary'}
                      size="xs"
                      onClick={() => setAuditFilter(item.id)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>

                {isAuditLoading ? (
                  <p className="py-8 text-center text-[13px] text-[#8B95A1]">이력을 불러오는 중...</p>
                ) : auditLogs.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[#8B95A1]">기록된 변경 이력이 없습니다.</p>
                ) : (
                  <div className="space-y-2.5">
                    {auditLogs.map((entry) => (
                      <div key={entry.id} className="rounded-[18px] bg-[#F7F8FA] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-[7px] px-2 py-0.5 text-[10.5px] font-semibold ${
                                entry.actorType === 'pat'
                                  ? 'bg-[#E8F3FF] text-[#1B64DA]'
                                  : 'bg-[#E5E8EB] text-[#4E5968]'
                              }`}
                            >
                              {entry.actorType === 'pat' ? `PAT: ${entry.actorName}` : '웹'}
                            </span>
                            <span className="text-[12.5px] font-bold text-[#191F28]">{ACTION_LABELS[entry.action]}</span>
                            <span className="text-[11px] tabular-nums text-[#8B95A1]">{formatDateTime(entry.createdAt)}</span>
                          </div>
                          <Button
                            variant="weak-primary"
                            size="xs"
                            loading={restoringAuditId === entry.id}
                            onClick={() => void handleRestoreAudit(entry)}
                          >
                            {restoringAuditId === entry.id ? '복구 중' : '되돌리기'}
                          </Button>
                        </div>
                        <div className="mt-2 space-y-1 rounded-[11px] bg-white px-3 py-2 text-[11.5px] tabular-nums text-[#4E5968]">
                          {entry.before && (
                            <div className="truncate">
                              <span className="mr-1 font-semibold text-[#8B95A1]">전</span>
                              {summarizeRecord(entry.before)}
                            </div>
                          )}
                          {entry.after && (
                            <div className="truncate">
                              <span className="mr-1 font-semibold text-[#3182F6]">후</span>
                              {summarizeRecord(entry.after)}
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
              <section className="space-y-3.5">
                <div className="flex items-start justify-between gap-3 rounded-[20px] bg-[#F7F8FA] p-4">
                  <div>
                    <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[#191F28]">
                      로그인된 기기 <span className="tabular-nums text-[#3182F6]">({sessions.length})</span>
                    </h3>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-[#6B7684]">
                      180일 슬라이딩 세션 유지 · 모르는 기기는 즉시 원격 로그아웃하세요.
                    </p>
                  </div>
                  <Button variant="outline" size="xs" onClick={() => void refetchSessions()}>
                    새로고침
                  </Button>
                </div>

                {otherSessionCount > 0 && (
                  <Button
                    variant="weak-danger"
                    size="md"
                    fullWidth
                    loading={isRevokingOthers}
                    onClick={() => void handleRevokeOtherSessions()}
                  >
                    {isRevokingOthers
                      ? '다른 기기 로그아웃 중...'
                      : `현재 기기 외 다른 기기 모두 로그아웃 (${otherSessionCount}대)`}
                  </Button>
                )}

                {isSessionsLoading ? (
                  <p className="py-8 text-center text-[13px] text-[#8B95A1]">기기 목록을 불러오는 중...</p>
                ) : sessions.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[#8B95A1]">활성 세션이 없습니다.</p>
                ) : (
                  <div className="space-y-2.5">
                    {sessions.map((session) => (
                      <div
                        key={session.id}
                        className={`flex items-start justify-between gap-3 rounded-[18px] p-4 ${
                          session.isCurrent
                            ? 'bg-[#EBF4FF] ring-1 ring-inset ring-[#3182F6]/20'
                            : 'bg-[#F7F8FA]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-white shadow-[0_1px_2px_rgba(0,27,55,0.05)]">
                              {renderDeviceIcon(session.deviceLabel)}
                            </span>
                            <span className="truncate text-[14px] font-bold text-[#191F28]">
                              {session.deviceLabel}
                            </span>
                            {session.isCurrent && (
                              <span className="rounded-[6px] bg-[#E6F9F1] px-2 py-0.5 text-[10.5px] font-semibold text-[#028A54]">
                                현재 기기
                              </span>
                            )}
                          </div>
                          <div className="mt-2 space-y-0.5 text-[11.5px] tabular-nums text-[#6B7684]">
                            <div>
                              최근 활동: {formatDateTime(session.lastSeenAt)}
                              {session.ipHint ? ` · ${session.ipHint}` : ''}
                            </div>
                            <div>
                              최초 로그인: {formatDate(session.createdAt)} · 만료: {formatDate(session.expiresAt)}
                            </div>
                          </div>
                        </div>
                        <Button
                          variant="weak-danger"
                          size="xs"
                          loading={revokingSessionId === session.id}
                          onClick={() => void handleRevokeSession(session)}
                        >
                          {revokingSessionId === session.id ? '처리 중' : '로그아웃'}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'tokens' && (
              <>
                <form
                  onSubmit={(e) => void handleCreateToken(e)}
                  className="space-y-3 rounded-[20px] bg-[#F7F8FA] p-4"
                >
                  <div>
                    <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[#191F28]">새 PAT 발급</h3>
                    <p className="mt-0.5 text-[12px] text-[#6B7684]">
                      아이폰 단축어·AI 에이전트용{' '}
                      <code className="rounded bg-[#E5E8EB] px-1.5 py-0.5 text-[11px] font-semibold text-[#191F28]">Bearer</code> 토큰
                    </p>
                  </div>

                  <input
                    type="text"
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                    placeholder="토큰 이름 (예: apple-pay, shortcuts)"
                    maxLength={60}
                    required
                    className="h-[44px] w-full rounded-[12px] border border-[#E5E8EB] bg-white px-3.5 text-[14px] font-medium text-[#191F28] outline-none transition-all placeholder:font-normal placeholder:text-[#8B95A1] focus:border-[#3182F6] focus:ring-[3px] focus:ring-[#3182F6]/12"
                  />

                  <div className="space-y-1.5">
                    {SCOPE_OPTIONS.map((opt) => (
                      <label
                        key={opt.value}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-[13px] border p-3 text-[12px] transition-all ${
                          selectedScope === opt.value
                            ? 'border-[#3182F6] bg-[#EBF4FF]/65'
                            : 'border-transparent bg-white hover:bg-white/80'
                        }`}
                      >
                        <input
                          type="radio"
                          name="pat-scope"
                          value={opt.value}
                          checked={selectedScope === opt.value}
                          onChange={() => setSelectedScope(opt.value)}
                          className="mt-0.5 accent-[#3182F6]"
                        />
                        <div>
                          <div className="font-semibold text-[#191F28]">{opt.label}</div>
                          <div className="mt-0.5 text-[#6B7684]">{opt.desc}</div>
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-0.5">
                    <select
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(e.target.value)}
                      className="h-[40px] rounded-[12px] border border-[#E5E8EB] bg-white px-3 text-[13px] font-semibold text-[#333D4B] outline-none focus:border-[#3182F6]"
                    >
                      <option value="90">90일 후 만료</option>
                      <option value="365">1년 후 만료</option>
                      <option value="never">만료 없음</option>
                    </select>
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      loading={isCreatingToken}
                      disabled={isCreatingToken || !tokenName.trim()}
                      className="flex-1"
                    >
                      {isCreatingToken ? '발급 중...' : 'PAT 발급'}
                    </Button>
                  </div>
                </form>

                {newlyCreatedToken && (
                  <div className="rounded-[18px] bg-[#FFF4E5] p-4 text-[12px] ring-1 ring-inset ring-[#EB7B18]/20">
                    <p className="mb-2 font-bold text-[#9A4B06]">
                      이 토큰은 지금 한 번만 표시됩니다. 안전하게 복사해 두세요.
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="block flex-1 break-all rounded-[10px] bg-white px-3 py-2 font-mono text-[11px] text-[#191F28]">
                        {newlyCreatedToken}
                      </code>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleCopyToken(newlyCreatedToken)}
                      >
                        {copiedToken ? '복사됨' : '복사'}
                      </Button>
                    </div>
                  </div>
                )}

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-[14px] font-bold text-[#191F28]">
                      활성 토큰 <span className="tabular-nums text-[#3182F6]">({tokens.length})</span>
                    </h3>
                    <a
                      href="/openapi.json"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12px] font-semibold text-[#3182F6] hover:underline"
                    >
                      OpenAPI 명세 보기
                    </a>
                  </div>

                  {isTokensLoading ? (
                    <p className="py-6 text-center text-[13px] text-[#8B95A1]">불러오는 중...</p>
                  ) : tokens.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-[#8B95A1]">발급된 API 토큰이 없습니다.</p>
                  ) : (
                    <div className="space-y-2">
                      {tokens.map((token) => (
                        <div
                          key={token.id}
                          className="flex items-center justify-between rounded-[16px] bg-[#F7F8FA] px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[14px] font-semibold text-[#191F28]">{token.name}</span>
                              {token.scopes.map((scope) => (
                                <span
                                  key={scope}
                                  className="rounded-[6px] bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-[#4E5968]"
                                >
                                  {SCOPE_BADGE_LABELS[scope]}
                                </span>
                              ))}
                            </div>
                            <div className="mt-0.5 text-[11.5px] tabular-nums text-[#8B95A1]">
                              <span className="font-mono">{token.tokenPrefix}…</span>
                              {' · '}만료: {token.expiresAt ? formatDate(token.expiresAt) : '없음'}
                              {' · '}최근: {formatDate(token.lastUsedAt)}
                            </div>
                          </div>
                          <Button
                            variant="weak-danger"
                            size="xs"
                            onClick={() => void handleRevokeToken(token)}
                            className="ml-3"
                          >
                            폐기
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </ModalShell.Body>
    </ModalShell>
  );
}

export default SettingsModal;
