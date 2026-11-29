import { describe, expect, it } from 'vitest';
import { MARK_UNREAD_MAX_AGE_MS, canMarkArticleUnread } from '../src/shared/types';

describe('canMarkArticleUnread', () => {
  const now = 1_750_000_000_000;

  it('allows marking a read article unread when younger than 30 days', () => {
    expect(
      canMarkArticleUnread({ isRead: true, publishedAt: now - MARK_UNREAD_MAX_AGE_MS + 1_000 }, now)
    ).toBe(true);
  });

  it('blocks marking a read article unread when exactly 30 days old or older', () => {
    expect(
      canMarkArticleUnread({ isRead: true, publishedAt: now - MARK_UNREAD_MAX_AGE_MS }, now)
    ).toBe(false);
    expect(
      canMarkArticleUnread({ isRead: true, publishedAt: now - MARK_UNREAD_MAX_AGE_MS - 86_400_000 }, now)
    ).toBe(false);
  });

  it('still allows toggling an unread article regardless of age', () => {
    expect(
      canMarkArticleUnread({ isRead: false, publishedAt: now - MARK_UNREAD_MAX_AGE_MS * 3 }, now)
    ).toBe(true);
  });
});
