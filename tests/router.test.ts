import { describe, it, expect } from 'vitest';
import {
  buildAdminUrl,
  buildDesignSystemUrl,
  buildHelpUrl,
  buildProfileUrl,
  buildReaderUrl,
  buildSettingsUrl,
  getAuthPathMode,
  getLegalPath,
  isAdminPath,
  isDemoPath,
  isDesignSystemPath,
  isHelpPath,
  isHomePath,
  isPricingPath,
  isProfilePath,
  isSettingsPath,
  parseAdminTab,
  parseDesignSystemTab,
  parseHelpTopic,
  parseProfileHandle,
  parseReaderUrl,
  parseSettingsTab,
} from '../src/client/utils/router';

describe('Reader URL router', () => {
  it('builds and parses folder + article + view + filter + sort + search', () => {
    const url = buildReaderUrl({
      stream: { type: 'folder', id: 'tech-folder' },
      articleId: 'art-42',
      view: 'column',
      filter: 'all',
      sort: 'oldest',
      q: 'cloudflare',
    });

    expect(url).toBe('/folder/tech-folder/article/art-42?view=column&filter=all&sort=oldest&q=cloudflare');

    const [pathname, search] = url.split('?');
    const parsed = parseReaderUrl(pathname, `?${search}`);
    expect(parsed).toEqual({
      isRoot: false,
      stream: { type: 'folder', id: 'tech-folder' },
      articleId: 'art-42',
      view: 'column',
      filter: 'all',
      sort: 'oldest',
      q: 'cloudflare',
    });
  });

  it('builds and parses all articles in list view and dashboard', () => {
    const listUrl = buildReaderUrl({
      stream: { type: 'all' },
      articleId: null,
      view: 'list',
      filter: 'unread',
      sort: 'newest',
      q: '',
    });
    expect(listUrl).toBe('/all?view=list&filter=unread');
    expect(parseReaderUrl('/all', '?view=list&filter=unread')).toMatchObject({
      isRoot: false,
      stream: { type: 'all' },
      articleId: null,
      view: 'list',
      filter: 'unread',
    });

    const rlUrl = buildReaderUrl({
      stream: { type: 'read_later' },
      articleId: 'art-7',
      view: 'list',
      filter: 'unread',
      sort: 'newest',
      q: '',
    });
    expect(rlUrl).toBe('/read-later/article/art-7?view=list');
    expect(parseReaderUrl('/read-later/article/art-7', '?view=list')).toMatchObject({
      stream: { type: 'read_later' },
      articleId: 'art-7',
      view: 'list',
    });

    const searchUrl = buildReaderUrl({
      stream: { type: 'saved_search', id: 'ss-1' },
      articleId: null,
      view: 'list',
      filter: 'unread',
      sort: 'newest',
      q: '',
    });
    expect(searchUrl).toBe('/search/ss-1?view=list&filter=unread');
    expect(parseReaderUrl('/search/ss-1', '?view=list&filter=unread')).toMatchObject({
      stream: { type: 'saved_search', id: 'ss-1' },
    });

    const dashUrl = buildReaderUrl({
      stream: { type: 'dashboard' },
      articleId: 'art-99',
      view: 'list',
      filter: 'unread',
      sort: 'newest',
      q: '',
    });
    expect(dashUrl).toBe('/dashboard/article/art-99');
    expect(parseReaderUrl('/dashboard/article/art-99', '')).toMatchObject({
      stream: { type: 'dashboard' },
      articleId: 'art-99',
    });
  });

  it('treats root path as isRoot = true', () => {
    const parsed = parseReaderUrl('/', '');
    expect(parsed.isRoot).toBe(true);
    expect(parsed.stream).toEqual({ type: 'all' });
    expect(parsed.articleId).toBeNull();
  });

  it('recognizes /pricing and /admin routes with or without trailing slash', () => {
    expect(isPricingPath('/pricing')).toBe(true);
    expect(isPricingPath('/pricing/')).toBe(true);
    expect(isPricingPath('/all')).toBe(false);
    expect(isPricingPath('/')).toBe(false);

    expect(isAdminPath('/admin')).toBe(true);
    expect(isAdminPath('/admin/')).toBe(true);
    expect(isAdminPath('/admin/users')).toBe(true);
    expect(isAdminPath('/admin/audit/')).toBe(true);
    expect(isAdminPath('/administrator')).toBe(false);
    expect(isAdminPath('/pricing')).toBe(false);

    expect(parseAdminTab('/admin')).toBe('overview');
    expect(parseAdminTab('/admin/users')).toBe('users');
    expect(parseAdminTab('/admin/feeds/')).toBe('feeds');
    expect(parseAdminTab('/admin/telemetry')).toBe('telemetry');
    expect(parseAdminTab('/admin/costs')).toBe('costs');
    expect(parseAdminTab('/admin/config')).toBe('config');
    expect(parseAdminTab('/admin/support')).toBe('support');
    expect(parseAdminTab('/admin/audit')).toBe('audit');
    expect(parseAdminTab('/admin/unknown')).toBe('overview');

    expect(buildAdminUrl('overview')).toBe('/admin');
    expect(buildAdminUrl('users')).toBe('/admin/users');
    expect(buildAdminUrl('config')).toBe('/admin/config');
    expect(buildAdminUrl('support')).toBe('/admin/support');
    expect(buildAdminUrl('audit')).toBe('/admin/audit');

    expect(isHomePath('/')).toBe(true);
    expect(isHomePath('/home')).toBe(true);
    expect(isHomePath('/home/')).toBe(true);
    expect(isHomePath('/login')).toBe(false);

    expect(isDemoPath('/demo')).toBe(true);
    expect(isDemoPath('/demo/')).toBe(true);
    expect(isDemoPath('/demo/feed/1')).toBe(true);
    expect(isDemoPath('/demonstration')).toBe(false);

    expect(getAuthPathMode('/login')).toBe('login');
    expect(getAuthPathMode('/signin/')).toBe('login');
    expect(getAuthPathMode('/signup')).toBe('register');
    expect(getAuthPathMode('/register')).toBe('register');
    expect(getAuthPathMode('/forgot-password')).toBe('forgot');
    expect(getAuthPathMode('/reset-password/')).toBe('reset');
    expect(getAuthPathMode('/')).toBeNull();

    expect(getLegalPath('/privacy')).toBe('privacy');
    expect(getLegalPath('/privacy/')).toBe('privacy');
    expect(getLegalPath('/terms')).toBe('terms');
    expect(getLegalPath('/terms/')).toBe('terms');
    expect(getLegalPath('/all')).toBeNull();

    expect(isHelpPath('/help')).toBe(true);
    expect(isHelpPath('/help/')).toBe(true);
    expect(isHelpPath('/help/shortcuts')).toBe(true);
    expect(isHelpPath('/helper')).toBe(false);
    expect(parseHelpTopic('/help')).toBe('getting-started');
    expect(parseHelpTopic('/help/reading')).toBe('reading');
    expect(parseHelpTopic('/help/shortcuts/')).toBe('shortcuts');
    expect(parseHelpTopic('/help/unknown')).toBe('getting-started');
    expect(buildHelpUrl('getting-started')).toBe('/help');
    expect(buildHelpUrl('shortcuts')).toBe('/help/shortcuts');

    expect(isSettingsPath('/settings')).toBe(true);
    expect(isSettingsPath('/settings/account')).toBe(true);
    expect(isSettingsPath('/settings/feeds')).toBe(true);
    expect(isSettingsPath('/preferences/sync/')).toBe(true);
    expect(isSettingsPath('/settings-other')).toBe(false);
    expect(parseSettingsTab('/settings')).toBe('reading');
    expect(parseSettingsTab('/settings/feeds')).toBe('feeds');
    expect(parseSettingsTab('/settings/account')).toBe('account');
    expect(parseSettingsTab('/settings/plan')).toBe('plan');
    expect(parseSettingsTab('/settings/sync')).toBe('sync');
    expect(parseSettingsTab('/settings/data')).toBe('data');
    expect(parseSettingsTab('/preferences/account')).toBe('account');
    expect(parseSettingsTab('/settings/unknown')).toBe('reading');
    expect(buildSettingsUrl('reading')).toBe('/settings');
    expect(buildSettingsUrl('feeds')).toBe('/settings/feeds');
    expect(buildSettingsUrl('account')).toBe('/settings/account');

    expect(isDesignSystemPath('/design-system')).toBe(true);
    expect(isDesignSystemPath('/design-system/')).toBe(true);
    expect(isDesignSystemPath('/design-system/controls')).toBe(true);
    expect(isDesignSystemPath('/design-system-other')).toBe(false);
    expect(parseDesignSystemTab('/design-system')).toBe('tokens');
    expect(parseDesignSystemTab('/design-system/typography')).toBe('typography');
    expect(parseDesignSystemTab('/design-system/icons/')).toBe('icons');
    expect(parseDesignSystemTab('/design-system/controls')).toBe('controls');
    expect(parseDesignSystemTab('/design-system/components')).toBe('components');
    expect(parseDesignSystemTab('/design-system/layout')).toBe('layout');
    expect(parseDesignSystemTab('/design-system/unknown')).toBe('tokens');
    expect(buildDesignSystemUrl('tokens')).toBe('/design-system');
    expect(buildDesignSystemUrl('components')).toBe('/design-system/components');

    expect(isProfilePath('/u/ajma')).toBe(true);
    expect(isProfilePath('/u/@AjMa/')).toBe(true);
    expect(isProfilePath('/u')).toBe(false);
    expect(isProfilePath('/u/ajma/extra')).toBe(false);
    expect(parseProfileHandle('/u/AjMa')).toBe('ajma');
    expect(parseProfileHandle('/u/@ajma/')).toBe('ajma');
    expect(parseProfileHandle('/users/ajma')).toBeNull();
    expect(buildProfileUrl('@AjMa')).toBe('/u/ajma');
  });
});
