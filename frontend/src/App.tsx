import { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { OverlayProvider } from 'overlay-kit';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Login from './pages/Login';
import Home from './pages/Home';
import MessageDialogProvider from './components/MessageDialogProvider';
import BottomDock from './components/BottomDock';

const Stats = lazy(() => import('./pages/Stats'));
const Archive = lazy(() => import('./pages/Archive'));
const Search = lazy(() => import('./pages/Search'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: false,
    },
  },
});

const routerBase = import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;

function AppContent() {
  const { user, isCheckingAuth } = useAuth();
  const { pathname } = useLocation();
  const showDock = Boolean(user) && pathname !== '/login';

  if (isCheckingAuth && !user) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F2F4F6]">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#3182F6] border-t-transparent" />
      </div>
    );
  }

  return (
    <>
      <Suspense fallback={<div className="min-h-[100dvh] bg-[#F2F4F6]" />}>
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
          <Route path="/" element={user ? <Home /> : <Navigate to="/login" replace />} />
          <Route path="/search" element={user ? <Search /> : <Navigate to="/login" replace />} />
          <Route path="/stats" element={user ? <Stats /> : <Navigate to="/login" replace />} />
          <Route path="/archive" element={user ? <Archive /> : <Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
        </Routes>
      </Suspense>
      {showDock && <BottomDock />}
    </>
  );
}

function App() {
  return (
    <MotionConfig reducedMotion="user">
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
    </MotionConfig>
  );
}

export default App;
