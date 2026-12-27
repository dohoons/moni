import { Hono } from 'hono';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
  type AppEnv,
  type TemplateRow,
} from '../types';
import { requireAuth, requireScope } from '../middleware/auth';

const PAYMENT_METHOD_SET = new Set<string>(PAYMENT_METHODS);
const INCOME_CATEGORY_SET = new Set<string>(INCOME_CATEGORIES);
const EXPENSE_CATEGORY_SET = new Set<string>(EXPENSE_CATEGORIES);

function mapTemplate(row: TemplateRow) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
    memo: row.memo || null,
    method: row.method || null,
    category: row.category || null,
    useCount: Number(row.use_count) || 0,
    lastUsedAt: row.last_used_at || null,
    created: row.created,
    updated: row.updated || row.created,
    sortOrder: Number(row.sort_order) || 0,
  };
}

interface NormalizedTemplate {
  name?: string;
  type?: 'income' | 'expense';
  amount?: number | null;
  memo?: string | null;
  method?: string | null;
  category?: string | null;
}

function normalizeTemplateInput(
  input: Record<string, unknown>,
  options: { requireName: boolean }
): NormalizedTemplate {
  const name = input.name !== undefined ? String(input.name).trim() : undefined;
  const type = input.type as 'income' | 'expense' | undefined;
  const memo =
    input.memo !== undefined ? (input.memo ? String(input.memo).trim() : null) : undefined;
  const method =
    input.method !== undefined ? (input.method ? String(input.method).trim() : null) : undefined;
  const category =
    input.category !== undefined ? (input.category ? String(input.category).trim() : null) : undefined;

  let amount: number | null | undefined;
  if (input.amount !== undefined) {
    if (input.amount === '' || input.amount === null) {
      amount = null;
    } else {
      const parsed = Number(input.amount);
      if (!Number.isFinite(parsed)) {
        throw new Error('Invalid amount');
      }
      amount = parsed;
    }
  }

  if (options.requireName && !name) {
    throw new Error('Missing required field: name');
  }
  if (type !== undefined && type !== 'income' && type !== 'expense') {
    throw new Error('Invalid type');
  }
  if (method !== undefined && method !== null && !PAYMENT_METHOD_SET.has(method)) {
    throw new Error('Invalid payment method');
  }

  return { name, type, amount, memo, method, category };
}

function validateMergedTemplate(merged: {
  name: string;
  type: 'income' | 'expense';
  amount: number | null;
  memo: string | null;
  method: string | null;
  category: string | null;
}) {
  if (!merged.name) {
    throw new Error('Missing required field: name');
  }
  if (merged.amount !== null) {
    if (merged.type === 'income' && merged.amount < 0) {
      merged.amount = Math.abs(merged.amount);
    }
    if (merged.type === 'expense' && merged.amount > 0) {
      merged.amount = -Math.abs(merged.amount);
    }
  }
  if (merged.category) {
    const validSet = merged.type === 'income' ? INCOME_CATEGORY_SET : EXPENSE_CATEGORY_SET;
    if (!validSet.has(merged.category)) {
      throw new Error('Invalid category for template type');
    }
  }
  if (merged.amount === null && !merged.memo && !merged.method && !merged.category) {
    throw new Error('Template requires at least one value');
  }
}

const templatesRoutes = new Hono<AppEnv>();

templatesRoutes.use('*', requireAuth);

templatesRoutes.get('/', requireScope('read'), async (c) => {
  const db = c.get('db');
  const rows = await db.queryAll<TemplateRow>(
    `SELECT id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order
     FROM templates
     ORDER BY sort_order ASC, created ASC`
  );
  return c.json({
    success: true,
    data: rows.map(mapTemplate),
  });
});

templatesRoutes.post('/', requireScope('write'), async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) {
    return c.json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  let normalized: NormalizedTemplate;
  try {
    normalized = normalizeTemplateInput(body, { requireName: true });
    if (!normalized.type) {
      throw new Error('Missing required field: type');
    }
    const merged = {
      name: normalized.name!,
      type: normalized.type,
      amount: normalized.amount ?? null,
      memo: normalized.memo ?? null,
      method: normalized.method ?? null,
      category: normalized.category ?? null,
    };
    validateMergedTemplate(merged);

    const db = c.get('db');
    const maxRow = await db.queryFirst<{ max_sort: number | null }>(
      'SELECT MAX(sort_order) AS max_sort FROM templates'
    );
    const nextSortOrder = (maxRow?.max_sort ?? 0) + 1;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await db.execute(
      `INSERT INTO templates (id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)`,
      [id, merged.name, merged.type, merged.amount, merged.memo, merged.method, merged.category, now, now, nextSortOrder]
    );

    return c.json({
      success: true,
      data: mapTemplate({
        id,
        name: merged.name,
        type: merged.type,
        amount: merged.amount,
        memo: merged.memo,
        method: merged.method,
        category: merged.category,
        use_count: 0,
        last_used_at: null,
        created: now,
        updated: now,
        sort_order: nextSortOrder,
      }),
    });
  } catch (err) {
    return c.json({ success: false, error: err instanceof Error ? err.message : 'Invalid template' }, 400);
  }
});

