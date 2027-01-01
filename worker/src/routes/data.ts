import { Hono } from 'hono';
import type { AppEnv, RecordRow, TemplateRow } from '../types';
import type { SqlStatement } from '../db/types';
import { getTodayKstDate } from '../lib/crypto';
import { buildSqliteDump, normalizeDateString, parseCsv, serializeCsv } from '../lib/csv';
import { requireAuth, requireScope, requireSessionOnly } from '../middleware/auth';
import { getSheetsBackupStatus, runGoogleSheetsBackup } from '../services/sheets-backup';

const dataRoutes = new Hono<AppEnv>();

dataRoutes.use('*', requireAuth);

/**
 * GET /api/backup/sheets/status
 */
dataRoutes.get('/backup/sheets/status', requireScope('read'), async (c) => {
  const db = c.get('db');
  const status = await getSheetsBackupStatus(db, c.env);
  return c.json({
    success: true,
    data: status,
  });
});

/**
 * POST /api/backup/sheets
 * Browser session only: manually trigger in-place update of the backup Google Sheet.
 */
dataRoutes.post('/backup/sheets', requireSessionOnly, async (c) => {
  const db = c.get('db');
  const body = await c.req.json<{ force?: boolean }>().catch(() => ({} as { force?: boolean }));
  try {
    const status = await runGoogleSheetsBackup(db, c.env, 'manual', { force: Boolean(body?.force) });
    if (!status.configured) {
      return c.json({ success: false, error: status.message || '백업 시크릿이 설정되지 않았습니다.' }, 400);
    }
    return c.json({
      success: true,
      data: status,
    });
  } catch (err) {
    return c.json(
      { success: false, error: err instanceof Error ? err.message : 'Google Sheets 백업에 실패했습니다.' },
      500
    );
  }
});

/**
 * GET /api/export/csv?target=records|templates
 * Returns UTF-8 BOM CSV directly openable in Excel / Google Sheets.
 */
dataRoutes.get('/export/csv', requireScope('read'), async (c) => {
  const db = c.get('db');
  const target = c.req.query('target') === 'templates' ? 'templates' : 'records';
  const today = getTodayKstDate();

  if (target === 'templates') {
    const rows = await db.queryAll<TemplateRow>(
      `SELECT id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order
       FROM templates
       ORDER BY sort_order ASC, created ASC`
    );

    const csv = serializeCsv(
      ['id', 'name', 'type', 'amount', 'memo', 'method', 'category', 'useCount', 'lastUsedAt', 'created', 'updated', 'sortOrder'],
      rows.map((r) => [
        r.id,
        r.name,
        r.type,
        r.amount,
        r.memo,
        r.method,
        r.category,
        r.use_count,
        r.last_used_at,
        r.created,
        r.updated,
        r.sort_order,
      ])
    );

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="moni-templates-${today}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const rows = await db.queryAll<RecordRow>(
    `SELECT id, date, amount, memo, note, method, category, created, updated
     FROM records
     ORDER BY date DESC, created DESC, id DESC`
  );

  const csv = serializeCsv(
    ['id', 'date', 'amount', 'memo', 'note', 'method', 'category', 'created', 'updated'],
    rows.map((r) => [r.id, r.date, r.amount, r.memo, r.note, r.method, r.category, r.created, r.updated])
  );

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="moni-records-${today}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
});

/**
 * GET /api/export/sql
 * Returns a complete standard SQLite dump for full data sovereignty.
 */
dataRoutes.get('/export/sql', requireScope('read'), async (c) => {
  const db = c.get('db');
  const today = getTodayKstDate();

  const [records, templates] = await Promise.all([
    db.queryAll<RecordRow>(
      `SELECT id, date, amount, memo, note, method, category, created, updated
       FROM records
       ORDER BY date DESC, created DESC, id DESC`
    ),
    db.queryAll<TemplateRow>(
      `SELECT id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order
       FROM templates
       ORDER BY sort_order ASC, created ASC`
    ),
  ]);

  const dump = buildSqliteDump(records, templates);

  return new Response(dump, {
    headers: {
      'Content-Type': 'application/sql; charset=utf-8',
      'Content-Disposition': `attachment; filename="moni-backup-${today}.sql"`,
      'Cache-Control': 'no-store',
    },
  });
});

/**
 * POST /api/import/csv
 * Browser session only: imports Data or Templates CSV idempotently.
 */
