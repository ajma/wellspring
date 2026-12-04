import { Hono } from 'hono';
import type { AppContext } from '../env';
import { generateId, requireAuth } from '../auth';
import { applyRulesForUserArticles, mapDbRule, type RuleEvalArticle } from '../rules';
import { getArticleBodiesBatch } from '../content-store';
import { getArchiveCutoffMs, type RuleActions, type RuleCondition, type ViewMode } from '../../shared/types';
import {
  checkRegexRulePermission,
  checkRuleLimit,
  checkSavedSearchPermission,
  checkTagLimit,
  planLimitResponse,
} from '../plan-guard';
import { getSidebarSnapshot } from './feeds';
import { getNewsletterEmailDomain } from '../newsletters';
import { EFFECTIVE_IS_READ_SQL } from './articles';

export const rulesAndTagsRoutes = new Hono<AppContext>();

rulesAndTagsRoutes.use('*', requireAuth);

// Tags CRUD
rulesAndTagsRoutes.get('/tags', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    `SELECT t.id, t.name, t.color, t.view_mode,
       (SELECT COUNT(*) FROM article_tags at WHERE at.tag_id = t.id AND at.user_id = t.user_id) AS article_count
     FROM tags t WHERE t.user_id = ? ORDER BY t.name ASC`
  )
    .bind(user.id)
    .all<{ id: string; name: string; color: string; view_mode: string | null; article_count: number }>();

  return c.json({
    tags: (results ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      viewMode: (t.view_mode as ViewMode | null) || null,
      articleCount: Number(t.article_count || 0),
    })),
  });
});

rulesAndTagsRoutes.post('/tags', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ name?: string; color?: string }>().catch(() => ({} as { name?: string; color?: string }));
  const name = (body.name || '').trim();
  const color = (body.color || '#1A56DB').trim();
  if (!name) return c.json({ error: 'Tag name is required.' }, 400);

  const existing = await c.env.DB.prepare('SELECT id, name, color FROM tags WHERE user_id = ? AND name = ?')
    .bind(user.id, name)
    .first<{ id: string; name: string; color: string }>();

  if (existing) {
    const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
    return c.json({ tag: { ...existing, viewMode: null, articleCount: 0 }, sidebar });
  }

  const tagViolation = await checkTagLimit(c.env.DB, user);
  if (tagViolation) {
    return planLimitResponse(c, tagViolation);
  }

  const id = generateId();
  await c.env.DB.prepare('INSERT INTO tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, user.id, name, color, Date.now())
    .run();

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ tag: { id, name, color, viewMode: null, articleCount: 0 }, sidebar }, 201);
});

rulesAndTagsRoutes.patch('/tags/:id', async (c) => {
  const user = c.get('user');
  const tagId = c.req.param('id');
  const body = await c.req
    .json<{ name?: string; color?: string; viewMode?: ViewMode | null }>()
    .catch(() => ({} as { name?: string; color?: string; viewMode?: ViewMode | null }));

  const sets: string[] = [];
  const binds: unknown[] = [];
  if (typeof body.name === 'string' && body.name.trim()) {
    sets.push('name = ?');
    binds.push(body.name.trim());
  }
  if (typeof body.color === 'string' && body.color.trim()) {
    sets.push('color = ?');
    binds.push(body.color.trim());
  }
  if ('viewMode' in body) {
    sets.push('view_mode = ?');
    binds.push(body.viewMode || null);
  }
  if (sets.length > 0) {
    binds.push(tagId, user.id);
    await c.env.DB.prepare(`UPDATE tags SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .bind(...binds)
      .run();
  }
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

rulesAndTagsRoutes.delete('/tags/:id', async (c) => {
  const user = c.get('user');
  const tagId = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM tags WHERE id = ? AND user_id = ?').bind(tagId, user.id).run();
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

// Rules CRUD
rulesAndTagsRoutes.get('/rules', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, enabled, scope_type, scope_id, match_mode, conditions_json, actions_json, matches_count, created_at
     FROM rules WHERE user_id = ? ORDER BY created_at DESC`
  )
    .bind(user.id)
    .all<{
      id: string;
      name: string;
      enabled: number;
      scope_type: string;
      scope_id: string | null;
      match_mode: string;
      conditions_json: string;
      actions_json: string;
      matches_count: number;
      created_at: number;
    }>();

  return c.json({ rules: (results ?? []).map(mapDbRule) });
});

rulesAndTagsRoutes.post('/rules', async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      name?: string;
      enabled?: boolean;
      scopeType?: 'all' | 'folder' | 'feed';
      scopeId?: string | null;
      matchMode?: 'all' | 'any';
      conditions?: RuleCondition[];
      actions?: RuleActions;
    }>()
    .catch(() => ({} as Record<string, never>));

  const name = (body.name || '').trim();
  const conditions = (body.conditions || []).filter((cond) => cond.value && cond.value.trim());
  if (!name) return c.json({ error: 'Rule name is required.' }, 400);
  if (conditions.length === 0) return c.json({ error: 'At least one condition is required.' }, 400);

  const ruleLimitViolation = await checkRuleLimit(c.env.DB, user);
  if (ruleLimitViolation) {
    return planLimitResponse(c, ruleLimitViolation);
  }
  const regexViolation = checkRegexRulePermission(user, conditions);
  if (regexViolation) {
    return planLimitResponse(c, regexViolation);
  }

  const id = generateId();
  const now = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO rules (id, user_id, name, enabled, scope_type, scope_id, match_mode, conditions_json, actions_json, matches_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(
      id,
      user.id,
      name,
      body.enabled === false ? 0 : 1,
      body.scopeType || 'all',
      body.scopeId || null,
      body.matchMode || 'all',
      JSON.stringify(conditions),
      JSON.stringify(body.actions || {}),
      now
    )
    .run();

  const row = await c.env.DB.prepare(
    `SELECT id, name, enabled, scope_type, scope_id, match_mode, conditions_json, actions_json, matches_count, created_at
     FROM rules WHERE id = ?`
  )
    .bind(id)
    .first<{
      id: string;
      name: string;
      enabled: number;
      scope_type: string;
      scope_id: string | null;
      match_mode: string;
      conditions_json: string;
      actions_json: string;
      matches_count: number;
      created_at: number;
    }>();

  return c.json({ rule: row ? mapDbRule(row) : null }, 201);
});

