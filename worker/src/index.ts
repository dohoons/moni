import { Hono } from 'hono';
import type { AppEnv, Env } from './types';
import { createD1Adapter } from './db/d1-adapter';
import authRoutes from './routes/auth';
import recordsRoutes from './routes/records';
import templatesRoutes from './routes/templates';
import statsRoutes from './routes/stats';
import tokensRoutes from './routes/tokens';
import auditRoutes from './routes/audit';
import dataRoutes from './routes/data';
import openApiRoutes from './routes/openapi';
import { runGoogleSheetsBackup } from './services/sheets-backup';

const app = new Hono<AppEnv>();

// Attach vendor-neutral SQLite database adapter to request context
app.use('*', async (c, next) => {
  c.set('db', createD1Adapter(c.env.DB));
  await next();
});

// Prevent browser/CDN caching on API responses
app.use('/api/*', async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) {
    c.res.headers.set('Cache-Control', 'no-store');
  }
});

app.get('/api/health', (c) => c.json({ success: true, status: 'ok' }));

app.route('/api/auth', authRoutes);
app.route('/api/records', recordsRoutes);
app.route('/api/templates', templatesRoutes);
app.route('/api/stats', statsRoutes);
app.route('/api/tokens', tokensRoutes);
app.route('/api/audit', auditRoutes);
app.route('/api', dataRoutes);
app.route('/openapi.json', openApiRoutes);

app.all('/api/*', (c) => c.json({ success: false, error: `Not Found: ${c.req.path}` }, 404));

// Fallback to Cloudflare Workers Static Assets (SPA)
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

app.onError((err, c) => {
  console.error('[Worker Error]', err);
  return c.json({ success: false, error: err.message || 'Internal Server Error' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const db = createD1Adapter(env.DB);
    ctx.waitUntil(
      runGoogleSheetsBackup(db, env, 'cron')
        .then((status) => {
          console.log('[Cron] Google Sheets backup finished:', status.lastResult, status.message);
        })
        .catch((err) => {
          console.error('[Cron] Google Sheets backup failed:', err);
        })
    );
  },
};
