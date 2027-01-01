import type { SqlDatabase } from '../db/types';
import type { AppMetaRow, Env, RecordRow, TemplateRow } from '../types';
import { toBase64Url } from '../lib/crypto';

const META_KEY_BACKUP_STATUS = 'sheets_backup_status';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface SheetsBackupStatus {
  configured: boolean;
  schedule: string;
  lastBackupAt: string | null;
  lastTrigger: 'cron' | 'manual' | null;
  lastResult: 'success' | 'skipped' | 'error' | null;
  recordCount: number;
  templateCount: number;
  message: string | null;
}

interface StoredBackupMeta {
  lastBackupAt: string | null;
  lastTrigger: 'cron' | 'manual' | null;
  lastResult: 'success' | 'skipped' | 'error' | null;
  recordCount: number;
  templateCount: number;
  message: string | null;
}

export function isSheetsBackupConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_BACKUP_SA_EMAIL?.trim() &&
      env.GOOGLE_BACKUP_SA_PRIVATE_KEY?.trim() &&
      env.GOOGLE_BACKUP_SPREADSHEET_ID?.trim()
  );
}

function pemToPkcs8ArrayBuffer(pem: string): ArrayBuffer {
  // Handle both real newlines and escaped "\n" from Cloudflare/JSON secret paste
  const normalized = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');

  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function createServiceAccountAccessToken(saEmail: string, privateKeyPem: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();

  const header = toBase64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimSet = toBase64Url(
    encoder.encode(
      JSON.stringify({
        iss: saEmail.trim(),
        scope: SHEETS_SCOPE,
        aud: GOOGLE_TOKEN_URL,
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );

  const signingInput = `${header}.${claimSet}`;
  const keyData = pemToPkcs8ArrayBuffer(privateKeyPem);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    encoder.encode(signingInput)
  );
  const jwt = `${signingInput}.${toBase64Url(new Uint8Array(signatureBuffer))}`;

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`Google Service Account 인증 실패 (HTTP ${tokenRes.status}): ${errText.slice(0, 200)}`);
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Google Service Account 토큰 응답에 access_token이 없습니다.');
  }
  return tokenJson.access_token;
}

async function ensureBackupTabsExist(
  spreadsheetId: string,
  accessToken: string,
  requiredTabs: string[]
): Promise<void> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!metaRes.ok) {
    const errText = await metaRes.text().catch(() => '');
    throw new Error(`백업 시트 조회 실패 (HTTP ${metaRes.status}): ${errText.slice(0, 200)}`);
  }

  const metaJson = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const existingTitles = new Set(
    (metaJson.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t))
  );

  const missingTabs = requiredTabs.filter((title) => !existingTitles.has(title));
  if (missingTabs.length === 0) return;

  const createRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: { properties: { title } },
        })),
      }),
    }
  );

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`백업 시트 탭 생성 실패 (HTTP ${createRes.status}): ${errText.slice(0, 200)}`);
  }
}

async function saveBackupStatus(db: SqlDatabase, meta: StoredBackupMeta): Promise<void> {
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO app_meta (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [META_KEY_BACKUP_STATUS, JSON.stringify(meta), now]
  );
}

export async function getSheetsBackupStatus(db: SqlDatabase, env: Env): Promise<SheetsBackupStatus> {
  const configured = isSheetsBackupConfigured(env);
  const row = await db.queryFirst<AppMetaRow>(
    'SELECT key, value, updated_at FROM app_meta WHERE key = ?',
    [META_KEY_BACKUP_STATUS]
  );

  let stored: StoredBackupMeta = {
    lastBackupAt: null,
    lastTrigger: null,
    lastResult: null,
    recordCount: 0,
    templateCount: 0,
    message: null,
  };

  if (row?.value) {
    try {
      stored = { ...stored, ...(JSON.parse(row.value) as Partial<StoredBackupMeta>) };
    } catch {
      // Ignore corrupted meta value
    }
  }

  return {
    configured,
    schedule: '매일 새벽 04:00 (KST)',
    ...stored,
  };
}

/**
 * Overwrite Data, Templates, and BackupMeta tabs inside the single backup Google Sheet.
 * Google Drive automatically preserves every previous version in File > Version History.
 */
