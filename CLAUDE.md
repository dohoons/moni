# Moni 개발 및 배포 가이드

## 아키텍처 (Cloudflare Workers + D1)

- **프론트엔드 (`frontend/`)**: React + Vite + PWA 정적 빌드 → Cloudflare Workers Static Assets로 통합 서빙
- **백엔드 (`worker/`)**: Hono REST API + 표준 SQLite(Cloudflare D1)
  - 웹 인증: Google OAuth 2.0 (1회 확인) + D1 기반 180일 Sliding `HttpOnly` 세션 쿠키
  - 자동화 인증: 권한 분리 PAT (`read`, `append`, `write`, SHA-256 해시 저장) + `/openapi.json`
  - 안전장치: `record_audit_logs` 서버 변경 이력 및 원클릭 복구 + Google Sheets 일일 자동 백업(매일 새벽 4시 KST, 빈 DB/급감 방지 가드 포함)
  - 데이터 주권: 원클릭 CSV / 표준 SQLite `.sql` 백업 및 CSV 가져오기
- **레거시 (`backend/`)**: 기존 Google Apps Script 코드 (롤백/참고용 보존)

자세한 최초 설정 방법은 [docs/CLOUDFLARE_SETUP.md](./docs/CLOUDFLARE_SETUP.md)를 참고하세요.

---

## 로컬 개발

```bash
# 1. 로컬 시크릿 파일 생성 (Git 미추적)
cp worker/.dev.vars.example worker/.dev.vars

# 2. 로컬 D1 마이그레이션 적용 및 Worker 실행 (http://127.0.0.1:8787)
cd worker && npm install && npm run db:migrate:local && npm run dev

# 3. 다른 터미널에서 프론트엔드 실행 (http://localhost:5173, /api 자동 프록시)
cd frontend && npm install && npm run dev
```

---

## 자동 배포 (GitHub Actions)

`main` 브랜치에 푸시하면 `.github/workflows/deploy.yml`이 자동으로 실행됩니다:
1. `frontend` 프로덕션 빌드 (`tsc -b && vite build`)
2. `worker` 타입체크 및 D1 원격 마이그레이션 적용
3. Cloudflare Workers (정적 웹 청크 + API + Cron) 통합 배포

---

## 주의사항

- **환경변수/시크릿 커밋 금지**: `.dev.vars`, 실제 `database_id`, OAuth Secret, Service Account 키, API Token은 저장소에 커밋하지 않고 Cloudflare Secrets 및 GitHub Secrets로만 관리합니다.
- **커밋 메시지**: 커밋 메시지에 `Co-Authored-By` 등 작성자 정보를 포함하지 마세요. 순수한 변경 내용만 담아야 합니다.