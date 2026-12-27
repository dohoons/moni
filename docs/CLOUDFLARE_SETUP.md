# Moni Cloudflare Workers + D1 설정 가이드

저장소에 민감정보나 환경변수를 커밋하지 않고, **Cloudflare 무료 플랜**으로 Moni를 셀프 호스팅하는 설정 순서입니다.

---

## 1. Cloudflare D1 데이터베이스 생성

터미널에서(또는 Cloudflare 대시보드 **Storage & Databases → D1 SQL Database → Create**):

```bash
cd worker
npm install
npx wrangler login
npx wrangler d1 create moni-db
```

출력된 `database_id` (UUID)를 메모해 둡니다. *(저장소 파일에 커밋하지 않습니다.)*

---

## 2. Google Cloud Console OAuth 설정

Google Cloud Console → **API 및 서비스 → 사용자 인증 정보**에서 **OAuth 2.0 클라이언트 ID (웹 애플리케이션)**를 생성합니다:

1. **클라이언트 ID (`GOOGLE_CLIENT_ID`)** 와 **클라이언트 보안 비밀번호 (`GOOGLE_CLIENT_SECRET`)** 확인
2. **승인된 리디렉션 URI**에 배포 도메인 콜백 주소 추가 후 저장:
   ```text
   https://<내-도메인>/api/auth/callback
   ```
   *(로컬 개발용으로 `http://127.0.0.1:8787/api/auth/callback` 도 함께 추가 가능)*

---

## 3. GitHub Repository Secrets 등록 (자동 배포용 3개)

GitHub 저장소 **Settings → Secrets and variables → Actions → New repository secret**에 아래 3개를 등록합니다:

| Secret 이름 | 값 |
| :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare 대시보드 → My Profile → API Tokens → Create Token (권한: `Account / Cloudflare Workers Scripts: Edit`, `Account / D1: Edit`) |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 대시보드 우측 사이드바의 Account ID |
| `CLOUDFLARE_D1_DATABASE_ID` | 1단계에서 생성한 `moni-db`의 UUID |

등록 후 `main`에 푸시(또는 Actions 탭에서 `Run workflow`)하면 자동으로 빌드 → D1 스키마 적용 → Cloudflare Worker 배포가 실행됩니다.

---

## 4. Cloudflare Worker 시크릿 등록 (필수 4개, 암호화 저장)

최초 배포 직후 `worker/` 폴더에서 아래 4개 시크릿을 등록합니다 (또는 Cloudflare 대시보드 → Workers → `moni` → Settings → Variables and Secrets):

```bash
cd worker
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put ALLOWED_EMAIL
# 랜덤 64자 키 생성 후 복사해 입력
openssl rand -hex 32
npx wrangler secret put SESSION_SECRET
```

---

## 5. (선택) Google Sheets 일일 자동 백업 설정

단일 백업 Google Sheet(`Data`, `Templates`, `BackupMeta` 탭)를 **매일 새벽 04:00 (KST)** 자동으로 덮어쓰기 업데이트합니다. *(Google Drive의 `파일 → 버전 기록`이 과거 시점 스냅샷을 자동 보관하며, 빈 DB 또는 직전 백업 대비 50% 이상 급감 시 자동 덮어쓰기를 보류하는 보호 가드가 작동합니다.)*

1. Google Cloud Console → **API 및 서비스 → 라이브러리**에서 **Google Sheets API** 사용 설정
2. **IAM 및 관리자 → 서비스 계정**에서 서비스 계정 생성 (예: `moni-backup-bot`) → **키 → 새 키 만들기 (JSON)** 다운로드
3. Google Drive에 백업용 Google Sheet 1개 생성 → **공유** 버튼 클릭 → 서비스 계정 이메일(`...@...iam.gserviceaccount.com`)을 **편집자**로 추가
4. 해당 시트 URL에서 스프레드시트 ID 복사 (`https://docs.google.com/spreadsheets/d/<여기가_ID>/edit`)
5. Cloudflare Worker Secret 3개 등록 (다운로드한 JSON의 `client_email`, `private_key` 값 사용):
   ```bash
   cd worker
   npx wrangler secret put GOOGLE_BACKUP_SA_EMAIL
   npx wrangler secret put GOOGLE_BACKUP_SA_PRIVATE_KEY
   npx wrangler secret put GOOGLE_BACKUP_SPREADSHEET_ID
   ```
6. 설정 완료 후 앱 우측 상단 **톱니바퀴(설정) → 백업 · 복원 → 지금 Google Sheets 백업** 버튼으로 즉시 테스트할 수 있습니다.

---

## 6. 자동화용 PAT, 변경 이력 복구 및 CSV 백업 복원

- **PAT 발급·관리:** 앱 우측 상단 **톱니바퀴(설정) → 자동화 토큰 (PAT)**
  - `read` (조회 전용): 지출 분석 / 리포트 자동화용
  - `append` (추가 전용): 아이폰 단축어 / 결제 알림 자동 기입용 (내역 수정·삭제 불가)
  - `write` (전체 권한): 조회·등록·수정·삭제
  - API 명세: `https://<내-도메인>/openapi.json`
- **변경 이력 & 1-클릭 복구:** **톱니바퀴(설정) → 변경 이력 · 복구**에서 웹/PAT의 모든 생성·수정·삭제 스냅샷을 확인하고 클릭 한 번으로 되돌릴 수 있습니다.
- **CSV / SQLite 백업 및 복원:** **톱니바퀴(설정) → 백업 · 복원**에서 CSV(UTF-8 BOM) 또는 `.sql` 덤프를 내려받거나, 백업해 둔 `Data` / `Templates` CSV를 다시 업로드해 복원할 수 있습니다.

---

## 7. 커스텀 도메인 연결 및 PWA 설치

1. `worker/wrangler.jsonc`에는 기본적으로 `"workers_dev": false`, `"preview_urls": false`가 설정되어 있습니다. Cloudflare 대시보드(`Workers & Pages → moni → Settings → Domains & Routes → Custom Domains`)에서 본인 도메인을 연결해 사용하세요. *(커스텀 도메인이 없다면 `workers_dev: true`로 변경해 `*.workers.dev`를 사용할 수 있습니다.)*
2. 모바일 브라우저(iOS Safari 등)에서 배포 주소 접속 → **공유 → 홈 화면에 추가**로 PWA 설치
3. Google 로그인 1회 완료 후 장기 세션 유지 및 백업 동작 확인
