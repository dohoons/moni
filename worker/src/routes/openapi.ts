import { Hono } from 'hono';
import type { AppEnv } from '../types';

const openApiRoutes = new Hono<AppEnv>();

openApiRoutes.get('/', (c) => {
  const origin = new URL(c.req.url).origin;

  return c.json({
    openapi: '3.1.0',
    info: {
      title: 'Moni Personal Ledger API',
      version: '2.0.0',
      description:
        'REST API for Moni personal finance tracker. Supports browser session cookies and scoped Personal Access Tokens (PAT: read, append, write) via Authorization: Bearer <token>.',
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Personal Access Token created in Moni settings (moni_...)',
        },
      },
      schemas: {
        Record: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            date: { type: 'string', example: '2026-12-27' },
            amount: { type: 'number', description: 'Negative for expense, positive for income', example: -5500 },
            memo: { type: 'string', example: '스타벅스 아메리카노' },
            note: { type: 'string', example: '맥주 6000, 과자 3000' },
            method: { type: ['string', 'null'], enum: ['신용카드', '체크카드', '현금', '계좌이체', null] },
            category: { type: ['string', 'null'], example: '식비' },
            created: { type: 'string', format: 'date-time' },
            updated: { type: 'string', format: 'date-time' },
          },
        },
        CreateRecordInput: {
          type: 'object',
          required: ['amount'],
          properties: {
            date: { type: 'string', description: 'YYYY-MM-DD (defaults to today KST if omitted)' },
            amount: { type: 'number', description: 'Negative for expense, positive for income' },
            memo: { type: 'string' },
            note: { type: 'string', description: 'Optional detail note (e.g. receipt sub-items)' },
            method: { type: 'string', enum: ['신용카드', '체크카드', '현금', '계좌이체'] },
            category: { type: 'string', description: 'Defaults to 식비 for expenses when omitted' },
          },
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/api/records': {
        get: {
          summary: 'List or search ledger records (requires scope: read)',
          parameters: [
            { name: 'startDate', in: 'query', schema: { type: 'string' }, description: 'YYYY-MM-DD' },
            { name: 'endDate', in: 'query', schema: { type: 'string' }, description: 'YYYY-MM-DD' },
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Substring search query' },
            { name: 'fields', in: 'query', schema: { type: 'string' }, description: 'Comma-separated: memo,note,category,method' },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 500 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' }, description: 'date|id cursor from previous page' },
            { name: 'includeSummary', in: 'query', schema: { type: 'string', enum: ['1'] }, description: 'Include SQL-aggregated count/income/expense/net summary on first page' },
          ],
          responses: { '200': { description: 'Cursor-paginated record list with page metadata and optional summary' } },
        },
        post: {
          summary: 'Create a ledger record (requires scope: append or write)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateRecordInput' },
              },
            },
          },
          responses: { '200': { description: 'Created record metadata' } },
        },
      },
      '/api/records/{id}': {
        patch: {
          summary: 'Update a record (requires scope: write)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated record metadata' } },
        },
        delete: {
          summary: 'Delete a record (requires scope: write)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Deleted record id' } },
        },
      },
      '/api/stats': {
        get: {
          summary: 'Get monthly and yearly spending/savings statistics (requires scope: read)',
          parameters: [
            { name: 'year', in: 'query', schema: { type: 'integer' } },
            { name: 'month', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 12 } },
          ],
          responses: { '200': { description: 'Monthly and yearly stats' } },
        },
      },
      '/api/templates': {
        get: {
          summary: 'List entry templates (requires scope: read)',
          responses: { '200': { description: 'Template list' } },
        },
      },
      '/api/export/csv': {
        get: {
          summary: 'Download UTF-8 BOM CSV backup (requires scope: read)',
          parameters: [
            { name: 'target', in: 'query', schema: { type: 'string', enum: ['records', 'templates'] } },
          ],
          responses: { '200': { description: 'CSV file' } },
        },
      },
      '/api/export/sql': {
        get: {
          summary: 'Download standard SQLite .sql backup (requires scope: read)',
          responses: { '200': { description: 'SQL dump file' } },
        },
      },
    },
  });
});

export default openApiRoutes;
