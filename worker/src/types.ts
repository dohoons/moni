import type { SqlDatabase } from './db/types';

export type TokenScope = 'read' | 'append' | 'write';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ALLOWED_EMAIL: string;
  SESSION_SECRET: string;
  GOOGLE_BACKUP_SA_EMAIL?: string;
  GOOGLE_BACKUP_SA_PRIVATE_KEY?: string;
  GOOGLE_BACKUP_SPREADSHEET_ID?: string;
  DEV_AUTH_BYPASS?: string;
}

export interface AuthPrincipal {
  type: 'session' | 'pat';
  email: string;
  name: string;
  picture: string;
  scopes: Set<TokenScope>;
  sessionId?: string;
  tokenId?: string;
}

export interface AppVariables {
  db: SqlDatabase;
  auth: AuthPrincipal;
}

export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}

export interface RecordRow {
  id: string;
  date: string;
  amount: number;
  memo: string;
  note: string;
  method: string;
  category: string;
  created: string;
  updated: string;
}

export interface TemplateRow {
  id: string;
  name: string;
  type: 'income' | 'expense';
  amount: number | null;
  memo: string | null;
  method: string | null;
  category: string | null;
  use_count: number;
  last_used_at: string | null;
  created: string;
  updated: string;
  sort_order: number;
}

export interface SessionRow {
  id: string;
  email: string;
  name: string;
  picture: string;
  expires_at: number;
  created_at: number;
  last_seen_at: number;
  user_agent: string;
  device_label: string;
  ip_hint: string;
}

export interface ApiTokenRow {
  id: string;
  name: string;
  token_prefix: string;
  token_hash: string;
  scopes: string;
  expires_at: number | null;
  last_used_at: number | null;
  created_at: number;
  revoked_at: number | null;
}

export interface AuditLogRow {
  id: string;
  record_id: string;
  action: 'create' | 'update' | 'delete' | 'restore';
  actor_type: 'session' | 'pat' | 'import';
  actor_name: string;
  before_json: string | null;
  after_json: string | null;
  created_at: string;
}

export interface AppMetaRow {
  key: string;
  value: string;
  updated_at: string;
}

export const PAYMENT_METHODS = ['신용카드', '체크카드', '현금', '계좌이체'] as const;
export const INCOME_CATEGORIES = ['급여', '수입기타'] as const;
export const EXPENSE_CATEGORIES = [
  '식비',
  '교통/차량',
  '카드결제',
  '저축',
  '주거/통신',
  '생활용품',
  '의복',
  '건강/문화',
  '교육/육아',
  '공과금',
  '경조사',
  '용돈',
  '이자',
] as const;
