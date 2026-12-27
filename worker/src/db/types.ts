/**
 * Vendor-neutral SQLite database interface.
 *
 * Keeping all SQL queries behind this thin interface makes migrating
 * from Cloudflare D1 to Turso, libSQL, or local SQLite a single-file swap.
 */

export type SqlParam = string | number | null;

export interface SqlStatement {
  sql: string;
  params?: SqlParam[];
}

export interface SqlExecuteResult {
  changes: number;
}

export interface SqlDatabase {
  queryAll<T>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryFirst<T>(sql: string, params?: SqlParam[]): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<SqlExecuteResult>;
  batch(statements: SqlStatement[]): Promise<void>;
}
