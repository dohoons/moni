import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, SessionRow } from '../types';
import { hmacSign, hmacVerify, randomBase64Url, sha256Base64Url, sha256Hex } from '../lib/crypto';
import { extractClientMetadata } from '../lib/device';
import {
  isSecureRequest,
  issueSessionCookie,
  requireAuth,
  requireSessionOnly,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from '../middleware/auth';

const OAUTH_STATE_COOKIE = 'moni_oauth_state';
const OAUTH_STATE_TTL_SEC = 600; // 10 minutes

interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
  exp: number;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfo {
  email?: string;
  email_verified?: boolean;
  given_name?: string;
  name?: string;
  picture?: string;
}

function getOrigin(urlString: string): string {
  return new URL(urlString).origin;
}

function isLocalhost(urlString: string): boolean {
  const host = new URL(urlString).hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

function redirectToLoginWithError(origin: string, code: string): Response {
  const target = new URL('/login', origin);
  target.searchParams.set('auth_error', code);
  return Response.redirect(target.toString(), 302);
}

const authRoutes = new Hono<AppEnv>();

authRoutes.get('/me', requireAuth, (c) => {
  const auth = c.get('auth');
  return c.json({
    success: true,
    data: {
      email: auth.email,
      name: auth.name,
      picture: auth.picture,
      authType: auth.type,
    },
  });
});

authRoutes.get('/login', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET || !c.env.SESSION_SECRET) {
    return c.json({ success: false, error: 'Server OAuth configuration is incomplete' }, 500);
  }

  const origin = getOrigin(c.req.url);
  const redirectUri = `${origin}/api/auth/callback`;
  const state = randomBase64Url(24);
  const codeVerifier = randomBase64Url(48);
  const codeChallenge = await sha256Base64Url(codeVerifier);

  const payload: OAuthStatePayload = {
    state,
    codeVerifier,
    exp: Date.now() + OAUTH_STATE_TTL_SEC * 1000,
  };
  const encodedPayload = btoa(JSON.stringify(payload));
  const sig = await hmacSign(c.env.SESSION_SECRET, encodedPayload);

  setCookie(c, OAUTH_STATE_COOKIE, `${encodedPayload}.${sig}`, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: 'Lax',
    path: '/api/auth',
    maxAge: OAUTH_STATE_TTL_SEC,
  });

  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', c.env.GOOGLE_CLIENT_ID);
  googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('state', state);
  googleAuthUrl.searchParams.set('code_challenge', codeChallenge);
  googleAuthUrl.searchParams.set('code_challenge_method', 'S256');
  googleAuthUrl.searchParams.set('prompt', 'select_account');

  return c.redirect(googleAuthUrl.toString(), 302);
});

authRoutes.get('/callback', async (c) => {
  const origin = getOrigin(c.req.url);
  const oauthError = c.req.query('error');
  if (oauthError) {
    deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/api/auth' });
    return redirectToLoginWithError(origin, 'cancelled');
  }

  const code = c.req.query('code');
  const state = c.req.query('state');
  const stateCookie = getCookie(c, OAUTH_STATE_COOKIE);
  deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/api/auth' });

  if (!code || !state || !stateCookie) {
    return redirectToLoginWithError(origin, 'invalid_state');
  }

  const dotIdx = stateCookie.indexOf('.');
  if (dotIdx <= 0) {
    return redirectToLoginWithError(origin, 'invalid_state');
  }

  const encodedPayload = stateCookie.slice(0, dotIdx);
  const sig = stateCookie.slice(dotIdx + 1);
  const isValidSig = await hmacVerify(c.env.SESSION_SECRET, encodedPayload, sig);
  if (!isValidSig) {
    return redirectToLoginWithError(origin, 'invalid_state');
  }

  let parsedState: OAuthStatePayload;
  try {
    parsedState = JSON.parse(atob(encodedPayload)) as OAuthStatePayload;
  } catch {
    return redirectToLoginWithError(origin, 'invalid_state');
  }

  if (parsedState.state !== state || parsedState.exp < Date.now()) {
    return redirectToLoginWithError(origin, 'expired_state');
  }

  // Exchange authorization code for Google access token (one-time identity verification)
  const redirectUri = `${origin}/api/auth/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID,
      client_secret: c.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: parsedState.codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    console.error('[Auth] Google token exchange failed:', tokenRes.status);
    return redirectToLoginWithError(origin, 'token_exchange_failed');
  }

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenData.access_token) {
    return redirectToLoginWithError(origin, 'token_exchange_failed');
  }

  // Fetch Google profile to verify email against ALLOWED_EMAIL whitelist
  const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userInfoRes.ok) {
    return redirectToLoginWithError(origin, 'userinfo_failed');
  }

  const userInfo = (await userInfoRes.json()) as GoogleUserInfo;
  const email = (userInfo.email || '').trim().toLowerCase();
  const allowedEmail = (c.env.ALLOWED_EMAIL || '').trim().toLowerCase();

  if (!email || !userInfo.email_verified || !allowedEmail || email !== allowedEmail) {
    return redirectToLoginWithError(origin, 'unauthorized_email');
  }

  // Discard Google token and issue our own long-term sliding session stored in D1
  const db = c.get('db');
  const sessionId = randomBase64Url(32);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const meta = extractClientMetadata(c);

  await db.execute(
    `INSERT INTO sessions (id, email, name, picture, expires_at, created_at, last_seen_at, user_agent, device_label, ip_hint)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sessionId,
      userInfo.email || email,
      userInfo.given_name || userInfo.name || '',
      userInfo.picture || '',
      expiresAt,
      now,
      now,
      meta.userAgent,
      meta.deviceLabel,
      meta.ipHint,
    ]
  );

  // Opportunistically clean up expired sessions
  c.executionCtx.waitUntil(db.execute('DELETE FROM sessions WHERE expires_at <= ?', [now]));

  await issueSessionCookie(c, sessionId);
  return c.redirect(`${origin}/`, 302);
});