export async function runGoogleSheetsBackup(
  db: SqlDatabase,
  env: Env,
  trigger: 'cron' | 'manual',
  options: { force?: boolean } = {}
): Promise<SheetsBackupStatus> {
  const nowIso = new Date().toISOString();

  if (!isSheetsBackupConfigured(env)) {
    return {
      configured: false,
      schedule: '매일 새벽 04:00 (KST)',
      lastBackupAt: null,
      lastTrigger: trigger,
      lastResult: 'skipped',
      recordCount: 0,
      templateCount: 0,
      message: 'Google Sheets 백업 시크릿이 아직 설정되지 않았습니다.',
    };
  }

  const prevStatus = await getSheetsBackupStatus(db, env);

  const [records, templates] = await Promise.all([
    db.queryAll<RecordRow>(
      `SELECT id, date, amount, memo, note, method, category, created, updated
       FROM records
       ORDER BY date DESC, created DESC, id DESC`
    ),
    db.queryAll<TemplateRow>(
      `SELECT id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order
       FROM templates
       ORDER BY sort_order ASC, created ASC`
    ),
  ]);

  // Safety guard 1: never wipe an existing backup sheet if D1 is completely empty
  if (!options.force && records.length === 0 && templates.length === 0) {
    const skippedMeta: StoredBackupMeta = {
      lastBackupAt: nowIso,
      lastTrigger: trigger,
      lastResult: 'skipped',
      recordCount: 0,
      templateCount: 0,
      message: 'DB가 비어 있어 기존 백업 시트 보호를 위해 덮어쓰기를 건너뛰었습니다.',
    };
    await saveBackupStatus(db, skippedMeta);
    return { configured: true, schedule: '매일 새벽 04:00 (KST)', ...skippedMeta };
  }

  // Safety guard 2: during automatic cron, block overwrite if record count suddenly drops by >= 50%
  if (
    trigger === 'cron' &&
    !options.force &&
    prevStatus.lastResult === 'success' &&
    prevStatus.recordCount >= 10 &&
    records.length < prevStatus.recordCount * 0.5
  ) {
    const skippedMeta: StoredBackupMeta = {
      lastBackupAt: nowIso,
      lastTrigger: trigger,
      lastResult: 'skipped',
      recordCount: records.length,
      templateCount: templates.length,
      message: `안전 가드: 직전 백업(${prevStatus.recordCount}건) 대비 내역이 ${records.length}건으로 급감해 자동 덮어쓰기를 보류했습니다. 변경 이력을 확인 후 수동 백업해 주세요.`,
    };
    await saveBackupStatus(db, skippedMeta);
    return { configured: true, schedule: '매일 새벽 04:00 (KST)', ...skippedMeta };
  }

  try {
    const saEmail = env.GOOGLE_BACKUP_SA_EMAIL!.trim();
    const saPrivateKey = env.GOOGLE_BACKUP_SA_PRIVATE_KEY!.trim();
    const spreadsheetId = env.GOOGLE_BACKUP_SPREADSHEET_ID!.trim();

    const accessToken = await createServiceAccountAccessToken(saEmail, saPrivateKey);
    await ensureBackupTabsExist(spreadsheetId, accessToken, ['Data', 'Templates', 'BackupMeta']);

    // Clear existing ranges first so deleted rows don't linger at the bottom of the sheet
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ranges: ['Data!A:I', 'Templates!A:L', 'BackupMeta!A:B'],
        }),
      }
    );

    if (!clearRes.ok) {
      const errText = await clearRes.text().catch(() => '');
      throw new Error(`백업 시트 초기화 실패 (HTTP ${clearRes.status}): ${errText.slice(0, 200)}`);
    }

    const dataValues: Array<Array<string | number>> = [
      ['id', 'date', 'amount', 'memo', 'note', 'method', 'category', 'created', 'updated'],
      ...records.map((r) => [
        r.id,
        r.date,
        Number(r.amount),
        r.memo || '',
        r.note || '',
        r.method || '',
        r.category || '',
        r.created,
        r.updated || r.created,
      ]),
    ];

    const templateValues: Array<Array<string | number>> = [
      [
        'id',
        'name',
        'type',
        'amount',
        'memo',
        'method',
        'category',
        'useCount',
        'lastUsedAt',
        'created',
        'updated',
        'sortOrder',
      ],
      ...templates.map((t) => [
        t.id,
        t.name,
        t.type,
        t.amount === null || t.amount === undefined ? '' : Number(t.amount),
        t.memo || '',
        t.method || '',
        t.category || '',
        Number(t.use_count) || 0,
        t.last_used_at || '',
        t.created,
        t.updated || t.created,
        Number(t.sort_order) || 0,
      ]),
    ];

    const metaValues: Array<Array<string | number>> = [
      ['key', 'value'],
      ['lastBackupAt', nowIso],
      ['trigger', trigger],
      ['recordCount', records.length],
      ['templateCount', templates.length],
      ['source', 'moni-cloudflare-d1'],
    ];

    const updateRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: [
            { range: 'Data!A1', values: dataValues },
            { range: 'Templates!A1', values: templateValues },
            { range: 'BackupMeta!A1', values: metaValues },
          ],
        }),
      }
    );

    if (!updateRes.ok) {
      const errText = await updateRes.text().catch(() => '');
      throw new Error(`백업 시트 업데이트 실패 (HTTP ${updateRes.status}): ${errText.slice(0, 200)}`);
    }

    const okMeta: StoredBackupMeta = {
      lastBackupAt: nowIso,
      lastTrigger: trigger,
      lastResult: 'success',
      recordCount: records.length,
      templateCount: templates.length,
      message: `가계부 ${records.length}건, 템플릿 ${templates.length}건 백업 완료`,
    };
    await saveBackupStatus(db, okMeta);
    return { configured: true, schedule: '매일 새벽 04:00 (KST)', ...okMeta };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : '알 수 없는 백업 오류';
    const errMeta: StoredBackupMeta = {
      lastBackupAt: nowIso,
      lastTrigger: trigger,
      lastResult: 'error',
      recordCount: records.length,
      templateCount: templates.length,
      message: errMsg,
    };
    await saveBackupStatus(db, errMeta);
    throw err;
  }
}
