import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  clearLocalAuth,
  getCachedUser,
  signOutSession,
  verifySession,
  type AuthUser,
} from '../services/auth';

interface AuthContextType {
  user: AuthUser | null;
  isCheckingAuth: boolean;
  setUser: (user: AuthUser | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getCachedUser());
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // 앱 시작 시 서버 장기 세션 쿠키 확인 (로그인 직후 리다이렉트 복귀 포함)
  useEffect(() => {
    let active = true;

    void verifySession().then((verifiedUser) => {
      if (!active) return;
      setUser(verifiedUser);
      setIsCheckingAuth(false);
    });

    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(async () => {
    queryClient.clear();
    await signOutSession();
    setUser(null);
  }, [queryClient]);

  const clearExpiredSession = useCallback(() => {
    queryClient.clear();
    clearLocalAuth();
    setUser(null);
  }, [queryClient]);

  // 401 세션 만료 이벤트 핸들러 (api.ts에서 발생)
  useEffect(() => {
    const handleAuthExpired = () => {
      clearExpiredSession();
      navigate('/login', { replace: true });
    };

    window.addEventListener('moni-auth-expired', handleAuthExpired);
    return () => window.removeEventListener('moni-auth-expired', handleAuthExpired);
  }, [clearExpiredSession, navigate]);

  return (
    <AuthContext.Provider value={{ user, isCheckingAuth, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
