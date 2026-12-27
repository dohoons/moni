import { Hono } from 'hono';
import type { ApiTokenRow, AppEnv, TokenScope } from '../types';
import { randomBase64Url, sha256Hex } from '../lib/crypto';
import { requireAuth, requireSessionOnly } from '../middleware/auth';

const VALID_SCOPES = new Set<TokenScope>(['read', 'append', 'write']);

function mapToken(row: ApiTokenRow) {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    scopes: row.scopes.split(',').filter(Boolean) as TokenScope[],
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
  };
}

const tokensRoutes = new Hono<AppEnv>();

// PAT management is strictly restricted to browser sessions
tokensRoutes.use('*', requireAuth, requireSessionOnly);

tokensRoutes.get('/', async (c) => {
  const db = c.get('db');
  const rows = await db.queryAll<ApiTokenRow>(
    `SELECT id, name, token_prefix, token_hash, scopes, expires_at, last_used_at, created_at, revoked_at
     FROM api_tokens
     WHERE revoked_at IS NULL
     ORDER BY created_at DESC`
  );

  return c.json({
    success: true,
    data: rows.map(mapToken),
  });
});

tokensRoutes.post('/', async (c) => {
  const body = await c.req.json<{
    name?: unknown;
    scopes?: unknown;
    expiresInDays?: unknown;
  }>().catch(() => null);

  if (!body) {
    return c.json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 60) {
    return c.json({ success: false, error: '토큰 이름은 1~60자여야 합니다.' }, 400);
  }

  const rawScopes = Array.isArray(body.scopes) ? body.scopes : ['read'];
  const scopes = Array.from(
    new Set(rawScopes.map((s) => String(s).trim()).filter((s): s is TokenScope => VALID_SCOPES.has(s as TokenScope)))
  );
  if (scopes.length === 0) {
    return c.json({ success: false, error: '최소 1개 이상의 권한(read, append, write)이 필요합니다.' }, 400);
  }

  const now = Date.now();
  let expiresAt: number | null = null;
  if (body.expiresInDays !== undefined && body.expiresInDays !== null && body.expiresInDays !== '') {
    const days = Number(body.expiresInDays);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      return c.json({ success: false, error: '만료 기간은 1~3650일 사이여야 합니다.' }, 400);
    }
    expiresAt = now + Math.round(days) * 24 * 60 * 60 * 1000;
  }

  const id = crypto.randomUUID();
  const rawToken = `moni_${randomBase64Url(32)}`;
  const tokenPrefix = rawToken.slice(0, 12);
  const tokenHash = await sha256Hex(rawToken);
  const scopeStr = scopes.join(',');

  const db = c.get('db');
  await db.execute(
    `INSERT INTO api_tokens (id, name, token_prefix, token_hash, scopes, expires_at, last_used_at, created_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL)`,
    [id, name, tokenPrefix, tokenHash, scopeStr, expiresAt, now]
  );

  return c.json({
    success: true,
    data: {
      token: rawToken,
      meta: {
        id,
        name,
        tokenPrefix,
        scopes,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        lastUsedAt: null,
        createdAt: new Date(now).toISOString(),
        revokedAt: null,
      },
    },
  });
});

tokensRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');
  const now = Date.now();
  const res = await db.execute(
    'UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
    [now, id]
  );

  if (res.changes === 0) {
    return c.json({ success: false, error: 'Token not found' }, 404);
  }

  return c.json({
    success: true,
    data: { id },
  });
});

export default tokensRoutes;
