import type { Rule, RuleActions, RuleCondition } from '../shared/types';
import { stripHtml } from './sanitize';

export interface RuleEvalArticle {
  id: string;
  feedId: string;
  folderId: string | null;
  title: string;
  contentHtml: string;
  summary: string;
  author: string | null;
  url: string;
  plainContent?: string;
}

export function evaluateCondition(condition: RuleCondition, article: RuleEvalArticle): boolean {
  let haystack = '';
  switch (condition.field) {
    case 'title':
      haystack = article.title || '';
      break;
    case 'content':
      haystack = article.plainContent ?? `${article.summary || ''} ${stripHtml(article.contentHtml || '')}`;
      break;
    case 'author':
      haystack = article.author || '';
      break;
    case 'url':
      haystack = article.url || '';
      break;
  }

  const needle = condition.value || '';
  if (!needle) return false;

  switch (condition.operator) {
    case 'contains':
      return haystack.toLowerCase().includes(needle.toLowerCase());
    case 'not_contains':
      return !haystack.toLowerCase().includes(needle.toLowerCase());
    case 'equals':
      return haystack.trim().toLowerCase() === needle.trim().toLowerCase();
    case 'regex':
      try {
        return new RegExp(needle, 'i').test(haystack);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

export function doesRuleMatch(rule: Rule, article: RuleEvalArticle): boolean {
  if (!rule.enabled) return false;
  if (rule.scopeType === 'feed' && rule.scopeId !== article.feedId) return false;
  if (rule.scopeType === 'folder' && rule.scopeId !== article.folderId) return false;
  if (!rule.conditions.length) return false;

  if (rule.matchMode === 'any') {
    return rule.conditions.some((cond) => evaluateCondition(cond, article));
  }
  return rule.conditions.every((cond) => evaluateCondition(cond, article));
}

export function mapDbRule(row: {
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
}): Rule {
  let conditions: RuleCondition[] = [];
  let actions: RuleActions = {};
  try {
    conditions = JSON.parse(row.conditions_json) as RuleCondition[];
  } catch {
    conditions = [];
  }
  try {
    actions = JSON.parse(row.actions_json) as RuleActions;
  } catch {
    actions = {};
  }
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    scopeType: (row.scope_type as Rule['scopeType']) || 'all',
    scopeId: row.scope_id,
    matchMode: (row.match_mode as Rule['matchMode']) || 'all',
    conditions,
    actions,
    matchesCount: row.matches_count,
    createdAt: row.created_at,
  };
}

interface DbRuleRow {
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
}

function collectRuleStatements(
  db: D1Database,
  userId: string,
  rules: Rule[],
  articles: RuleEvalArticle[],
  now: number,
  statements: D1PreparedStatement[],
  ruleMatchDeltas: Map<string, number>
): number {
  let totalMatches = 0;

  for (const article of articles) {
    let markRead = false;
    let star = false;
    let mute = false;
    const tagIds = new Set<string>();

    for (const rule of rules) {
      if (doesRuleMatch(rule, article)) {
        totalMatches++;
        ruleMatchDeltas.set(rule.id, (ruleMatchDeltas.get(rule.id) ?? 0) + 1);
        if (rule.actions.markRead) markRead = true;
        if (rule.actions.star) star = true;
        if (rule.actions.mute) {
          mute = true;
          markRead = true;
        }
        if (rule.actions.addTagId) tagIds.add(rule.actions.addTagId);
      }
    }

    if (markRead || star || mute) {
      statements.push(
        db
          .prepare(
            `INSERT INTO user_articles (user_id, article_id, is_read, is_starred, is_muted, read_at, starred_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(user_id, article_id) DO UPDATE SET
               is_read = CASE WHEN excluded.is_read = 1 THEN 1 ELSE user_articles.is_read END,
               is_starred = CASE WHEN excluded.is_starred = 1 THEN 1 ELSE user_articles.is_starred END,
               is_muted = CASE WHEN excluded.is_muted = 1 THEN 1 ELSE user_articles.is_muted END,
               read_at = CASE WHEN excluded.is_read = 1 AND user_articles.read_at IS NULL THEN excluded.read_at ELSE user_articles.read_at END,
               starred_at = CASE WHEN excluded.is_starred = 1 AND user_articles.starred_at IS NULL THEN excluded.starred_at ELSE user_articles.starred_at END`
          )
          .bind(
            userId,
            article.id,
            markRead ? 1 : 0,
            star ? 1 : 0,
            mute ? 1 : 0,
            markRead ? now : null,
            star ? now : null
          )
      );
    }

    for (const tagId of tagIds) {
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO article_tags (user_id, article_id, tag_id, created_at) VALUES (?, ?, ?, ?)`
          )
          .bind(userId, article.id, tagId, now)
      );
    }
  }

  return totalMatches;
}

async function flushRuleStatements(
  db: D1Database,
  statements: D1PreparedStatement[],
  ruleMatchDeltas: Map<string, number>
): Promise<void> {
  for (const [ruleId, delta] of ruleMatchDeltas) {
    statements.push(
      db
        .prepare('UPDATE rules SET matches_count = matches_count + ? WHERE id = ?')
        .bind(delta, ruleId)
    );
  }

  // Execute in chunks of 80 statements (well under D1's batch limit)
  for (let i = 0; i < statements.length; i += 80) {
    await db.batch(statements.slice(i, i + 80));
  }
}

export async function applyRulesForUserArticles(
  db: D1Database,
  userId: string,
  articles: RuleEvalArticle[]
): Promise<number> {
  if (articles.length === 0) return 0;

  const { results: ruleRows } = await db
    .prepare(
      `SELECT id, name, enabled, scope_type, scope_id, match_mode, conditions_json, actions_json, matches_count, created_at
       FROM rules WHERE user_id = ? AND enabled = 1`
    )
    .bind(userId)
    .all<DbRuleRow>();

  if (!ruleRows || ruleRows.length === 0) return 0;
  const rules = ruleRows.map(mapDbRule);

  const preparedArticles = articles.map((a) => ({
    ...a,
    plainContent: a.plainContent ?? `${a.summary || ''} ${stripHtml(a.contentHtml || '')}`,
  }));

  const statements: D1PreparedStatement[] = [];
  const ruleMatchDeltas = new Map<string, number>();
  const now = Date.now();

  const totalMatches = collectRuleStatements(
    db,
    userId,
    rules,
    preparedArticles,
    now,
    statements,
    ruleMatchDeltas
  );

  await flushRuleStatements(db, statements, ruleMatchDeltas);
  return totalMatches;
}

export async function applyRulesForFeedSubscribers(
  db: D1Database,
  feedId: string,
  articles: Array<Omit<RuleEvalArticle, 'folderId' | 'plainContent'>>
): Promise<number> {
  if (articles.length === 0) return 0;

  // Fetch all applicable enabled rules across all subscribers of this feed in a single query
  const { results: rows } = await db
    .prepare(
      `SELECT
         s.user_id, s.folder_id,
         r.id, r.name, r.enabled, r.scope_type, r.scope_id, r.match_mode,
         r.conditions_json, r.actions_json, r.matches_count, r.created_at
       FROM subscriptions s
       JOIN rules r ON r.user_id = s.user_id AND r.enabled = 1
       WHERE s.feed_id = ?
         AND (
           r.scope_type = 'all'
           OR (r.scope_type = 'feed' AND r.scope_id = s.feed_id)
           OR (r.scope_type = 'folder' AND r.scope_id = s.folder_id)
         )`
    )
    .bind(feedId)
    .all<DbRuleRow & { user_id: string; folder_id: string | null }>();

  if (!rows || rows.length === 0) return 0;

  const rulesByUser = new Map<string, { folderId: string | null; rules: Rule[] }>();
  for (const row of rows) {
    let entry = rulesByUser.get(row.user_id);
    if (!entry) {
      entry = { folderId: row.folder_id, rules: [] };
      rulesByUser.set(row.user_id, entry);
    }
    entry.rules.push(mapDbRule(row));
  }

  // Strip HTML once per article and reuse across all subscribers with rules
  const plainByArticle = articles.map((a) => `${a.summary || ''} ${stripHtml(a.contentHtml || '')}`);

  const statements: D1PreparedStatement[] = [];
  const ruleMatchDeltas = new Map<string, number>();
  const now = Date.now();
  let totalMatches = 0;

  for (const [userId, { folderId, rules }] of rulesByUser) {
    const evalArticles: RuleEvalArticle[] = articles.map((a, idx) => ({
      ...a,
      folderId,
      plainContent: plainByArticle[idx],
    }));
    totalMatches += collectRuleStatements(
      db,
      userId,
      rules,
      evalArticles,
      now,
      statements,
      ruleMatchDeltas
    );
  }

  await flushRuleStatements(db, statements, ruleMatchDeltas);
  return totalMatches;
}
