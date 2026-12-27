# Moni Cloudflare Workers + D1 설정 가이드

저장소에 민감정보나 환경변수를 커밋하지 않고, **Cloudflare 무료 플랜(카드 등록 불필요)**으로 배포하는 최초 1회 설정 순서입니다.

---

## 1. Cloudflare D1 데이터베이스 생성 (1회)

노트북 터미널에서(또는 Cloudflare 대시보드 **Storage & Databases → D1 SQL Database → Create**):

```bash
cd worker
npm install
npx wrangler login
npx wrangler d1 create moni-db
```

출력된 `database_id` (UUID)를 메모해 둡니다. *(저장소 파일에 커밋하지 않습니다!)*

---

## 2. Google Cloud Console OAuth 설정 (1회)

기존 Moni용 Google OAuth 2.0 클라이언트(웹 애플리케이션) 설정으로 이동합니다:

1. **클라이언트 ID (`GOOGLE_CLIENT_ID`)** 와 **클라이언트 보안 비밀번호 (`GOOGLE_CLIENT_SECRET`)** 확인
2. **승인된 리디렉션 URI**에 아래 주소 1줄 추가 후 저장:
   ```text
   https://moni.<내-클플-서브도메인>.workers.dev/api/auth/callback
   ```
   *(로컬 테스트도 하실 경우 `http://127.0.0.1:8787/api/auth/callback` 도 함께 추가)*

---

## 3. GitHub Repository Secrets 등록 (자동 배포용 3개)

GitHub 저장소 **Settings → Secrets and variables → Actions → New repository secret**에 아래 3개를 등록합니다:

| Secret 이름 | 값 |
| :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare 대시보드 → My Profile → API Tokens → Create Token (권한: `Account / Cloudflare Workers Scripts: Edit`, `Account / D1: Edit`) |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 대시보드 우측 사이드바의 Account ID |
| `CLOUDFLARE_D1_DATABASE_ID` | 1단계에서 생성한 `moni-db`의 UUID |

등록 후 `main`에 머지(또는 Actions 탭에서 `Run workflow`)하면 자동으로 빌드 → D1 마이그레이션 → Cloudflare Worker 배포가 완료됩니다.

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

## 5. (선택) Google Sheets 매일 자동 백업 설정 (1회)

단일 백업 Google Sheet(`Data`, `Templates`, `BackupMeta` 탭)를 **매일 새벽 04:00 (KST)** 자동으로 덮어쓰기 업데이트합니다. *(구글 드라이브의 `파일 → 버전 기록`이 이전 스냅샷을 자동 보관하며, 빈 DB / 50% 이상 급감 시 자동 덮어쓰기를 보류하는 안전 가드가 작동합니다.)*

1. Google Cloud Console → **API 및 서비스 → 라이브러리**에서 **Google Sheets API** 사용 설정
2. **IAM 및 관리자 → 서비스 계정**에서 새 서비스 계정 생성 (예: `moni-sheets-backup`) → **키 → 새 키 추가 (JSON)** 다운로드
3. Google Drive에 백업용 Google Sheet 1개 생성(또는 기존 시트 사용) → **공유** 버튼 클릭 → 방금 만든 서비스 계정 이메일(`...@...iam.gserviceaccount.com`)을 **편집자**로 추가
4. 해당 시트 URL에서 스프레드시트 ID 복사 (`https://docs.google.com/spreadsheets/d/<여기가_ID>/edit`)
5. Cloudflare Worker Secret 3개 등록 (다운로드한 JSON의 `client_email`, `private_key` 값 사용):
   ```bash
   cd worker
   npx wrangler secret put GOOGLE_BACKUP_SA_EMAIL
   npx wrangler secret put GOOGLE_BACKUP_SA_PRIVATE_KEY
   npx wrangler secret put GOOGLE_BACKUP_SPREADSHEET_ID
   ```
6. 설정 완료 후 Moni 앱 우측 상단 **톱니바퀴(설정) → 백업 · 이전 → 지금 Google Sheets 백업** 버튼으로 즉시 테스트할 수 있습니다.

---

## 6. 기존 Google Sheets 데이터 이전 (1회)

### 방법 A. 앱 안에서 바로 가져오기 (가장 간편)
1. 기존 Google Sheets에서 `Data` 탭과 `Templates` 탭을 각각 **파일 → 다운로드 → 쉼표로 구분된 값(.csv)**로 저장
2. 새 Moni 앱에 구글 로그인 → 우측 상단 **톱니바퀴(설정) → 백업 · 이전 → CSV 파일 선택**으로 업로드

### 방법 B. CLI로 SQL 파일 생성 후 일괄 적재
```bash
npx --prefix worker tsx scripts/sheets-csv-to-sql.ts \
  --records ./Data.csv \
  --templates ./Templates.csv \
  --out ./seed.sql

cd worker
npx wrangler d1 execute moni-db --remote --file=../seed.sql
```

---

## 7. 자동화용 PAT (Personal Access Token) 및 변경 이력 복구

- **PAT 발급·관리:** 앱 우측 상단 **톱니바퀴(설정) → 자동화 토큰 (PAT)**
  - `read` (조회 전용): 피클 / 안티그래비티 지출 분석용
  - `append` (추가 전용): 아이폰 단축어 / 애플페이 결제 자동 기입용 (기존 내역 수정·삭제 불가)
  - `write` (전체 권한): 조회·등록·수정·삭제
  - API 명세: `https://moni.<내-서브도메인>.workers.dev/openapi.json`
- **AI 오작동 복구:** 앱 우측 상단 **톱니바퀴(설정) → 변경 이력 · 복구**에서 웹/PAT의 모든 생성·수정·삭제 스냅샷을 확인하고 **클릭 한 번으로 되돌릴 수 있습니다.**

---

## 8. 커스텀 도메인 연결 및 마무리
1. `worker/wrangler.jsonc`에는 기본적으로 `"workers_dev": false`, `"preview_urls": false`가 설정되어 있습니다. Cloudflare 대시보드(`Workers & Pages → moni → Settings → Domains & Routes → Custom Domains`)에서 본인 도메인을 연결해 사용하세요. *(도메인이 없다면 `workers_dev: true`로 변경해 `*.workers.dev`를 사용할 수 있습니다.)*
2. 아이폰 Safari에서 배포 주소 접속 → **공유 → 홈 화면에 추가**로 PWA 설치
3. Google 로그인 1회 완료 후 세션 유지 및 백업 동작 확인
4. 원할 경우 저장소 Settings에서 **Visibility → Private**으로 전환하거나, 시크릿이 없는 현재 상태로 **Public** 유지 가능
