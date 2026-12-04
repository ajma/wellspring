import type { FilterMode, SortOrder, StreamTarget, ViewMode } from '../../shared/types';

export interface ParsedReaderUrl {
  isRoot: boolean;
  stream: StreamTarget;
  articleId: string | null;
  view: ViewMode | null;
  filter: FilterMode | null;
  sort: SortOrder | null;
  q: string;
}

export type AdminTab = 'overview' | 'users' | 'feeds' | 'telemetry' | 'costs' | 'config' | 'support' | 'audit';
export type SettingsTab = 'reading' | 'feeds' | 'newsletters' | 'account' | 'plan' | 'sync' | 'data';
export type DesignSystemTab = 'tokens' | 'typography' | 'icons' | 'controls' | 'components' | 'layout';

const VALID_VIEWS = new Set<ViewMode>(['list', 'expanded', 'column', 'card', 'magazine']);
const VALID_FILTERS = new Set<FilterMode>(['unread', 'all']);
const VALID_SORTS = new Set<SortOrder>(['newest', 'oldest']);
const VALID_ADMIN_TABS = new Set<AdminTab>(['overview', 'users', 'feeds', 'telemetry', 'costs', 'config', 'support', 'audit']);
const VALID_SETTINGS_TABS = new Set<SettingsTab>([
  'reading',
  'feeds',
  'newsletters',
  'account',
  'plan',
  'sync',
  'data',
]);
const VALID_DESIGN_SYSTEM_TABS = new Set<DesignSystemTab>([
  'tokens',
  'typography',
  'icons',
  'controls',
  'components',
  'layout',
]);

export function isPricingPath(pathname: string): boolean {
  return (pathname.replace(/\/+$/, '') || '/') === '/pricing';
}

export function isSettingsPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return (
    clean === '/settings' ||
    clean.startsWith('/settings/') ||
    clean === '/preferences' ||
    clean.startsWith('/preferences/')
  );
}

export function parseSettingsTab(pathname: string): SettingsTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const prefix = clean.startsWith('/settings/')
    ? '/settings/'
    : clean.startsWith('/preferences/')
      ? '/preferences/'
      : null;
  if (!prefix) return 'reading';
  const seg = clean.slice(prefix.length).split('/')[0] as SettingsTab;
  return VALID_SETTINGS_TABS.has(seg) ? seg : 'reading';
}

export function buildSettingsUrl(tab: SettingsTab): string {
  return tab === 'reading' ? '/settings' : `/settings/${tab}`;
}

export function isDesignSystemPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/design-system' || clean.startsWith('/design-system/');
}

export function parseDesignSystemTab(pathname: string): DesignSystemTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (!clean.startsWith('/design-system/')) return 'tokens';
  const seg = clean.slice('/design-system/'.length).split('/')[0] as DesignSystemTab;
  return VALID_DESIGN_SYSTEM_TABS.has(seg) ? seg : 'tokens';
}

export function buildDesignSystemUrl(tab: DesignSystemTab): string {
  return tab === 'tokens' ? '/design-system' : `/design-system/${tab}`;
}

export function isProfilePath(pathname: string): boolean {
  return parseProfileHandle(pathname) !== null;
}

export function parseProfileHandle(pathname: string): string | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (!clean.startsWith('/u/')) return null;
  const rest = clean.slice('/u/'.length);
  if (!rest || rest.includes('/')) return null;
  const decoded = decodeURIComponent(rest).replace(/^@+/, '').trim().toLowerCase();
  return decoded || null;
}

export function buildProfileUrl(handle: string): string {
  const clean = handle.replace(/^@+/, '').trim().toLowerCase();
  return `/u/${encodeURIComponent(clean)}`;
}

export function isAdminPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/admin' || clean.startsWith('/admin/');
}

export function parseAdminTab(pathname: string): AdminTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (!clean.startsWith('/admin/')) return 'overview';
  const seg = clean.slice('/admin/'.length).split('/')[0] as AdminTab;
  return VALID_ADMIN_TABS.has(seg) ? seg : 'overview';
}

export function buildAdminUrl(tab: AdminTab): string {
  return tab === 'overview' ? '/admin' : `/admin/${tab}`;
}

export function isHomePath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/' || clean === '/home';
}

export function isDemoPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/demo' || clean.startsWith('/demo/');
}

export type AuthPathMode = 'login' | 'register' | 'forgot' | 'reset';
export type LegalDoc = 'privacy' | 'terms';
export type HelpTopic =
  | 'getting-started'
  | 'reading'
  | 'shortcuts'
  | 'organization'
  | 'sync'
  | 'account';

