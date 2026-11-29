import { describe, it, expect } from 'vitest';
import { doesRuleMatch, type RuleEvalArticle } from '../src/worker/rules';
import type { Rule } from '../src/shared/types';

const sampleArticle: RuleEvalArticle = {
  id: 'a1',
  feedId: 'feed-1',
  folderId: 'folder-1',
  title: 'Sponsored: 10 Deals for Black Friday',
  contentHtml: '<p>Check out these limited time offers from ACME Corp.</p>',
  summary: 'Check out these limited time offers.',
  author: 'Deals Team',
  url: 'https://news.example.com/deals/black-friday',
};

describe('Rules engine', () => {
  it('matches ALL conditions across title and URL with scope check', () => {
    const rule: Rule = {
      id: 'r1',
      name: 'Mute sponsored deals',
      enabled: true,
      scopeType: 'folder',
      scopeId: 'folder-1',
      matchMode: 'all',
      conditions: [
        { field: 'title', operator: 'contains', value: 'sponsored' },
        { field: 'url', operator: 'regex', value: '/deals/' },
      ],
      actions: { mute: true, markRead: true },
      matchesCount: 0,
      createdAt: Date.now(),
    };
    expect(doesRuleMatch(rule, sampleArticle)).toBe(true);
    expect(doesRuleMatch({ ...rule, scopeId: 'folder-2' }, sampleArticle)).toBe(false);
  });

  it('supports ANY match mode and not_contains operator', () => {
    const rule: Rule = {
      id: 'r2',
      name: 'Star non-deals',
      enabled: true,
      scopeType: 'all',
      scopeId: null,
      matchMode: 'any',
      conditions: [
        { field: 'author', operator: 'equals', value: 'Deals Team' },
        { field: 'title', operator: 'not_contains', value: 'Sponsored' },
      ],
      actions: { star: true },
      matchesCount: 0,
      createdAt: Date.now(),
    };
    expect(doesRuleMatch(rule, sampleArticle)).toBe(true);
  });
});