async function sessionPublicId(rawSessionId: string): Promise<string> {
  return (await sha256Hex(rawSessionId)).slice(0, 24);
}

/**
 * GET /api/auth/sessions
 * Browser session only: lists all active signed-in devices with opaque IDs (never raw cookie tokens).
 */
authRoutes.get('/sessions', requireAuth, requireSessionOnly, async (c) => {
  const auth = c.get('auth');
  const db = c.get('db');
  const now = Date.now();

  const rows = await db.queryAll<SessionRow>(
    `SELECT id, email, name, picture, expires_at, created_at, last_seen_at, user_agent, device_label, ip_hint
     FROM sessions
     WHERE expires_at > ?
     ORDER BY last_seen_at DESC`,
    [now]
  );

  const mapped = await Promise.all(
    rows.map(async (row) => {
      const isCurrent = Boolean(auth.sessionId && row.id === auth.sessionId);
      const fallbackMeta = isCurrent && !row.device_label ? extractClientMetadata(c) : null;
      return {
        id: await sessionPublicId(row.id),
        isCurrent,
        deviceLabel: row.device_label || fallbackMeta?.deviceLabel || '알 수 없는 기기',
        ipHint: row.ip_hint || fallbackMeta?.ipHint || '',
        createdAt: new Date(row.created_at).toISOString(),
        lastSeenAt: new Date(row.last_seen_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
      };
    })
  );

  // Always show current device first
  mapped.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return b.lastSeenAt.localeCompare(a.lastSeenAt);
  });

  return c.json({
    success: true,
    data: mapped,
  });
});

/**
 * POST /api/auth/sessions/revoke-others
 * Browser session only: remotely logs out all devices except the current session.
 */
authRoutes.post('/sessions/revoke-others', requireAuth, requireSessionOnly, async (c) => {
  const auth = c.get('auth');
  const db = c.get('db');
  if (!auth.sessionId) {
    return c.json({ success: false, error: 'Current session not found' }, 400);
  }

  const res = await db.execute('DELETE FROM sessions WHERE id != ?', [auth.sessionId]);
  return c.json({
    success: true,
    data: { revokedCount: res.changes },
  });
});

/**
 * DELETE /api/auth/sessions/:id
 * Browser session only: revokes a specific device session by its opaque public ID.
 */
authRoutes.delete('/sessions/:id', requireAuth, requireSessionOnly, async (c) => {
  const targetPublicId = c.req.param('id');
  const auth = c.get('auth');
  const db = c.get('db');

  const rows = await db.queryAll<{ id: string }>('SELECT id FROM sessions');
  let matchedRawId: string | null = null;
  for (const row of rows) {
    if ((await sessionPublicId(row.id)) === targetPublicId) {
      matchedRawId = row.id;
      break;
    }
  }

  if (!matchedRawId) {
    return c.json({ success: false, error: 'Session not found' }, 404);
  }

  await db.execute('DELETE FROM sessions WHERE id = ?', [matchedRawId]);
  const revokedCurrent = Boolean(auth.sessionId && matchedRawId === auth.sessionId);
  if (revokedCurrent) {
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  }

  return c.json({
    success: true,
    data: { id: targetPublicId, revokedCurrent },
  });
});

authRoutes.post('/logout', requireAuth, requireSessionOnly, async (c) => {
  const auth = c.get('auth');
  const db = c.get('db');
  if (auth.sessionId) {
    await db.execute('DELETE FROM sessions WHERE id = ?', [auth.sessionId]);
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  return c.json({ success: true });
});

/**
 * Localhost-only development login endpoint.
 * Strictly guarded by BOTH DEV_AUTH_BYPASS === 'true' AND localhost/127.0.0.1 hostname.
 */
authRoutes.post('/dev-login', async (c) => {
  if (c.env.DEV_AUTH_BYPASS !== 'true' || !isLocalhost(c.req.url)) {
    return c.json({ success: false, error: 'Not Found' }, 404);
  }

  const db = c.get('db');
  const sessionId = randomBase64Url(32);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const email = c.env.ALLOWED_EMAIL || 'dev@localhost';
  const meta = extractClientMetadata(c);

  await db.execute(
    `INSERT INTO sessions (id, email, name, picture, expires_at, created_at, last_seen_at, user_agent, device_label, ip_hint)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [sessionId, email, 'Local Dev', '', expiresAt, now, now, meta.userAgent, meta.deviceLabel, meta.ipHint]
  );

  await issueSessionCookie(c, sessionId);
  return c.json({
    success: true,
    data: { email, name: 'Local Dev', picture: '' },
  });
});

export default authRoutes;