dataRoutes.post('/import/csv', requireSessionOnly, async (c) => {
  const body = await c.req.json<{ target?: string; csv?: string }>().catch(() => null);
  if (!body || typeof body.csv !== 'string' || !body.csv.trim()) {
    return c.json({ success: false, error: 'CSV 내용이 비어 있습니다.' }, 400);
  }

  const target = body.target === 'templates' ? 'templates' : 'records';
  const parsedRows = parseCsv(body.csv);
  if (parsedRows.length < 2) {
    return c.json({ success: false, error: '헤더와 최소 1개 이상의 데이터 행이 필요합니다.' }, 400);
  }

  const headers = parsedRows[0].map((h) => h.trim().toLowerCase());
  const colIndex = (name: string) => headers.indexOf(name.toLowerCase());
  const db = c.get('db');
  const now = new Date().toISOString();

  const statements: SqlStatement[] = [];
  let skipped = 0;

  if (target === 'records') {
    const idxId = colIndex('id');
    const idxDate = colIndex('date');
    const idxAmount = colIndex('amount');
    const idxMemo = colIndex('memo');
    const idxNote = colIndex('note');
    const idxMethod = colIndex('method');
    const idxCategory = colIndex('category');
    const idxCreated = colIndex('created');
    const idxUpdated = colIndex('updated');

    if (idxDate === -1 || idxAmount === -1) {
      return c.json(
        { success: false, error: 'Data CSV에는 최소 date, amount 컬럼이 있어야 합니다.' },
        400
      );
    }

    for (let i = 1; i < parsedRows.length; i++) {
      const row = parsedRows[i];
      const date = normalizeDateString(row[idxDate] ?? '');
      const rawAmountStr = (row[idxAmount] ?? '').replace(/,/g, '').trim();
      const amount = Number(rawAmountStr);

      if (!date || !rawAmountStr || !Number.isFinite(amount)) {
        skipped++;
        continue;
      }

      const id = idxId >= 0 && row[idxId]?.trim() ? row[idxId].trim() : crypto.randomUUID();
      const memo = idxMemo >= 0 ? (row[idxMemo] ?? '').trim() : '';
      const note = idxNote >= 0 ? (row[idxNote] ?? '').trim() : '';
      const method = idxMethod >= 0 ? (row[idxMethod] ?? '').trim() : '';
      const category = idxCategory >= 0 ? (row[idxCategory] ?? '').trim() : '';
      const created = idxCreated >= 0 && row[idxCreated]?.trim() ? row[idxCreated].trim() : now;
      const updated = idxUpdated >= 0 && row[idxUpdated]?.trim() ? row[idxUpdated].trim() : created;

      statements.push({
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
        params: [id, date, amount, memo, note, method, category, created, updated],
      });
    }
  } else {
    const idxId = colIndex('id');
    const idxName = colIndex('name');
    const idxType = colIndex('type');
    const idxAmount = colIndex('amount');
    const idxMemo = colIndex('memo');
    const idxNote = colIndex('note');
    const idxMethod = colIndex('method');
    const idxCategory = colIndex('category');
    const idxUseCount = colIndex('usecount');
    const idxLastUsedAt = colIndex('lastusedat');
    const idxCreated = colIndex('created');
    const idxUpdated = colIndex('updated');
    const idxSortOrder = colIndex('sortorder');

    if (idxName === -1 || idxType === -1) {
      return c.json(
        { success: false, error: 'Templates CSV에는 최소 name, type 컬럼이 있어야 합니다.' },
        400
      );
    }

    for (let i = 1; i < parsedRows.length; i++) {
      const row = parsedRows[i];
      const name = (row[idxName] ?? '').trim();
      const type = (row[idxType] ?? '').trim();
      if (!name || (type !== 'income' && type !== 'expense')) {
        skipped++;
        continue;
      }

      const id = idxId >= 0 && row[idxId]?.trim() ? row[idxId].trim() : crypto.randomUUID();
      const rawAmountStr = idxAmount >= 0 ? (row[idxAmount] ?? '').replace(/,/g, '').trim() : '';
      const parsedAmount = rawAmountStr ? Number(rawAmountStr) : null;
      const amount = parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null;
      const memo = idxMemo >= 0 && row[idxMemo]?.trim() ? row[idxMemo].trim() : null;
      const method = idxMethod >= 0 && row[idxMethod]?.trim() ? row[idxMethod].trim() : null;
      const category = idxCategory >= 0 && row[idxCategory]?.trim() ? row[idxCategory].trim() : null;
      const useCount = idxUseCount >= 0 ? Number.parseInt(row[idxUseCount] ?? '0', 10) || 0 : 0;
      const lastUsedAt = idxLastUsedAt >= 0 && row[idxLastUsedAt]?.trim() ? row[idxLastUsedAt].trim() : null;
      const created = idxCreated >= 0 && row[idxCreated]?.trim() ? row[idxCreated].trim() : now;
      const updated = idxUpdated >= 0 && row[idxUpdated]?.trim() ? row[idxUpdated].trim() : created;
      const parsedSortOrder = idxSortOrder >= 0 ? Number.parseInt(row[idxSortOrder] ?? '', 10) : Number.NaN;
      const sortOrder = Number.isNaN(parsedSortOrder) ? i : parsedSortOrder;

      statements.push({
        sql: `INSERT INTO templates (id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                type = excluded.type,
                amount = excluded.amount,
                memo = excluded.memo,
                method = excluded.method,
                category = excluded.category,
                use_count = excluded.use_count,
                last_used_at = excluded.last_used_at,
                updated = excluded.updated,
                sort_order = excluded.sort_order`,
        params: [id, name, type, amount, memo, method, category, useCount, lastUsedAt, created, updated, sortOrder],
      });
    }
  }

  const CHUNK_SIZE = 40;
  for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
    await db.batch(statements.slice(i, i + CHUNK_SIZE));
  }

  return c.json({
    success: true,
    data: {
      target,
      imported: statements.length,
      skipped,
      total: parsedRows.length - 1,
    },
  });
});

export default dataRoutes;
