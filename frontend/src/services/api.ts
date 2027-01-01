import type { ParsedInput } from '../lib/parser';
import type { PaymentMethod } from '../constants';
import { getTodayDate } from '../lib/date';

export interface PageInfo {
  hasMore: boolean;
  nextCursor: string | null;
}

export interface RecordsSummary {
  totalCount: number;
  totalAmount: number;
  incomeTotal: number;
  expenseTotal: number;
  minYear?: number | null;
  maxYear?: number | null;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  page?: PageInfo;
  summary?: RecordsSummary;
  error?: string;
}

export interface ApiRecord {
  id: string;
  date: string;
  amount: number;
  memo: string;
  note?: string;
  method: PaymentMethod | null;
  category: string | null;
  created: string;
  updated?: string;
}

interface StatsMonth {
  expenseTotal: number;
  total: number;
  byCategory: Record<string, number>;
}

export interface DailyCategoryStat {
  day: number;
  byCategory: Record<string, number>;
}

export interface MonthlyCategoryStat {
  month: number;
  byCategory: Record<string, number>;
}

export interface StatsData {
  currentMonth: StatsMonth;
  previousMonth: StatsMonth;
  currentMonthDaily: Array<{ day: number; amount: number }>;
  previousMonthDaily: Array<{ day: number; amount: number }>;
  currentMonthDailyByCategory?: DailyCategoryStat[];
  yearMonthlyByCategory?: MonthlyCategoryStat[];
  availableYearRange?: {
    minYear: number | null;
    maxYear: number | null;
  };
  yearIncome?: number;
  yearSavings: number;
  yearExpense: number;
  lastYearSavings: number;
}

export interface Template {
  id: string;
  name: string;
  type: 'income' | 'expense';
  amount: number | null;
  memo: string | null;
  method: PaymentMethod | null;
  category: string | null;
  useCount: number;
  lastUsedAt: string | null;
  created: string;
  updated: string;
  sortOrder: number;
}

export interface TemplateDraft {
  name: string;
  type: 'income' | 'expense';
  amount: number | null;
  memo: string | null;
  method: PaymentMethod | null;
  category: string | null;
}

export type TokenScope = 'read' | 'append' | 'write';

