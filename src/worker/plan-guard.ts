import type { Context } from 'hono';
import type { AppContext } from './env';
import {
  getPlanLimits,
  getRecommendedUpgradePlan,
  getUtcDateKey,
  isAtPlanLimit,
  type PlanLimitType,
  type PlanUsage,
  type RuleCondition,
  type User,
} from '../shared/types';

export interface PlanLimitViolation {
  message: string;
  limitType: PlanLimitType;
  requiredPlan: 'plus' | 'pro';
}

export function planLimitResponse(c: Context<AppContext>, violation: PlanLimitViolation) {
  return c.json(
    {
      error: violation.message,
      code: 'PLAN_LIMIT_REACHED' as const,
      limitType: violation.limitType,
      requiredPlan: violation.requiredPlan,
    },
    403
  );
}

export async function getUserPlanUsage(db: D1Database, userId: string, now = Date.now()): Promise<PlanUsage> {
  const todayKey = getUtcDateKey(now);
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM subscriptions WHERE user_id = ?) AS feeds,
         (SELECT COUNT(*) FROM folders WHERE user_id = ?) AS folders,
         (SELECT COUNT(*) FROM tags WHERE user_id = ?) AS tags,
         (SELECT COUNT(*) FROM rules WHERE user_id = ?) AS rules,
         COALESCE(
           (SELECT extractions_count FROM user_daily_usage WHERE user_id = ? AND usage_date = ?),
           0
         ) AS extractions_today`
    )
    .bind(userId, userId, userId, userId, userId, todayKey)
    .first<{
      feeds: number;
      folders: number;
      tags: number;
      rules: number;
      extractions_today: number;
    }>();

  return {
    feeds: Number(row?.feeds || 0),
    folders: Number(row?.folders || 0),
    tags: Number(row?.tags || 0),
    rules: Number(row?.rules || 0),
    extractionsToday: Number(row?.extractions_today || 0),
  };
}

export async function checkFeedLimit(
  db: D1Database,
  user: User,
  additional = 1
): Promise<PlanLimitViolation | null> {
  const limits = getPlanLimits(user.plan);
  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM subscriptions WHERE user_id = ?')
    .bind(user.id)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt || 0);
  if (current + additional > limits.maxFeeds) {
    const nextPlan = getRecommendedUpgradePlan(user.plan);
    const nextMax = getPlanLimits(nextPlan).maxFeeds.toLocaleString();
    const upgradeHint =
      user.plan === 'pro'
        ? `You've reached the maximum of ${limits.maxFeeds.toLocaleString()} feeds on Pro.`
        : `Your ${limits.name} plan allows up to ${limits.maxFeeds.toLocaleString()} feeds. Upgrade to ${getPlanLimits(nextPlan).name} for up to ${nextMax} feeds.`;
    return {
      message: upgradeHint,
      limitType: 'feeds',
      requiredPlan: nextPlan,
    };
  }
  return null;
}

export async function checkFolderLimit(
  db: D1Database,
  user: User
): Promise<PlanLimitViolation | null> {
  const limits = getPlanLimits(user.plan);
  if (limits.maxFolders === null) return null;
  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM folders WHERE user_id = ?')
    .bind(user.id)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt || 0);
  if (isAtPlanLimit(current, limits.maxFolders)) {
    return {
      message: `Your ${limits.name} plan allows up to ${limits.maxFolders} folders. Upgrade to Plus for unlimited folders.`,
      limitType: 'folders',
      requiredPlan: 'plus',
    };
  }
  return null;
}

export async function checkTagLimit(
  db: D1Database,
  user: User
): Promise<PlanLimitViolation | null> {
  const limits = getPlanLimits(user.plan);
  if (limits.maxTags === null) return null;
  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM tags WHERE user_id = ?')
    .bind(user.id)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt || 0);
  if (isAtPlanLimit(current, limits.maxTags)) {
    return {
      message: `Your ${limits.name} plan allows up to ${limits.maxTags} tags. Upgrade to Plus for unlimited tags.`,
      limitType: 'tags',
      requiredPlan: 'plus',
    };
  }
  return null;
}

