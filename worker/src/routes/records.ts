import { Hono } from 'hono';
import type { AppEnv, RecordRow } from '../types';
import type { SqlParam } from '../db/types';
import { getTodayKstDate } from '../lib/crypto';
import { normalizeDateString } from '../lib/csv';
import { requireAuth, requireScope } from '../middleware/auth';

const ALLOWED_SEARCH_FIELDS = new Set(['memo', 'note', 'category', 'method']);

function mapRecord(row: RecordRow) {
  return {
    id: row.id,
    date: row.date,
    amount: Number(row.amount),
    memo: row.memo ?? '',
    note: row.note ?? '',
    method: row.method ? row.method : null,
    category: row.category ? row.category : null,
    created: row.created,
    updated: row.updated || row.created,
  };
}

function parseLimit(raw: string | undefined, defaultValue: number, maxValue = 200): number {
  if (!raw) return defaultValue;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultValue;
  return Math.min(parsed, maxValue);
}

function normalizeSearchFields(raw: string | undefined): string[] {
  if (!raw) return ['memo', 'note'];
  const fields = raw
    .split(',')
    .map((f) => f.trim())
    .filter((f) => ALLOWED_SEARCH_FIELDS.has(f));
  return fields.length > 0 ? Array.from(new Set(fields)) : ['memo', 'note'];
}

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (ch) => `\\${ch}`);
}

interface RecordsSummaryRow {
  total_count: number;
  total_amount: number;
  income_total: number;
  expense_total: number;
}

interface YearRangeRow {
  min_year: string | null;
  max_year: string | null;
}

function parseOptionalYear(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1970 && parsed <= 2100 ? parsed : null;
}

async function resolveCursorCondition(
  db: AppEnv['Variables']['db'],
  cursor: string | undefined
): Promise<{ clause: string; params: SqlParam[] } | null> {
  if (!cursor) return null;
  const [cursorDate, cursorId] = cursor.split('|');
  if (!cursorDate || !cursorId) return null;

  const anchor = await db.queryFirst<{ date: string; created: string; id: string }>(
    'SELECT date, created, id FROM records WHERE id = ?',
    [cursorId]
  );
  if (anchor) {
    return {
      clause: '(date < ? OR (date = ? AND created < ?) OR (date = ? AND created = ? AND id < ?))',
      params: [anchor.date, anchor.date, anchor.created, anchor.date, anchor.created, anchor.id],
    };
  }
  return {
    clause: '(date < ? OR (date = ? AND id < ?))',
    params: [cursorDate, cursorDate, cursorId],
  };
}

function paginateRows(rows: RecordRow[], limit: number) {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow ? `${lastRow.date}|${lastRow.id}` : null;
  return {
    data: pageRows.map(mapRecord),
    page: { hasMore, nextCursor },
  };
}

async function queryRecordsSummary(
  db: AppEnv['Variables']['db'],
  baseWhereClause: string,
  baseParams: SqlParam[],
  includeYearRange: boolean
) {
  const summaryPromise = db.queryFirst<RecordsSummaryRow>(
    `SELECT
       COUNT(*) AS total_count,
       COALESCE(SUM(amount), 0) AS total_amount,
       COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS income_total,
       COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0) AS expense_total
     FROM records
     ${baseWhereClause}`,
    baseParams
  );

  const yearRangePromise = includeYearRange
    ? db.queryFirst<YearRangeRow>(
        `SELECT
           (SELECT substr(date, 1, 4) FROM records ORDER BY date ASC LIMIT 1) AS min_year,
           (SELECT substr(date, 1, 4) FROM records ORDER BY date DESC LIMIT 1) AS max_year`
      )
    : Promise.resolve(null);

  const [summaryRow, yearRangeRow] = await Promise.all([summaryPromise, yearRangePromise]);

  return {
    totalCount: Number(summaryRow?.total_count) || 0,
    totalAmount: Number(summaryRow?.total_amount) || 0,
    incomeTotal: Number(summaryRow?.income_total) || 0,
    expenseTotal: Number(summaryRow?.expense_total) || 0,
    ...(includeYearRange
      ? {
          minYear: parseOptionalYear(yearRangeRow?.min_year),
          maxYear: parseOptionalYear(yearRangeRow?.max_year),
        }
      : {}),
  };
}

const recordsRoutes = new Hono<AppEnv>();

recordsRoutes.use('*', requireAuth);

/**
 * GET /api/records
 * Supports startDate, endDate, limit, cursor ("date|id"), includeSummary=1, and optional q + fields.
 */