rulesAndTagsRoutes.patch('/rules/:id', async (c) => {
  const user = c.get('user');
  const ruleId = c.req.param('id');
  const body = await c.req
    .json<{
      name?: string;
      enabled?: boolean;
      scopeType?: 'all' | 'folder' | 'feed';
      scopeId?: string | null;
      matchMode?: 'all' | 'any';
      conditions?: RuleCondition[];
      actions?: RuleActions;
    }>()
    .catch(() => ({} as Record<string, never>));

  const sets: string[] = [];
  const binds: unknown[] = [];

  if (typeof body.name === 'string' && body.name.trim()) {
    sets.push('name = ?');
    binds.push(body.name.trim());
  }
  if (typeof body.enabled === 'boolean') {
    sets.push('enabled = ?');
    binds.push(body.enabled ? 1 : 0);
  }
  if (body.scopeType) {
    sets.push('scope_type = ?');
    binds.push(body.scopeType);
  }
  if ('scopeId' in body) {
    sets.push('scope_id = ?');
    binds.push(body.scopeId || null);
  }
  if (body.matchMode) {
    sets.push('match_mode = ?');
    binds.push(body.matchMode);
  }
  if (body.conditions) {
    const regexViolation = checkRegexRulePermission(user, body.conditions);
    if (regexViolation) {
      return planLimitResponse(c, regexViolation);
    }
    sets.push('conditions_json = ?');
    binds.push(JSON.stringify(body.conditions));
  }
  if (body.actions) {
    sets.push('actions_json = ?');
    binds.push(JSON.stringify(body.actions));
  }

  if (sets.length > 0) {
    binds.push(ruleId, user.id);
    await c.env.DB.prepare(`UPDATE rules SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .bind(...binds)
      .run();
  }

  const row = await c.env.DB.prepare(
    `SELECT id, name, enabled, scope_type, scope_id, match_mode, conditions_json, actions_json, matches_count, created_at
     FROM rules WHERE id = ? AND user_id = ?`
  )
    .bind(ruleId, user.id)
    .first<{
      id: string;
      name: string;
      enabled: number;
      scope_type: string;
      scope_id: string | null;
      match_mode: string;
      conditions_json: string;
      actions_json: string;
      matches_count: number;
      created_at: number;
    }>();

  return c.json({ rule: row ? mapDbRule(row) : null });
});

rulesAndTagsRoutes.delete('/rules/:id', async (c) => {
  const user = c.get('user');
  const ruleId = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM rules WHERE id = ? AND user_id = ?').bind(ruleId, user.id).run();
  return c.json({ ok: true });
});

rulesAndTagsRoutes.post('/rules/run', async (c) => {
  const user = c.get('user');
  const archiveCutoff = getArchiveCutoffMs(user.plan);
  const archiveClause = archiveCutoff !== null ? 'AND a.published_at >= ?' : '';
  const queryBinds: unknown[] = archiveCutoff !== null ? [user.id, user.id, archiveCutoff] : [user.id, user.id];

  const [{ results }, { results: enabledRules }] = await Promise.all([
    c.env.DB.prepare(
      `SELECT a.id, a.feed_id, s.folder_id, a.title, a.has_content, a.summary, a.author, a.url
       FROM articles a
       JOIN subscriptions s ON s.feed_id = a.feed_id AND s.user_id = ?
       LEFT JOIN user_articles ua ON ua.article_id = a.id AND ua.user_id = ?
       WHERE ${EFFECTIVE_IS_READ_SQL} = 0 AND COALESCE(ua.is_muted, 0) = 0 ${archiveClause}
       ORDER BY a.published_at DESC
       LIMIT 400`
    )
      .bind(...queryBinds)
      .all<{
        id: string;
        feed_id: string;
        folder_id: string | null;
        title: string;
        has_content: number;
        summary: string | null;
        author: string | null;
        url: string;
      }>(),
    c.env.DB.prepare('SELECT conditions_json FROM rules WHERE user_id = ? AND enabled = 1')
      .bind(user.id)
      .all<{ conditions_json: string }>(),
  ]);

  // Only read bodies from R2 when at least one enabled rule inspects article content
  const needsContentBodies = (enabledRules ?? []).some((r) => {
    try {
      const conds = JSON.parse(r.conditions_json || '[]') as Array<{ field?: string }>;
      return conds.some((cond) => cond.field === 'content' || cond.field === 'any');
    } catch {
      return false;
    }
  });

  const rows = results ?? [];
  const bodiesById = needsContentBodies
    ? await getArticleBodiesBatch(
        c.env.CONTENT_BUCKET,
        rows.filter((r) => Boolean(r.has_content)).map((r) => r.id)
      )
    : new Map<string, { contentHtml: string; fullContentHtml: string | null }>();

  const evalArticles: RuleEvalArticle[] = rows.map((r) => ({
    id: r.id,
    feedId: r.feed_id,
    folderId: r.folder_id,
    title: r.title,
    contentHtml: bodiesById.get(r.id)?.contentHtml || '',
    summary: r.summary || '',
    author: r.author,
    url: r.url,
  }));

  const matched = await applyRulesForUserArticles(c.env.DB, user.id, evalArticles);
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ evaluated: evalArticles.length, matched, sidebar });
});

// Saved Searches / Smart Streams CRUD (Pro)
rulesAndTagsRoutes.post('/saved-searches', async (c) => {
  const user = c.get('user');
  const violation = checkSavedSearchPermission(user);
  if (violation) {
    return planLimitResponse(c, violation);
  }

  const body = await c.req
    .json<{ name?: string; query?: string }>()
    .catch(() => ({} as { name?: string; query?: string }));
  const query = (body.query || '').trim();
  const name = (body.name || query).trim().slice(0, 60);
  if (!query) return c.json({ error: 'Search query is required.' }, 400);
  if (!name) return c.json({ error: 'Smart stream name is required.' }, 400);

  const existing = await c.env.DB.prepare(
    'SELECT id FROM saved_searches WHERE user_id = ? AND name = ?'
  )
    .bind(user.id, name)
    .first<{ id: string }>();

  const id = existing?.id ?? generateId();
  const now = Date.now();
  if (existing) {
    await c.env.DB.prepare('UPDATE saved_searches SET query = ? WHERE id = ? AND user_id = ?')
      .bind(query, id, user.id)
      .run();
  } else {
    await c.env.DB.prepare(
      'INSERT INTO saved_searches (id, user_id, name, query, created_at) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(id, user.id, name, query, now)
      .run();
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  const savedSearch = sidebar.savedSearches.find((s) => s.id === id) ?? null;
  return c.json({ savedSearch, sidebar }, existing ? 200 : 201);
});

rulesAndTagsRoutes.patch('/saved-searches/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req
    .json<{ name?: string; query?: string; viewMode?: ViewMode | null }>()
    .catch(() => ({} as { name?: string; query?: string; viewMode?: ViewMode | null }));

  const sets: string[] = [];
  const binds: unknown[] = [];
  if (typeof body.name === 'string' && body.name.trim()) {
    sets.push('name = ?');
    binds.push(body.name.trim().slice(0, 60));
  }
  if (typeof body.query === 'string' && body.query.trim()) {
    sets.push('query = ?');
    binds.push(body.query.trim());
  }
  if ('viewMode' in body) {
    sets.push('view_mode = ?');
    binds.push(body.viewMode || null);
  }

  if (sets.length > 0) {
    binds.push(id, user.id);
    await c.env.DB.prepare(`UPDATE saved_searches SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .bind(...binds)
      .run();
  }

  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});

rulesAndTagsRoutes.delete('/saved-searches/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM saved_searches WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  const sidebar = await getSidebarSnapshot(c.env.DB, user.id, user.plan, getNewsletterEmailDomain(c.env));
  return c.json({ sidebar });
});