export async function checkRuleLimit(
  db: D1Database,
  user: User
): Promise<PlanLimitViolation | null> {
  const limits = getPlanLimits(user.plan);
  if (limits.maxRules === null) return null;
  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM rules WHERE user_id = ?')
    .bind(user.id)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt || 0);
  if (isAtPlanLimit(current, limits.maxRules)) {
    const nextPlan = getRecommendedUpgradePlan(user.plan);
    const nextDesc =
      nextPlan === 'plus' ? 'up to 10 rules on Plus or unlimited on Pro' : 'unlimited rules on Pro';
    return {
      message: `Your ${limits.name} plan allows up to ${limits.maxRules} automation rule${limits.maxRules === 1 ? '' : 's'}. Upgrade for ${nextDesc}.`,
      limitType: 'rules',
      requiredPlan: nextPlan,
    };
  }
  return null;
}

export function checkRegexRulePermission(
  user: User,
  conditions: RuleCondition[]
): PlanLimitViolation | null {
  const limits = getPlanLimits(user.plan);
  if (limits.allowRegexRules) return null;
  if (conditions.some((cond) => cond.operator === 'regex')) {
    return {
      message: 'Regex rule matching is available on Plus and Pro plans.',
      limitType: 'regex_rules',
      requiredPlan: 'plus',
    };
  }
  return null;
}

export function checkSavedSearchPermission(user: User): PlanLimitViolation | null {
  const limits = getPlanLimits(user.plan);
  if (limits.allowSavedSearches) return null;
  return {
    message: 'Saved searches & smart streams are available on the Pro plan.',
    limitType: 'saved_searches',
    requiredPlan: 'pro',
  };
}

export function checkFeverApiPermission(user: User): PlanLimitViolation | null {
  const limits = getPlanLimits(user.plan);
  if (limits.allowFeverApi) return null;
  return {
    message: 'Third-party app sync (Fever API) is available on Plus and Pro plans.',
    limitType: 'fever_api',
    requiredPlan: 'plus',
  };
}

export function checkNewsletterPermission(user: User): PlanLimitViolation | null {
  const limits = getPlanLimits(user.plan);
  if (limits.allowNewsletters) return null;
  return {
    message: 'Newsletter-to-RSS inbox addresses are available on the Pro plan.',
    limitType: 'newsletters',
    requiredPlan: 'pro',
  };
}

export async function checkDailyExtractionLimit(
  db: D1Database,
  user: User,
  now = Date.now()
): Promise<{ violation: PlanLimitViolation | null; usedToday: number; limit: number | null }> {
  const limits = getPlanLimits(user.plan);
  if (limits.maxExtractionsPerDay === null) {
    return { violation: null, usedToday: 0, limit: null };
  }
  const todayKey = getUtcDateKey(now);
  const row = await db
    .prepare('SELECT extractions_count FROM user_daily_usage WHERE user_id = ? AND usage_date = ?')
    .bind(user.id, todayKey)
    .first<{ extractions_count: number }>();
  const usedToday = Number(row?.extractions_count || 0);
  if (usedToday >= limits.maxExtractionsPerDay) {
    return {
      violation: {
        message: `You've reached your ${limits.name} plan limit of ${limits.maxExtractionsPerDay} full-text loads today. Upgrade to Plus for unlimited full-text reading.`,
        limitType: 'extractions_daily',
        requiredPlan: 'plus',
      },
      usedToday,
      limit: limits.maxExtractionsPerDay,
    };
  }
  return { violation: null, usedToday, limit: limits.maxExtractionsPerDay };
}

export async function recordDailyExtraction(
  db: D1Database,
  userId: string,
  now = Date.now()
): Promise<number> {
  const todayKey = getUtcDateKey(now);
  await db
    .prepare(
      `INSERT INTO user_daily_usage (user_id, usage_date, extractions_count)
       VALUES (?, ?, 1)
       ON CONFLICT(user_id, usage_date) DO UPDATE SET
         extractions_count = extractions_count + 1`
    )
    .bind(userId, todayKey)
    .run();

  const row = await db
    .prepare('SELECT extractions_count FROM user_daily_usage WHERE user_id = ? AND usage_date = ?')
    .bind(userId, todayKey)
    .first<{ extractions_count: number }>();
  return Number(row?.extractions_count || 1);
}
