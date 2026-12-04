import { describe, expect, it } from 'vitest';
import {
  PLAN_LIMITS,
  getArchiveCutoffMs,
  getPlanLimits,
  getUtcDateKey,
  isAtPlanLimit,
  normalizePlanTier,
  resolveEffectivePlan,
} from '../src/shared/plans';
import {
  checkFeverApiPermission,
  checkNewsletterPermission,
  checkRegexRulePermission,
} from '../src/worker/plan-guard';
import { DEFAULT_PREFERENCES, type User } from '../src/shared/types';

function makeUser(plan: User['plan']): User {
  return {
    id: 'u1',
    email: 'test@example.com',
    username: 'Test',
    handle: null,
    bio: null,
    profilePublic: true,
    profileShowBlogroll: false,
    profileShowStarred: false,
    profileShowStats: false,
    isAdmin: false,
    plan,
    planStatus: 'active',
    planExpiresAt: null,
    preferences: DEFAULT_PREFERENCES,
    createdAt: 0,
  };
}

describe('plan tiers & entitlements', () => {
  it('defines expected caps across Free, Plus, and Pro', () => {
    expect(PLAN_LIMITS.free.maxFeeds).toBe(75);
    expect(PLAN_LIMITS.free.maxFolders).toBe(5);
    expect(PLAN_LIMITS.free.maxTags).toBe(5);
    expect(PLAN_LIMITS.free.maxRules).toBe(1);
    expect(PLAN_LIMITS.free.allowRegexRules).toBe(false);
    expect(PLAN_LIMITS.free.maxExtractionsPerDay).toBe(10);
    expect(PLAN_LIMITS.free.archiveWindowDays).toBe(30);
    expect(PLAN_LIMITS.free.retainSavedAfterUnsubscribe).toBe(false);

    expect(PLAN_LIMITS.plus.maxFeeds).toBe(1000);
    expect(PLAN_LIMITS.plus.maxFolders).toBeNull();
    expect(PLAN_LIMITS.plus.maxTags).toBeNull();
    expect(PLAN_LIMITS.plus.maxRules).toBe(10);
    expect(PLAN_LIMITS.plus.allowRegexRules).toBe(true);
    expect(PLAN_LIMITS.plus.maxExtractionsPerDay).toBeNull();
    expect(PLAN_LIMITS.plus.archiveWindowDays).toBe(365);
    expect(PLAN_LIMITS.plus.retainSavedAfterUnsubscribe).toBe(true);

    expect(PLAN_LIMITS.pro.maxFeeds).toBe(5000);
    expect(PLAN_LIMITS.pro.maxRules).toBeNull();
    expect(PLAN_LIMITS.pro.archiveWindowDays).toBeNull();
    expect(PLAN_LIMITS.pro.cronPollIntervalMs).toBeLessThan(PLAN_LIMITS.plus.cronPollIntervalMs);
    expect(PLAN_LIMITS.plus.cronPollIntervalMs).toBeLessThan(PLAN_LIMITS.free.cronPollIntervalMs);
  });

  it('normalizes unknown tiers safely to free and handles expired canceled plans', () => {
    const now = 1_750_000_000_000;
    expect(normalizePlanTier('enterprise')).toBe('free');
    expect(normalizePlanTier(null)).toBe('free');
    expect(resolveEffectivePlan('plus', 'active', null, now)).toBe('plus');
    expect(resolveEffectivePlan('plus', 'canceled', now + 60_000, now)).toBe('plus');
    expect(resolveEffectivePlan('plus', 'canceled', now - 1_000, now)).toBe('free');
    expect(resolveEffectivePlan('pro', 'canceled', now, now)).toBe('free');
  });

  it('computes archive lookback cutoffs accurately', () => {
    const now = 1_750_000_000_000;
    expect(getArchiveCutoffMs('free', now)).toBe(now - 30 * 86_400_000);
    expect(getArchiveCutoffMs('plus', now)).toBe(now - 365 * 86_400_000);
    expect(getArchiveCutoffMs('pro', now)).toBeNull();
  });

  it('evaluates limit thresholds and UTC date keys cleanly', () => {
    expect(isAtPlanLimit(4, 5)).toBe(false);
    expect(isAtPlanLimit(5, 5)).toBe(true);
    expect(isAtPlanLimit(999, null)).toBe(false);
    expect(getPlanLimits('free').name).toBe('Free');
    expect(getUtcDateKey(Date.UTC(2026, 10, 29, 4, 30, 0))).toBe('2026-11-29');
  });

  it('blocks regex rules on Free and permits them on Plus and Pro', () => {
    const regexCond = [{ field: 'title' as const, operator: 'regex' as const, value: '^HN:' }];
    const containsCond = [{ field: 'title' as const, operator: 'contains' as const, value: 'HN' }];

    expect(checkRegexRulePermission(makeUser('free'), containsCond)).toBeNull();
    expect(checkRegexRulePermission(makeUser('free'), regexCond)).toMatchObject({
      limitType: 'regex_rules',
      requiredPlan: 'plus',
    });
    expect(checkRegexRulePermission(makeUser('plus'), regexCond)).toBeNull();
    expect(checkRegexRulePermission(makeUser('pro'), regexCond)).toBeNull();
  });

  it('gates Fever API sync to Plus and Pro plans', () => {
    expect(PLAN_LIMITS.free.allowFeverApi).toBe(false);
    expect(PLAN_LIMITS.plus.allowFeverApi).toBe(true);
    expect(PLAN_LIMITS.pro.allowFeverApi).toBe(true);
    expect(checkFeverApiPermission(makeUser('free'))).toMatchObject({
      limitType: 'fever_api',
      requiredPlan: 'plus',
    });
    expect(checkFeverApiPermission(makeUser('plus'))).toBeNull();
    expect(checkFeverApiPermission(makeUser('pro'))).toBeNull();
  });

  it('gates Newsletter-to-RSS inbox exclusively to Pro plan', () => {
    expect(PLAN_LIMITS.free.allowNewsletters).toBe(false);
    expect(PLAN_LIMITS.plus.allowNewsletters).toBe(false);
    expect(PLAN_LIMITS.pro.allowNewsletters).toBe(true);
    expect(checkNewsletterPermission(makeUser('free'))).toMatchObject({
      limitType: 'newsletters',
      requiredPlan: 'pro',
    });
    expect(checkNewsletterPermission(makeUser('plus'))).toMatchObject({
      limitType: 'newsletters',
      requiredPlan: 'pro',
    });
    expect(checkNewsletterPermission(makeUser('pro'))).toBeNull();
  });
});
