/**
 * Session Auth Service
 *
 * Cloudflare Worker HttpOnly 장기 세션 쿠키 기반 인증
 */

export interface AuthUser {
  email: string;
  name: string;
  picture: string;
}

const USER_STORAGE_KEY = 'user';

export function getCachedUser(): AuthUser | null {
  const userStr = localStorage.getItem(USER_STORAGE_KEY);
  if (!userStr) return null;

  try {
    const parsed = JSON.parse(userStr) as Partial<AuthUser>;
    if (!parsed.email) return null;
    return {
      email: parsed.email,
      name: parsed.name || '',
      picture: parsed.picture || '',
    };
  } catch {
    return null;
  }
}

export function setCachedUser(user: AuthUser | null): void {
  if (!user) {
    localStorage.removeItem(USER_STORAGE_KEY);
    return;
  }
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

export function clearLocalAuth(): void {
  localStorage.removeItem(USER_STORAGE_KEY);
  // 이전 GAS/GSI 버전에서 남아있을 수 있는 키 정리
  localStorage.removeItem('google_access_token');
  localStorage.removeItem('google_token_expiry');
}

export function clearOfflineData(): void {
  localStorage.removeItem('moni_pending_records');
  localStorage.removeItem('moni_last_sync');
}

/**
 * 현재 서버 세션 확인 (GET /api/auth/me)
 * - 200: 유효한 세션 → 최신 사용자 정보 반환 및 캐시 갱신
 * - 401: 만료/미인증 → null 반환
 * - 네트워크 오류(오프라인): 캐시된 사용자 반환
 */
export async function verifySession(): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });

    if (res.status === 401 || res.status === 403) {
      clearLocalAuth();
      return null;
    }

    if (!res.ok) {
      return getCachedUser();
    }

    const body = (await res.json()) as { success?: boolean; data?: AuthUser };
    if (body.success && body.data?.email) {
      const user: AuthUser = {
        email: body.data.email,
        name: body.data.name || '',
        picture: body.data.picture || '',
      };
      setCachedUser(user);
      return user;
    }

    clearLocalAuth();
    return null;
  } catch {
    // 오프라인 상태에서는 캐시된 사용자 정보를 유지
    return getCachedUser();
  }
}

/**
 * Google OAuth 1회 인증 시작 (Worker 리다이렉트)
 */
export function startGoogleLogin(): void {
  window.location.assign('/api/auth/login');
}

/**
 * 서버 세션 종료 및 로컬 인증 정리
 */
export async function signOutSession(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // 오프라인 로그아웃 시에도 로컬 정보는 정리
  } finally {
    clearLocalAuth();
    clearOfflineData();
  }
}
