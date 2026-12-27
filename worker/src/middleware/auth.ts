import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { ApiTokenRow, AppEnv, AuthPrincipal, SessionRow, TokenScope } from '../types';
import { hmacSign, hmacVerify, sha256Hex } from '../lib/crypto';
import { extractClientMetadata } from '../lib/device';

export const SESSION_COOKIE_NAME = 'moni_session';
export const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days
const SESSION_RENEW_INTERVAL_MS = 24 * 60 * 60 * 1000; // Sliding renewal once per day
const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000; // Update last_seen_at / device metadata every 5 min

export function isSecureRequest(c: Context<AppEnv>): boolean {
  const url = new URL(c.req.url);
  return url.protocol === 'https:';
}

export async function issueSessionCookie(c: Context<AppEnv>, sessionId: string): Promise<void> {
  const sig = await hmacSign(c.env.SESSION_SECRET, sessionId);
  const value = `${sessionId}.${sig}`;
  setCookie(c, SESSION_COOKIE_NAME, value, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

function parseScopes(raw: string): Set<TokenScope> {
  const result = new Set<TokenScope>();
  for (const part of raw.split(',')) {
    const scope = part.trim();
    if (scope === 'read' || scope === 'append' || scope === 'write') {
      result.add(scope);
    }
  }
  return result;
}

export function hasScope(scopes: Set<TokenScope>, required: TokenScope): boolean {
  if (scopes.has('write')) return true;
  if (required === 'read') return scopes.has('read');
  if (required === 'append') return scopes.has('append');
  return false;
}

async function authenticateWithPat(c: Context<AppEnv>, rawToken: string): Promise<AuthPrincipal | null> {
  if (!rawToken.startsWith('moni_') || rawToken.length < 24) {
    return null;
  }

  const db = c.get('db');
  const hash = await sha256Hex(rawToken);
  const now = Date.now();

  const row = await db.queryFirst<ApiTokenRow>(
    `SELECT id, name, token_prefix, token_hash, scopes, expires_at, last_used_at, created_at, revoked_at
     FROM api_tokens
     WHERE token_hash = ? AND revoked_at IS NULL`,
    [hash]
  );

  if (!row) return null;
  if (row.expires_at !== null && row.expires_at <= now) return null;

  if (!row.last_used_at || now - row.last_used_at > 60_000) {
    const updatePromise = db.execute('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', [now, row.id]);
    c.executionCtx.waitUntil(updatePromise);
  }

  return {
    type: 'pat',
    email: c.env.ALLOWED_EMAIL,
    name: row.name,
    picture: '',
    scopes: parseScopes(row.scopes),
    tokenId: row.id,
  };
}

async function authenticateWithSessionCookie(c: Context<AppEnv>): Promise<AuthPrincipal | null> {
  const cookieValue = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookieValue) return null;

  const dotIndex = cookieValue.indexOf('.');
  if (dotIndex <= 0) return null;

  const sessionId = cookieValue.slice(0, dotIndex);
  const sig = cookieValue.slice(dotIndex + 1);
  if (!sessionId || !sig) return null;

  const validSig = await hmacVerify(c.env.SESSION_SECRET, sessionId, sig);
  if (!validSig) return null;

  const db = c.get('db');
  const now = Date.now();
  const row = await db.queryFirst<SessionRow>(
    `SELECT id, email, name, picture, expires_at, created_at, last_seen_at, user_agent, device_label, ip_hint
     FROM sessions
     WHERE id = ?`,
    [sessionId]
  );

  if (!row) return null;
  if (row.expires_at <= now) {
    c.executionCtx.waitUntil(db.execute('DELETE FROM sessions WHERE id = ?', [sessionId]));
    return null;
  }

  if (row.email.toLowerCase() !== c.env.ALLOWED_EMAIL.toLowerCase()) {
    return null;
  }

  if (now - row.last_seen_at > SESSION_RENEW_INTERVAL_MS) {
    const nextExpiry = now + SESSION_TTL_MS;
    const meta = extractClientMetadata(c);
    await issueSessionCookie(c, sessionId);
    c.executionCtx.waitUntil(
      db.execute(
        `UPDATE sessions
         SET expires_at = ?, last_seen_at = ?, user_agent = ?, device_label = ?, ip_hint = ?
         WHERE id = ?`,
        [nextExpiry, now, meta.userAgent, meta.deviceLabel, meta.ipHint, sessionId]
      )
    );
  } else if (!row.device_label || now - row.last_seen_at > SESSION_TOUCH_INTERVAL_MS) {
    const meta = extractClientMetadata(c);
    c.executionCtx.waitUntil(
      db.execute(
        `UPDATE sessions
         SET last_seen_at = ?, user_agent = ?, device_label = ?, ip_hint = ?
         WHERE id = ?`,
        [now, meta.userAgent, meta.deviceLabel, meta.ipHint, sessionId]
      )
    );
  }

  return {
    type: 'session',
    email: row.email,
    name: row.name,
    picture: row.picture,
    scopes: new Set<TokenScope>(['read', 'append', 'write']),
    sessionId: row.id,
  };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  let principal: AuthPrincipal | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    principal = await authenticateWithPat(c, token);
    if (!principal) {
      return c.json({ success: false, error: 'Unauthorized: Invalid or expired API token' }, 401);
    }
  } else {
    principal = await authenticateWithSessionCookie(c);
    if (!principal) {
      return c.json({ success: false, error: 'Unauthorized: Session required' }, 401);
    }
  }

  c.set('auth', principal);
  await next();
};

export function requireScope(required: TokenScope): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get('auth');
    if (!hasScope(auth.scopes, required)) {
      return c.json(
        { success: false, error: `Forbidden: Token missing required scope '${required}'` },
        403
      );
    }
    await next();
  };
}

export const requireSessionOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const auth = c.get('auth');
  if (auth.type !== 'session') {
    return c.json(
      { success: false, error: 'Forbidden: This endpoint requires browser session authentication' },
      403
    );
  }
  await next();
};
