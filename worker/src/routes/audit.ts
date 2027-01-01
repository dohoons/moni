import { Hono } from 'hono';
import type { AppEnv, AuditLogRow, RecordRow } from '../types';
import { requireAuth, requireSessionOnly } from '../middleware/auth';

function safeParseRecord(raw: string | null): RecordRow | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RecordRow;
  } catch {
    return null;
  }
}

const auditRoutes = new Hono<AppEnv>();

// Audit inspection & point-in-time restore are strictly session-only
auditRoutes.use('*', requireAuth, requireSessionOnly);

/**
 * GET /api/audit?limit=50&actorType=pat|session
 */
auditRoutes.get('/', async (c) => {
  const db = c.get('db');
  const rawLimit = Number.parseInt(c.req.query('limit') ?? '50', 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;
  const actorType = c.req.query('actorType');

  const rows =
    actorType === 'pat' || actorType === 'session' || actorType === 'import'
      ? await db.queryAll<AuditLogRow>(
          `SELECT id, record_id, action, actor_type, actor_name, before_json, after_json, created_at
           FROM record_audit_logs
           WHERE actor_type = ?
           ORDER BY created_at DESC
           LIMIT ?`,
          [actorType, limit]
        )
      : await db.queryAll<AuditLogRow>(
          `SELECT id, record_id, action, actor_type, actor_name, before_json, after_json, created_at
           FROM record_audit_logs
           ORDER BY created_at DESC
           LIMIT ?`,
          [limit]
        );

  return c.json({
    success: true,
    data: rows.map((row) => ({
      id: row.id,
      recordId: row.record_id,
      action: row.action,
      actorType: row.actor_type,
      actorName: row.actor_name,
      before: safeParseRecord(row.before_json),
      after: safeParseRecord(row.after_json),
      createdAt: row.created_at,
    })),
  });
});

/**
 * POST /api/audit/:id/restore
 * Reverts a logged change:
 * - If the log had a `before` snapshot (update / delete / restore), restores that exact row.
 * - If the log was a `create` (no `before`), deletes the created row.
 */
auditRoutes.post('/:id/restore', async (c) => {
  const auditId = c.req.param('id');
  const db = c.get('db');
  const log = await db.queryFirst<AuditLogRow>(
    `SELECT id, record_id, action, actor_type, actor_name, before_json, after_json, created_at
     FROM record_audit_logs
     WHERE id = ?`,
    [auditId]
  );

  if (!log) {
    return c.json({ success: false, error: 'Audit entry not found' }, 404);
  }

  const current = await db.queryFirst<RecordRow>(
    'SELECT id, date, amount, memo, note, method, category, created, updated FROM records WHERE id = ?',
    [log.record_id]
  );

  const before = safeParseRecord(log.before_json);
  const auth = c.get('auth');
  const nowIso = new Date().toISOString();

  if (before) {
    const restoredRow: RecordRow = {
      ...before,
      note: before.note || '',
      updated: nowIso,
    };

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
                created = excluded.created,
                updated = excluded.updated`,
        params: [
          restoredRow.id,
          restoredRow.date,
          restoredRow.amount,
          restoredRow.memo || '',
          restoredRow.note || '',
          restoredRow.method || '',
          restoredRow.category || '',
          restoredRow.created,
          restoredRow.updated,
        ],
      },
      {
        sql: `INSERT INTO record_audit_logs (id, record_id, action, actor_type, actor_name, before_json, after_json, created_at)
              VALUES (?, ?, 'restore', 'session', ?, ?, ?, ?)`,
        params: [
          crypto.randomUUID(),
          restoredRow.id,
          auth.email,
          current ? JSON.stringify(current) : null,
          JSON.stringify(restoredRow),
          nowIso,
        ],
      },
    ]);

    return c.json({
      success: true,
      data: { recordId: restoredRow.id, mode: 'restored_row' },
    });
  }

  // Original action was 'create' (before === null) → revert by deleting the record
  await db.batch([
    {
      sql: 'DELETE FROM records WHERE id = ?',
      params: [log.record_id],
    },
    {
      sql: `INSERT INTO record_audit_logs (id, record_id, action, actor_type, actor_name, before_json, after_json, created_at)
            VALUES (?, ?, 'restore', 'session', ?, ?, NULL, ?)`,
      params: [
        crypto.randomUUID(),
        log.record_id,
        auth.email,
        current ? JSON.stringify(current) : null,
        nowIso,
      ],
    },
  ]);

  return c.json({
    success: true,
    data: { recordId: log.record_id, mode: 'deleted_created_row' },
  });
});

export default auditRoutes;