recordsRoutes.get('/', requireScope('read'), async (c) => {
  const db = c.get('db');
  const startDate = c.req.query('startDate')?.trim();
  const endDate = c.req.query('endDate')?.trim();
  const q = c.req.query('q')?.trim();
  const fieldsParam = c.req.query('fields');
  const cursor = c.req.query('cursor')?.trim();
  const includeSummary = c.req.query('includeSummary') === '1' && !cursor;
  const limit = parseLimit(c.req.query('limit'), q ? 40 : 20, 500);

  const baseConditions: string[] = [];
  const baseParams: SqlParam[] = [];

  if (startDate) {
    baseConditions.push('date >= ?');
    baseParams.push(startDate);
  }
  if (endDate) {
    baseConditions.push('date <= ?');
    baseParams.push(endDate);
  }
  if (q) {
    const fields = normalizeSearchFields(fieldsParam);
    const pattern = `%${escapeLike(q)}%`;
    const orClauses = fields.map((field) => `${field} LIKE ? ESCAPE '\\' COLLATE NOCASE`);
    baseConditions.push(`(${orClauses.join(' OR ')})`);
    for (let i = 0; i < fields.length; i++) {
      baseParams.push(pattern);
    }
  }

  const cursorCond = await resolveCursorCondition(db, cursor);
  const queryConditions = cursorCond ? [...baseConditions, cursorCond.clause] : baseConditions;
  const queryParams = cursorCond ? [...baseParams, ...cursorCond.params] : baseParams;

  const baseWhereClause = baseConditions.length > 0 ? `WHERE ${baseConditions.join(' AND ')}` : '';
  const whereClause = queryConditions.length > 0 ? `WHERE ${queryConditions.join(' AND ')}` : '';

  const [rows, summary] = await Promise.all([
    db.queryAll<RecordRow>(
      `SELECT id, date, amount, memo, note, method, category, created, updated
       FROM records
       ${whereClause}
       ORDER BY date DESC, created DESC, id DESC
       LIMIT ?`,
      [...queryParams, limit + 1]
    ),
    includeSummary ? queryRecordsSummary(db, baseWhereClause, baseParams, true) : Promise.resolve(undefined),
  ]);

  const { data, page } = paginateRows(rows, limit);

  return c.json({
    success: true,
    data,
    page,
    ...(summary ? { summary } : {}),
  });
});

/**
 * GET /api/records/search
 * Returns cursor-paginated matching records plus SQL-aggregated summary on the first page.
 */
recordsRoutes.get('/search', requireScope('read'), async (c) => {
  const q = c.req.query('q')?.trim();
  if (!q) {
    return c.json({ success: false, error: 'Missing required query parameter: q' }, 400);
  }

  const db = c.get('db');
  const fields = normalizeSearchFields(c.req.query('fields'));
  const cursor = c.req.query('cursor')?.trim();
  const limit = parseLimit(c.req.query('limit'), 40, 200);

  const pattern = `%${escapeLike(q)}%`;
  const baseConditions: string[] = [
    `(${fields.map((field) => `${field} LIKE ? ESCAPE '\\' COLLATE NOCASE`).join(' OR ')})`,
  ];
  const baseParams: SqlParam[] = fields.map(() => pattern);

  const cursorCond = await resolveCursorCondition(db, cursor);
  const queryConditions = cursorCond ? [...baseConditions, cursorCond.clause] : baseConditions;
  const queryParams = cursorCond ? [...baseParams, ...cursorCond.params] : baseParams;

  const baseWhereClause = `WHERE ${baseConditions.join(' AND ')}`;
  const whereClause = `WHERE ${queryConditions.join(' AND ')}`;

  const [rows, summary] = await Promise.all([
    db.queryAll<RecordRow>(
      `SELECT id, date, amount, memo, note, method, category, created, updated
       FROM records
       ${whereClause}
       ORDER BY date DESC, created DESC, id DESC
       LIMIT ?`,
      [...queryParams, limit + 1]
    ),
    !cursor ? queryRecordsSummary(db, baseWhereClause, baseParams, false) : Promise.resolve(undefined),
  ]);

  const { data, page } = paginateRows(rows, limit);

  return c.json({
    success: true,
    data,
    page,
    ...(summary ? { summary } : {}),
  });
});

/**
 * POST /api/records
 * Allowed for both 'append' and 'write' scopes. Atomically writes to record_audit_logs.
 */
