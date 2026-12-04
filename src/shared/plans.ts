export type PlanTier = 'free' | 'plus' | 'pro';
export type PlanStatus = 'active' | 'trialing' | 'past_due' | 'canceled';

export interface PlanLimits {
  tier: PlanTier;
  name: string;
  maxFeeds: number;
  maxFolders: number | null; // null = unlimited
  maxTags: number | null; // null = unlimited
  maxRules: number | null; // null = unlimited
  allowRegexRules: boolean;
  allowSavedSearches: boolean;
  allowFeverApi: boolean;
  allowOfflineReading: boolean;
  allowNewsletters: boolean;
  maxExtractionsPerDay: number | null; // null = unlimited
  archiveWindowDays: number | null; // null = permanent
  retainSavedAfterUnsubscribe: boolean;
  cronPollIntervalMs: number;
}

export interface PlanUsage {
  feeds: number;
  folders: number;
  tags: number;
  rules: number;
  extractionsToday: number;
}

export type PlanLimitType =
  | 'feeds'
  | 'folders'
  | 'tags'
  | 'rules'
  | 'regex_rules'
  | 'saved_searches'
  | 'fever_api'
  | 'offline_reading'
  | 'newsletters'
  | 'extractions_daily';

export const PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  free: {
    tier: 'free',
    name: 'Free',
    maxFeeds: 75,
    maxFolders: 5,
    maxTags: 5,
    maxRules: 1,
    allowRegexRules: false,
    allowSavedSearches: false,
    allowFeverApi: false,
    allowOfflineReading: false,
    allowNewsletters: false,
    maxExtractionsPerDay: 10,
    archiveWindowDays: 30,
    retainSavedAfterUnsubscribe: false,
    cronPollIntervalMs: 30 * 60 * 1000, // 30 minutes
  },
  plus: {
    tier: 'plus',
    name: 'Plus',
    maxFeeds: 1_000,
    maxFolders: null,
    maxTags: null,
    maxRules: 10,
    allowRegexRules: true,
    allowSavedSearches: false,
    allowFeverApi: true,
    allowOfflineReading: true,
    allowNewsletters: false,
    maxExtractionsPerDay: null,
    archiveWindowDays: 365,
    retainSavedAfterUnsubscribe: true,
    cronPollIntervalMs: 15 * 60 * 1000, // 15 minutes
  },
  pro: {
    tier: 'pro',
    name: 'Pro',
    maxFeeds: 5_000,
    maxFolders: null,
    maxTags: null,
    maxRules: null,
    allowRegexRules: true,
    allowSavedSearches: true,
    allowFeverApi: true,
    allowOfflineReading: true,
    allowNewsletters: true,
    maxExtractionsPerDay: null,
    archiveWindowDays: null, // permanent
    retainSavedAfterUnsubscribe: true,
    cronPollIntervalMs: 5 * 60 * 1000, // 5 minutes
  },
};

export function normalizePlanTier(raw: string | null | undefined): PlanTier {
  if (raw === 'plus' || raw === 'pro') return raw;
  return 'free';
}

export function normalizePlanStatus(raw: string | null | undefined): PlanStatus {
  if (raw === 'trialing' || raw === 'past_due' || raw === 'canceled') return raw;
  return 'active';
}

/**
 * Resolves the effective plan tier for enforcement.
 * If a paid plan is canceled and past its expiration timestamp, it falls back to 'free'.
 */
export function resolveEffectivePlan(
  plan: string | null | undefined,
  status: string | null | undefined,
  expiresAt: number | null | undefined,
  now = Date.now()
): PlanTier {
  const tier = normalizePlanTier(plan);
  if (tier === 'free') return 'free';
  const normalizedStatus = normalizePlanStatus(status);
  if (normalizedStatus === 'canceled' && expiresAt && expiresAt <= now) {
    return 'free';
  }
  return tier;
}

export function getPlanLimits(tier: PlanTier): PlanLimits {
  return PLAN_LIMITS[tier];
}

export function getArchiveCutoffMs(tier: PlanTier, now = Date.now()): number | null {
  const days = PLAN_LIMITS[tier].archiveWindowDays;
  if (days === null) return null;
  return now - days * 24 * 60 * 60 * 1000;
}

export function isAtPlanLimit(used: number, max: number | null): boolean {
  return max !== null && used >= max;
}

export function getUtcDateKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function getRecommendedUpgradePlan(currentTier: PlanTier): 'plus' | 'pro' {
  return currentTier === 'free' ? 'plus' : 'pro';
}
