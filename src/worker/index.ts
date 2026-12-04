import { Hono } from 'hono';
import type { AppContext, Env } from './env';
import { authRoutes } from './routes/auth';
import { feedRoutes } from './routes/feeds';
import { articleRoutes } from './routes/articles';
import { rulesAndTagsRoutes } from './routes/rules';
import { adminRoutes } from './routes/admin';
import { feverRoutes } from './routes/fever';
import { greaderRoutes } from './routes/greader';
import { faviconRoutes } from './routes/favicon';
import { profileRoutes } from './routes/profile';
import { discoverRoutes, telemetryRoutes } from './routes/telemetry';
import { newsletterRoutes } from './routes/newsletters';
import { pruneRawTelemetry, refreshStaleFeedsForCron, runCronMaintenance } from './feeds-service';
import { archiveCompletedMonthAnalyticsToR2 } from './analytics-archive';
import { preseedNextReaderSalt } from './reader-key';
import { routeInboundEmail } from './newsletters';
import type { InboundEmailLike } from './support';

const app = new Hono<AppContext>();

app.use('*', async (c, next) => {
  await next();
  if (!c.res.headers.has('X-Content-Type-Options')) {
    c.res.headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!c.res.headers.has('Referrer-Policy')) {
    c.res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
});

const api = new Hono<AppContext>().basePath('/api');

api.get('/health', (c) => c.json({ status: 'ok', service: 'wellspring' }));

api.route('/auth', authRoutes);
api.route('/fever', feverRoutes);
api.route('/greader', greaderRoutes);
api.route('/greader.php', greaderRoutes);
api.route('/favicon', faviconRoutes);
api.route('/u', profileRoutes);
api.route('/telemetry', telemetryRoutes);
api.route('/discover', discoverRoutes);
api.route('/newsletters', newsletterRoutes);
api.route('/', feedRoutes);
api.route('/articles', articleRoutes);
api.route('/', rulesAndTagsRoutes);
api.route('/admin', adminRoutes);

app.route('/', api);

app.onError((err, c) => {
  console.error('Worker API error:', err);
  return c.json({ error: err.message || 'Internal server error' }, 500);
});

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'API endpoint not found' }, 404);
  }
  return c.text('Not Found', 404);
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const now = Date.now();
    const shouldCheckMonthlyArchive = new Date(now).getUTCMinutes() < 5;
    ctx.waitUntil(
      Promise.all([
        refreshStaleFeedsForCron(env.DB, 25, env.CONTENT_BUCKET),
        runCronMaintenance(env.DB),
        pruneRawTelemetry(env.ANALYTICS_DB, now),
        preseedNextReaderSalt(env.CACHE_KV),
        ...(shouldCheckMonthlyArchive
          ? [archiveCompletedMonthAnalyticsToR2(env.ANALYTICS_DB, env.CONTENT_BUCKET, now)]
          : []),
      ])
    );
  },
  async email(message: InboundEmailLike, env: Env, _ctx: ExecutionContext) {
    await routeInboundEmail(env, message);
  },
};