export interface ApiTokenMeta {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: TokenScope[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface CreateTokenResult {
  token: string;
  meta: ApiTokenMeta;
}

export interface ImportCsvResult {
  target: 'records' | 'templates';
  imported: number;
  skipped: number;
  total: number;
}

export interface SheetsBackupStatus {
  configured: boolean;
  schedule: string;
  lastBackupAt: string | null;
  lastTrigger: 'cron' | 'manual' | null;
  lastResult: 'success' | 'skipped' | 'error' | null;
  recordCount: number;
  templateCount: number;
  message: string | null;
}

export interface AuditLogEntry {
  id: string;
  recordId: string;
  action: 'create' | 'update' | 'delete' | 'restore';
  actorType: 'session' | 'pat' | 'import';
  actorName: string;
  before: ApiRecord | null;
  after: ApiRecord | null;
  createdAt: string;
}

export interface ActiveSession {
  id: string;
  isCurrent: boolean;
  deviceLabel: string;
  ipHint: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

async function request<T = unknown>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<ApiResponse<T>> {
  const { method = 'GET', body, signal } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    method,
    credentials: 'include',
    signal,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('moni-auth-expired'));
    throw new Error('Unauthorized: Session expired');
  }

  let parsed: ApiResponse<T>;
  try {
    parsed = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new Error(`Invalid response (HTTP ${response.status})`);
  }

  if (!response.ok || !parsed || !parsed.success) {
    throw new Error(parsed?.error || `Request failed (HTTP ${response.status})`);
  }

  return parsed;
}

export const api = {
  createRecord: async (data: ParsedInput & { id?: string; date?: string }) => {
    const category = data.category || (data.amount < 0 ? '식비' : '');
    return request<{ id: string; created: string; updated: string }>('/api/records', {
      method: 'POST',
      body: {
        ...data,
        category,
        date: data.date || getTodayDate(),
      },
    });
  },

  updateRecord: async (id: string, data: Partial<ParsedInput> & { date?: string }) => {
    return request<{ id: string; updated: string }>(`/api/records/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: data,
    });
  },

  deleteRecord: async (id: string) => {
    return request<{ id: string }>(`/api/records/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getRecords: async (params?: {
    startDate?: string;
    endDate?: string;
    limit?: number;
    cursor?: string;
    includeSummary?: boolean;
  }) => {
    const qs = buildQuery({
      startDate: params?.startDate,
      endDate: params?.endDate,
      limit: params?.limit,
      cursor: params?.cursor,
      includeSummary: params?.includeSummary ? '1' : undefined,
    });
    return request<ApiRecord[]>(`/api/records${qs}`);
  },

  searchRecords: async (params: { q: string; fields?: string[]; limit?: number; cursor?: string }) => {
    const qs = buildQuery({
      q: params.q,
      fields: (params.fields || ['memo', 'note']).join(','),
      limit: params.limit,
      cursor: params.cursor,
    });
    return request<ApiRecord[]>(`/api/records/search${qs}`);
  },

  getTemplates: async () => {
    return request<Template[]>('/api/templates');
  },

  createTemplate: async (data: TemplateDraft) => {
    return request<Template>('/api/templates', {
      method: 'POST',
      body: data,
    });
  },

  updateTemplate: async (id: string, data: Partial<TemplateDraft> & { name?: string }) => {
    return request<Template>(`/api/templates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: data,
    });
  },

  deleteTemplate: async (id: string) => {
    return request<{ id: string }>(`/api/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  markTemplateUsed: async (id: string) => {
    return request<{ id: string; useCount: number; lastUsedAt: string; updated: string }>(
      `/api/templates/${encodeURIComponent(id)}/use`,
      { method: 'POST' }
    );
  },

  reorderTemplates: async (ids: string[], signal?: AbortSignal) => {
    return request<{ ids: string[] }>('/api/templates/reorder', {
      method: 'PUT',
      body: { ids },
      signal,
    });
  },

  getStats: async (params?: { year?: number; month?: number }) => {
    const qs = buildQuery({
      year: params?.year,
      month: params?.month,
    });
    return request<StatsData>(`/api/stats${qs}`);
  },

  getTokens: async () => {
    return request<ApiTokenMeta[]>('/api/tokens');
  },

  createToken: async (input: { name: string; scopes: TokenScope[]; expiresInDays?: number | null }) => {
    return request<CreateTokenResult>('/api/tokens', {
      method: 'POST',
      body: input,
    });
  },

  revokeToken: async (id: string) => {
    return request<{ id: string }>(`/api/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getSheetsBackupStatus: async () => {
    return request<SheetsBackupStatus>('/api/backup/sheets/status');
  },

  runSheetsBackup: async (force = false) => {
    return request<SheetsBackupStatus>('/api/backup/sheets', {
      method: 'POST',
      body: { force },
    });
  },

  getAuditLogs: async (params?: { limit?: number; actorType?: 'pat' | 'session' }) => {
    const qs = buildQuery({
      limit: params?.limit,
      actorType: params?.actorType,
    });
    return request<AuditLogEntry[]>(`/api/audit${qs}`);
  },

  restoreAuditLog: async (auditId: string) => {
    return request<{ recordId: string; mode: string }>(`/api/audit/${encodeURIComponent(auditId)}/restore`, {
      method: 'POST',
    });
  },

  importCsv: async (target: 'records' | 'templates', csv: string) => {
    return request<ImportCsvResult>('/api/import/csv', {
      method: 'POST',
      body: { target, csv },
    });
  },

  getExportUrl: (format: 'csv' | 'templates-csv' | 'sql') => {
    if (format === 'templates-csv') return '/api/export/csv?target=templates';
    if (format === 'sql') return '/api/export/sql';
    return '/api/export/csv';
  },

  // Active device sessions (browser session only)
  getSessions: async () => {
    return request<ActiveSession[]>('/api/auth/sessions');
  },

  revokeSession: async (id: string) => {
    return request<{ id: string; revokedCurrent: boolean }>(
      `/api/auth/sessions/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },

  revokeOtherSessions: async () => {
    return request<{ revokedCount: number }>('/api/auth/sessions/revoke-others', {
      method: 'POST',
    });
  },
};