const VALID_HELP_TOPICS = new Set<HelpTopic>([
  'getting-started',
  'reading',
  'shortcuts',
  'organization',
  'sync',
  'account',
]);

export function getAuthPathMode(pathname: string): AuthPathMode | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login' || clean === '/signin') return 'login';
  if (clean === '/signup' || clean === '/register') return 'register';
  if (clean === '/forgot-password') return 'forgot';
  if (clean === '/reset-password') return 'reset';
  return null;
}

export function getLegalPath(pathname: string): LegalDoc | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/privacy') return 'privacy';
  if (clean === '/terms') return 'terms';
  return null;
}

export function isHelpPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/help' || clean.startsWith('/help/');
}

export function parseHelpTopic(pathname: string): HelpTopic {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (!clean.startsWith('/help/')) return 'getting-started';
  const seg = clean.slice('/help/'.length).split('/')[0] as HelpTopic;
  return VALID_HELP_TOPICS.has(seg) ? seg : 'getting-started';
}

export function buildHelpUrl(topic: HelpTopic): string {
  return topic === 'getting-started' ? '/help' : `/help/${topic}`;
}

export function parseReaderUrl(pathname: string, search: string): ParsedReaderUrl {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath === '/' ? [] : cleanPath.slice(1).split('/').map((s) => decodeURIComponent(s));

  let stream: StreamTarget = { type: 'all' };
  let articleId: string | null = null;
  const isRoot = segments.length === 0;

  if (segments.length > 0) {
    const first = segments[0];
    if (first === 'dashboard') {
      stream = { type: 'dashboard' };
      if (segments[1] === 'article' && segments[2]) {
        articleId = segments[2];
      }
    } else if (first === 'all') {
      stream = { type: 'all' };
      if (segments[1] === 'article' && segments[2]) {
        articleId = segments[2];
      }
    } else if (first === 'starred') {
      stream = { type: 'starred' };
      if (segments[1] === 'article' && segments[2]) {
        articleId = segments[2];
      }
    } else if (first === 'read-later') {
      stream = { type: 'read_later' };
      if (segments[1] === 'article' && segments[2]) {
        articleId = segments[2];
      }
    } else if ((first === 'folder' || first === 'feed' || first === 'tag') && segments[1]) {
      stream = { type: first, id: segments[1] };
      if (segments[2] === 'article' && segments[3]) {
        articleId = segments[3];
      }
    } else if (first === 'search' && segments[1]) {
      stream = { type: 'saved_search', id: segments[1] };
      if (segments[2] === 'article' && segments[3]) {
        articleId = segments[3];
      }
    }
  }

  const sp = new URLSearchParams(search);
  const rawView = sp.get('view') as ViewMode | null;
  const rawFilter = sp.get('filter') as FilterMode | null;
  const rawSort = sp.get('sort') as SortOrder | null;
  const q = sp.get('q') || '';

  return {
    isRoot,
    stream,
    articleId,
    view: rawView && VALID_VIEWS.has(rawView) ? rawView : null,
    filter: rawFilter && VALID_FILTERS.has(rawFilter) ? rawFilter : null,
    sort: rawSort && VALID_SORTS.has(rawSort) ? rawSort : null,
    q,
  };
}

export function buildReaderUrl(params: {
  stream: StreamTarget;
  articleId: string | null;
  view: ViewMode;
  filter: FilterMode;
  sort: SortOrder;
  q: string;
}): string {
  let path = '/all';
  switch (params.stream.type) {
    case 'dashboard':
      path = '/dashboard';
      break;
    case 'all':
      path = '/all';
      break;
    case 'starred':
      path = '/starred';
      break;
    case 'read_later':
      path = '/read-later';
      break;
    case 'folder':
      path = `/folder/${encodeURIComponent(params.stream.id)}`;
      break;
    case 'feed':
      path = `/feed/${encodeURIComponent(params.stream.id)}`;
      break;
    case 'tag':
      path = `/tag/${encodeURIComponent(params.stream.id)}`;
      break;
    case 'saved_search':
      path = `/search/${encodeURIComponent(params.stream.id)}`;
      break;
  }

  if (params.articleId) {
    path += `/article/${encodeURIComponent(params.articleId)}`;
  }

  const sp = new URLSearchParams();
  if (params.stream.type !== 'dashboard') {
    sp.set('view', params.view);
    if (params.stream.type !== 'starred' && params.stream.type !== 'read_later') {
      sp.set('filter', params.filter);
    }
    if (params.sort !== 'newest') {
      sp.set('sort', params.sort);
    }
    if (params.q.trim()) {
      sp.set('q', params.q.trim());
    }
  }

  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}
