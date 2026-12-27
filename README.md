# Moni - 나만의 가계부 PWA

Moni는 개인용으로 설계한 서버리스 가계부 PWA입니다.  
**Cloudflare Workers + D1(표준 SQLite)** 기반으로 빠른 응답과 180일 장기 세션을 제공하며, **완전한 데이터 주권**, **Google Sheets 일일 자동 백업**, **외부 자동화용 Scoped PAT**, **서버 측 변경 이력 및 1-클릭 복구**까지 하나의 무료 스택으로 통합했습니다.

## 데모

![moni-demo](moni-demo.gif)

## 시스템 아키텍처

```mermaid
graph LR
    User["사용자 (iOS PWA / Web)"] -->|HTTPS + HttpOnly Cookie| Worker["Cloudflare Workers\n(Static Assets + Hono API)"]
    Agent["외부 자동화 / AI\n(단축어, Agent 등)"] -->|Bearer PAT + /openapi.json| Worker
    Worker -->|SQLite Queries| D1["Cloudflare D1\n(Standard SQLite)"]
    Worker -->|OAuth 2.0 PKCE 1회 인증| Google["Google OAuth"]
    Cron["Cloudflare Cron\n(매일 04:00 KST)"] -->|Service Account JWT| Sheets["Google Sheets\n단일 백업 시트 + 버전 기록"]
```

- **단일 오리진 통합 서빙**: Cloudflare Workers Static Assets로 React PWA와 `/api/*` REST API를 동일 도메인에서 서빙합니다.
- **표준 SQLite + 어댑터 분리**: 벤더 중립적인 [`SqlDatabase`](worker/src/db/types.ts) 인터페이스 뒤에 Cloudflare D1을 연결해 추후 다른 SQLite 환경으로도 손쉽게 이전할 수 있습니다.
- **Zero-Secret 저장소**: 코드와 설정 파일에는 시크릿, 이메일, 실제 `database_id`, 배포 도메인을 일절 커밋하지 않으며 GitHub Secrets와 Cloudflare Worker Secrets로만 관리합니다.

## 핵심 기능 및 설계 포인트

### 1. 1회 Google 로그인 & 180일 장기 세션
- Google OAuth 2.0 PKCE로 본인 계정(`ALLOWED_EMAIL`)을 1회만 확인한 뒤, D1에 세션을 저장하고 서명된 `HttpOnly` 슬라이딩 쿠키(180일 TTL)를 발급합니다.
- iOS 홈 화면 PWA에서도 매번 재로그인할 필요 없이 즉시 사용할 수 있습니다.

### 2. 빠른 가계부 CRUD · 통계 · 템플릿 · 오프라인 큐
- SQLite 복합 인덱스 기반 키셋 커서 페이지네이션(`date|id`)과 2년 범위 집계 통계 API로 빠른 탐색·검색·차트 조회를 제공합니다.
- 자주 쓰는 지출/수입 템플릿(사용 빈도 추적, 드래그 정렬)과 오프라인 입력 시 IndexedDB 동기화 큐를 지원합니다.

### 3. 외부 자동화용 Scoped PAT & OpenAPI 3.1
- 앱 설정 UI에서 목적별 권한(`read`, `append`, `write`)과 만료일을 지정해 Personal Access Token(`moni_...`)을 발급·폐기할 수 있습니다(DB에는 SHA-256 해시만 저장).
- `append` 전용 토큰은 기존 거래 ID 덮어쓰기 시 `409 Conflict`로 차단되며, 토큰 관리·감사 복구·백업 실행 등 민감 엔드포인트는 브라우저 세션 전용으로 격리했습니다.
- `/openapi.json`으로 OpenAPI 3.1 명세를 제공합니다.

### 4. 서버 측 변경 이력(`record_audit_logs`) & 1-클릭 복구
- 웹 또는 PAT로 발생하는 모든 거래 생성·수정·삭제 시 `before`/`after` JSON 스냅샷과 행위자(`웹` vs `PAT: 토큰명`)를 DB 트랜잭션 배치로 함께 기록합니다.
- 실수나 자동화 오작동 시 설정 화면의 **변경 이력 · 복구** 탭에서 클릭 한 번으로 이전 상태로 되돌릴 수 있습니다.

### 5. 데이터 주권 & Google Sheets 일일 자동 백업
- 설정 화면에서 언제든 **Excel 호환 CSV(UTF-8 BOM)**와 **표준 SQLite `.sql` 덤프**를 내려받거나 기존 Google Sheets CSV를 가져올 수 있습니다.
- Cloudflare Cron Trigger(매일 04:00 KST)와 수동 백업 버튼으로 지정된 Google Sheets 1개(`Data`, `Templates`, `BackupMeta`)를 제자리 업데이트해 Google Drive 버전 기록을 자동 누적합니다.
- DB가 비어 있거나 이전 백업 대비 건수가 50% 이상 급감하면 덮어쓰기를 자동 중단하는 보호 가드가 포함되어 있습니다.

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Recharts, `vite-plugin-pwa` |
| **Backend** | Cloudflare Workers, Hono, TypeScript, Web Crypto API (OAuth PKCE / HMAC / SHA-256 / RS256 JWT) |
| **Database** | Cloudflare D1 (Standard SQLite) |
| **Backup / Export** | Cloudflare Cron Triggers, Google Sheets API v4, CSV (UTF-8 BOM), SQLite `.sql` dump |
| **CI/CD** | GitHub Actions (`frontend` 빌드 → `worker` 타입체크 → 원격 D1 마이그레이션 → Workers 배포) |

## 프로젝트 구조

```text
moni/
├── frontend/               # React + Vite PWA 프론트엔드
├── worker/                 # Cloudflare Workers (Hono API + D1 + Cron)
│   ├── migrations/         # 표준 SQLite 마이그레이션 (0001_init.sql)
│   └── src/
│       ├── db/             # 벤더 중립 SqlDatabase 인터페이스 & D1 어댑터
│       ├── middleware/     # 세션 쿠키 & Scoped PAT 이중 인증
│       ├── routes/         # auth, records, templates, stats, tokens, audit, data, openapi
│       └── services/       # Google Sheets Service Account 자동 백업
├── scripts/                # Google Sheets CSV → SQLite seed 변환 CLI
├── docs/                   # 셀프 호스팅 및 Cloudflare 설정 가이드
└── .github/workflows/      # GitHub Actions 자동 검증 & 배포 파이프라인
```

## 셀프 호스팅 & 개발 시작하기

- 최초 Cloudflare Workers + D1 구축 및 시크릿 설정: [docs/CLOUDFLARE_SETUP.md](./docs/CLOUDFLARE_SETUP.md)
- 로컬 개발 및 배포 워크플로: [CLAUDE.md](./CLAUDE.md)