recordsRoutes.post('/', requireScope('append'), async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) {
    return c.json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const rawAmount = Number(body.amount);
  if (body.amount === undefined || body.amount === null || !Number.isFinite(rawAmount)) {
    return c.json({ success: false, error: 'Missing or invalid field: amount' }, 400);
  }

  const date = body.date ? normalizeDateString(String(body.date)) : getTodayKstDate();
  if (!date) {
    return c.json({ success: false, error: 'Invalid date format (expected YYYY-MM-DD)' }, 400);
  }

  const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
  const memo = typeof body.memo === 'string' ? body.memo.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  const method = typeof body.method === 'string' ? body.method.trim() : '';
  const rawCategory = typeof body.category === 'string' ? body.category.trim() : '';
  const category = rawCategory || (rawAmount < 0 ? '식비' : '');
  const now = new Date().toISOString();
  const created = typeof body.created === 'string' && body.created ? body.created : now;
  const updated = typeof body.updated === 'string' && body.updated ? body.updated : created;

  const db = c.get('db');
  const auth = c.get('auth');
  const existing = await db.queryFirst<RecordRow>(
    'SELECT id, date, amount, memo, note, method, category, created, updated FROM records WHERE id = ?',
    [id]
  );

  // Append-only PAT cannot silently overwrite an existing record by colliding id
  if (existing && auth.type === 'pat' && !auth.scopes.has('write')) {
    return c.json({ success: false, error: 'Conflict: Record id already exists' }, 409);
  }

  const nextRow: RecordRow = { id, date, amount: rawAmount, memo, note, method, category, created, updated };
  const auditId = crypto.randomUUID();
  const actorName = auth.type === 'pat' ? auth.name : auth.email;

  await db.batch([
    {
      sql: `INSERT INTO records (id, date, amount, memo, note, method, category, created, updated)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              date = excluded.date,
              amount = excluded.amount,
              memo = excluded.memo,
              note = excluded.note,
              method = excluded.method,
              category = excluded.category,
              updated = excluded.updated`,
      params: [id, date, rawAmount, memo, note, method, category, created, updated],
    },
    {
      sql: `INSERT INTO record_audit_logs (id, record_id, action, actor_type, actor_name, before_json, after_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        auditId,
        id,
        existing ? 'update' : 'create',
        auth.type,
        actorName,
        existing ? JSON.stringify(existing) : null,
        JSON.stringify(nextRow),
        now,
      ],
    },
  ]);

  return c.json({
    success: true,
    data: { id, created, updated },
  });
});

/**
 * PATCH /api/records/:id
 * Atomically updates record and appends before/after snapshot to record_audit_logs.
 */
recordsRoutes.patch('/:id', requireScope('write'), async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) {
    return c.json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const db = c.get('db');
  const existing = await db.queryFirst<RecordRow>(
    'SELECT id, date, amount, memo, note, method, category, created, updated FROM records WHERE id = ?',
    [id]
  );
  if (!existing) {
    return c.json({ success: false, error: 'Record not found' }, 404);
  }

  const nextDate =
    body.date !== undefined ? normalizeDateString(String(body.date)) : existing.date;
  if (!nextDate) {
    return c.json({ success: false, error: 'Invalid date format (expected YYYY-MM-DD)' }, 400);
  }

  const nextAmount = body.amount !== undefined ? Number(body.amount) : existing.amount;
  if (!Number.isFinite(nextAmount)) {
    return c.json({ success: false, error: 'Invalid amount' }, 400);
  }

  const nextMemo =
    body.memo !== undefined ? (body.memo ? String(body.memo) : '') : existing.memo;
  const nextNote =
    body.note !== undefined ? (body.note ? String(body.note).trim() : '') : existing.note;
  const nextMethod =
    body.method !== undefined ? (body.method ? String(body.method) : '') : existing.method;
  const nextCategory =
    body.category !== undefined ? (body.category ? String(body.category) : '') : existing.category;
  const nowIso = new Date().toISOString();

  const nextRow: RecordRow = {
    id,
    date: nextDate,
    amount: nextAmount,
    memo: nextMemo,
    note: nextNote,
    method: nextMethod,
    category: nextCategory,
    created: existing.created,
    updated: nowIso,
  };

  const auth = c.get('auth');
  const actorName = auth.type === 'pat' ? auth.name : auth.email;

  await db.batch([
    {
      sql: `UPDATE records
            SET date = ?, amount = ?, memo = ?, note = ?, method = ?, category = ?, updated = ?
            WHERE id = ?`,
      params: [nextDate, nextAmount, nextMemo, nextNote, nextMethod, nextCategory, nowIso, id],
    },
    {
      sql: `INSERT INTO record_audit_logs (id, record_id, action, actor_type, actor_name, before_json, after_json, created_at)
            VALUES (?, ?, 'update', ?, ?, ?, ?, ?)`,
      params: [
        crypto.randomUUID(),
        id,
        auth.type,
        actorName,
        JSON.stringify(existing),
        JSON.stringify(nextRow),
        nowIso,
      ],
    },
  ]);

  return c.json({
    success: true,
    data: { id, updated: nowIso },
  });
});

/**
 * DELETE /api/records/:id
 * Atomically deletes record and preserves full before snapshot in record_audit_logs.
 */
recordsRoutes.delete('/:id', requireScope('write'), async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');
  const existing = await db.queryFirst<RecordRow>(
    'SELECT id, date, amount, memo, note, method, category, created, updated FROM records WHERE id = ?',
    [id]
  );
  if (!existing) {
    return c.json({ success: false, error: 'Record not found' }, 404);
  }

  const auth = c.get('auth');
  const actorName = auth.type === 'pat' ? auth.name : auth.email;
  const nowIso = new Date().toISOString();

  await db.batch([
    {
      sql: 'DELETE FROM records WHERE id = ?',
      params: [id],
    },
    {
      sql: `INSERT INTO record_audit_logs (id, record_id, action, actor_type, actor_name, before_json, after_json, created_at)
            VALUES (?, ?, 'delete', ?, ?, ?, NULL, ?)`,
      params: [crypto.randomUUID(), id, auth.type, actorName, JSON.stringify(existing), nowIso],
    },
  ]);

  return c.json({
    success: true,
    data: { id },
  });
});

export default recordsRoutes;
