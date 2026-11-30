import { Hono } from 'hono';
import type { AppContext, Env } from './env';
import { authRoutes } from './routes/auth';
import { feedRoutes } from './routes/feeds';
import { articleRoutes } from './routes/articles';
import { rulesAndTagsRoutes } from './routes/rules';
import { adminRoutes } from './routes/admin';
import { feverRoutes } from './routes/fever';
import { discoverRoutes, telemetryRoutes } from './routes/telemetry';
import { refreshStaleFeedsForCron, runCronMaintenance } from './feeds-service';

const app = new Hono<AppContext>();

const api = new Hono<AppContext>().basePath('/api');

api.get('/health', (c) => c.json({ status: 'ok', service: 'wellspring' }));

api.route('/auth', authRoutes);
api.route('/fever', feverRoutes);
api.route('/telemetry', telemetryRoutes);
api.route('/discover', discoverRoutes);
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
    ctx.waitUntil(
      Promise.all([refreshStaleFeedsForCron(env.DB, 25), runCronMaintenance(env.DB)])
    );
  },
};
