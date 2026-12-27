import { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OverlayProvider } from 'overlay-kit';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Login from './pages/Login';
import Home from './pages/Home';
import MessageDialogProvider from './components/MessageDialogProvider';

const Stats = lazy(() => import('./pages/Stats'));
const Archive = lazy(() => import('./pages/Archive'));
const Search = lazy(() => import('./pages/Search'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5분
      gcTime: 10 * 60 * 1000, // 10분
      retry: false, // 인증 에러 시 자동 재시도 방지
    },
  },
});

const routerBase = import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;

function AppContent() {
  const { user, isCheckingAuth } = useAuth();

  if (isCheckingAuth && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-gray-50" />}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/" element={user ? <Home /> : <Navigate to="/login" replace />} />
        <Route path="/search" element={user ? <Search /> : <Navigate to="/login" replace />} />
        <Route path="/stats" element={user ? <Stats /> : <Navigate to="/login" replace />} />
        <Route path="/archive" element={user ? <Archive /> : <Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
      </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router basename={routerBase}>
        <AuthProvider>
          <OverlayProvider>
            <MessageDialogProvider />
            <AppContent />
          </OverlayProvider>
        </AuthProvider>
      </Router>
    </QueryClientProvider>
  );
}

export default App;
