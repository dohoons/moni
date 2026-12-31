import { useState } from 'react';
import { motion } from 'motion/react';
import { useSearchParams } from 'react-router';
import { startGoogleLogin } from '../services/auth';
import { Button } from '../components/Button';
import { EASE_OUT_EXPO } from '../components/MotionPrimitives';

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  cancelled: 'Google 로그인이 취소되었습니다.',
  invalid_state: '인증 요청이 올바르지 않습니다. 다시 시도해주세요.',
  expired_state: '로그인 시간이 만료되었습니다. 다시 시도해주세요.',
  token_exchange_failed: 'Google 인증 처리 중 오류가 발생했습니다.',
  userinfo_failed: '사용자 정보를 불러오지 못했습니다.',
  unauthorized_email: '허용되지 않은 Google 계정입니다.',
};

function Login() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);

  const authErrorCode = searchParams.get('auth_error');
  const error = authErrorCode
    ? AUTH_ERROR_MESSAGES[authErrorCode] || '로그인에 실패했습니다.'
    : null;

  const handleLogin = () => {
    if (loading) return;
    setLoading(true);
    startGoogleLogin();
  };

  return (
    <div className="safe-area-login flex min-h-[100dvh] flex-col items-center justify-center bg-[#F2F4F6]">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: EASE_OUT_EXPO }}
        className="-mt-10 w-full max-w-[340px]"
      >
        <div className="mb-7 text-center">
          <h1 className="text-[36px] font-extrabold leading-none tracking-[-0.04em] text-[#191F28]">
            Moni
          </h1>
          <p className="mt-2.5 text-[14.5px] font-medium text-[#6B7684]">
            나만의 간단한 가계부
          </p>
        </div>

        <div className="clarity-card-elevated rounded-[24px] p-5">
          {error && (
            <div className="mb-3.5 rounded-[14px] bg-[#FFEBEE] px-4 py-3 text-center">
              <p className="text-[13px] font-semibold text-[#E02E3D]">{error}</p>
            </div>
          )}

          <Button
            variant="primary"
            size="xl"
            fullWidth
            loading={loading}
            onClick={handleLogin}
            leftIcon={
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white">
                <svg className="h-3.5 w-3.5" viewBox="0 0 18 18" aria-hidden="true">
                  <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209.838-.674 1.45-1.428 1.952v2.217h2.318c1.353-1.247 2.132-3.085 2.132-5.268 0-.537-.06-1.055-.17-1.542z" fill="#4285F4" />
                  <path d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853" />
                  <path d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z" fill="#FBBC05" />
                  <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.961L3.964 7.293C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335" />
                </svg>
              </span>
            }
          >
            {loading ? 'Google 로그인으로 이동 중...' : 'Google로 계속하기'}
          </Button>
        </div>
      </motion.div>
    </div>
  );
}

export default Login;