templatesRoutes.put('/reorder', requireScope('write'), async (c) => {
  const body = await c.req.json<{ ids?: unknown }>().catch(() => null);
  if (!body || !Array.isArray(body.ids) || body.ids.length === 0) {
    return c.json({ success: false, error: 'Missing required field: ids' }, 400);
  }

  const ids = body.ids.map((id) => String(id));
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length !== ids.length) {
    return c.json({ success: false, error: 'Duplicate template id in ids' }, 400);
  }

  const db = c.get('db');
  const existingRows = await db.queryAll<{ id: string }>(
    'SELECT id FROM templates ORDER BY sort_order ASC, created ASC'
  );
  const existingSet = new Set(existingRows.map((r) => r.id));

  for (const id of uniqueIds) {
    if (!existingSet.has(id)) {
      return c.json({ success: false, error: `Template not found: ${id}` }, 404);
    }
  }

  const missingIds = existingRows.map((r) => r.id).filter((id) => !uniqueIds.includes(id));
  const finalOrder = [...uniqueIds, ...missingIds];

  await db.batch(
    finalOrder.map((id, index) => ({
      sql: 'UPDATE templates SET sort_order = ? WHERE id = ?',
      params: [index + 1, id],
    }))
  );

  return c.json({
    success: true,
    data: { ids: finalOrder },
  });
});

templatesRoutes.patch('/:id', requireScope('write'), async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body) {
    return c.json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const db = c.get('db');
  const existing = await db.queryFirst<TemplateRow>(
    `SELECT id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order
     FROM templates WHERE id = ?`,
    [id]
  );
  if (!existing) {
    return c.json({ success: false, error: 'Template not found' }, 404);
  }

  try {
    const normalized = normalizeTemplateInput(body, { requireName: false });
    const merged = {
      name: normalized.name !== undefined ? normalized.name : existing.name,
      type: normalized.type !== undefined ? normalized.type : existing.type,
      amount: normalized.amount !== undefined ? normalized.amount : existing.amount,
      memo: normalized.memo !== undefined ? normalized.memo : existing.memo,
      method: normalized.method !== undefined ? normalized.method : existing.method,
      category: normalized.category !== undefined ? normalized.category : existing.category,
    };
    validateMergedTemplate(merged);

    const now = new Date().toISOString();
    await db.execute(
      `UPDATE templates
       SET name = ?, type = ?, amount = ?, memo = ?, method = ?, category = ?, updated = ?
       WHERE id = ?`,
      [merged.name, merged.type, merged.amount, merged.memo, merged.method, merged.category, now, id]
    );

    return c.json({
      success: true,
      data: mapTemplate({
        ...existing,
        ...merged,
        updated: now,
      }),
    });
  } catch (err) {
    return c.json({ success: false, error: err instanceof Error ? err.message : 'Invalid template' }, 400);
  }
});

templatesRoutes.delete('/:id', requireScope('write'), async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');
  const res = await db.execute('DELETE FROM templates WHERE id = ?', [id]);
  if (res.changes === 0) {
    return c.json({ success: false, error: 'Template not found' }, 404);
  }
  return c.json({
    success: true,
    data: { id },
  });
});

templatesRoutes.post('/:id/use', requireScope('append'), async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');
  const existing = await db.queryFirst<{ id: string; use_count: number }>(
    'SELECT id, use_count FROM templates WHERE id = ?',
    [id]
  );
  if (!existing) {
    return c.json({ success: false, error: 'Template not found' }, 404);
  }

  const now = new Date().toISOString();
  const nextUseCount = (Number(existing.use_count) || 0) + 1;
  await db.execute(
    'UPDATE templates SET use_count = ?, last_used_at = ?, updated = ? WHERE id = ?',
    [nextUseCount, now, now, id]
  );

  return c.json({
    success: true,
    data: {
      id,
      useCount: nextUseCount,
      lastUsedAt: now,
      updated: now,
    },
  });
});

export default templatesRoutes;
