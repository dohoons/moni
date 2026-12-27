import type { SqlDatabase, SqlExecuteResult, SqlParam, SqlStatement } from './types';

export function createD1Adapter(d1: D1Database): SqlDatabase {
  return {
    async queryAll<T>(sql: string, params: SqlParam[] = []): Promise<T[]> {
      const result = await d1.prepare(sql).bind(...params).all<T>();
      return result.results ?? [];
    },

    async queryFirst<T>(sql: string, params: SqlParam[] = []): Promise<T | null> {
      const row = await d1.prepare(sql).bind(...params).first<T>();
      return row ?? null;
    },

    async execute(sql: string, params: SqlParam[] = []): Promise<SqlExecuteResult> {
      const result = await d1.prepare(sql).bind(...params).run();
      return { changes: result.meta?.changes ?? 0 };
    },

    async batch(statements: SqlStatement[]): Promise<void> {
      if (statements.length === 0) return;
      const prepared = statements.map((stmt) =>
        d1.prepare(stmt.sql).bind(...(stmt.params ?? []))
      );
      await d1.batch(prepared);
    },
  };
}
