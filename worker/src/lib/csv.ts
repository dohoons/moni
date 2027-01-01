import type { RecordRow, TemplateRow } from '../types';

export function normalizeDateString(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // Handles Google Sheets locale date strings such as "2026. 1. 18." or "2026/1/18"
  const parts = trimmed.match(/^(\d{4})[^\d]+(\d{1,2})[^\d]+(\d{1,2})/);
  if (parts) {
    const year = parts[1];
    const month = parts[2].padStart(2, '0');
    const day = parts[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  return '';
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM ensures Microsoft Excel opens Korean text without mojibake
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * RFC 4180 CSV parser supporting quoted fields, embedded commas/newlines, and escaped quotes.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((value) => value.trim() !== ''));
}

function sqlLiteral(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  return `'${value.replace(/'/g, "''")}'`;
}

export function buildSqliteDump(records: RecordRow[], templates: TemplateRow[]): string {
  const lines: string[] = [
    '-- Moni Standard SQLite Backup',
    `-- Exported at: ${new Date().toISOString()}`,
    'BEGIN TRANSACTION;',
    '',
    'CREATE TABLE IF NOT EXISTS records (',
    '  id TEXT PRIMARY KEY,',
    '  date TEXT NOT NULL,',
    '  amount REAL NOT NULL,',
    "  memo TEXT NOT NULL DEFAULT '',",
    "  note TEXT NOT NULL DEFAULT '',",
    "  method TEXT NOT NULL DEFAULT '',",
    "  category TEXT NOT NULL DEFAULT '',",
    '  created TEXT NOT NULL,',
    '  updated TEXT NOT NULL',
    ');',
    'CREATE INDEX IF NOT EXISTS idx_records_date_created ON records (date DESC, created DESC, id DESC);',
    'CREATE INDEX IF NOT EXISTS idx_records_category ON records (category);',
    '',
    'CREATE TABLE IF NOT EXISTS templates (',
    '  id TEXT PRIMARY KEY,',
    '  name TEXT NOT NULL,',
    "  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),",
    '  amount REAL,',
    '  memo TEXT,',
    '  method TEXT,',
    '  category TEXT,',
    '  use_count INTEGER NOT NULL DEFAULT 0,',
    '  last_used_at TEXT,',
    '  created TEXT NOT NULL,',
    '  updated TEXT NOT NULL,',
    '  sort_order INTEGER NOT NULL DEFAULT 0',
    ');',
    'CREATE INDEX IF NOT EXISTS idx_templates_sort ON templates (sort_order ASC, created ASC);',
    '',
  ];

  for (const r of records) {
    lines.push(
      `INSERT OR REPLACE INTO records (id, date, amount, memo, note, method, category, created, updated) VALUES (${[
        sqlLiteral(r.id),
        sqlLiteral(r.date),
        sqlLiteral(r.amount),
        sqlLiteral(r.memo),
        sqlLiteral(r.note ?? ''),
        sqlLiteral(r.method),
        sqlLiteral(r.category),
        sqlLiteral(r.created),
        sqlLiteral(r.updated),
      ].join(', ')});`
    );
  }

  if (records.length > 0 && templates.length > 0) {
    lines.push('');
  }

  for (const t of templates) {
    lines.push(
      `INSERT OR REPLACE INTO templates (id, name, type, amount, memo, method, category, use_count, last_used_at, created, updated, sort_order) VALUES (${[
        sqlLiteral(t.id),
        sqlLiteral(t.name),
        sqlLiteral(t.type),
        sqlLiteral(t.amount),
        sqlLiteral(t.memo),
        sqlLiteral(t.method),
        sqlLiteral(t.category),
        sqlLiteral(t.use_count),
        sqlLiteral(t.last_used_at),
        sqlLiteral(t.created),
        sqlLiteral(t.updated),
        sqlLiteral(t.sort_order),
      ].join(', ')});`
    );
  }

  lines.push('', 'COMMIT;', '');
  return lines.join('\n');
}
