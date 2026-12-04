import { describe, expect, it } from 'vitest';
import {
  buildSidebarNavItems,
  sortSidebarFolders,
  sortSidebarSubscriptions,
} from '../src/client/components/Sidebar';
import type { Folder, SidebarSnapshot, Subscription } from '../src/shared/types';

function makeFolder(id: string, name: string, unreadCount: number, collapsed = false): Folder {
  return { id, name, icon: null, sortOrder: 0, collapsed, viewMode: null, unreadCount };
}

function makeSub(
  id: string,
  title: string,
  unreadCount: number,
  folderId: string | null = null
): Subscription {
  return {
    id: `sub-${id}`,
    feedId: id,
    folderId,
    title,
    customTitle: null,
    url: `https://${id}.example.com/rss.xml`,
    siteUrl: null,
    description: null,
    iconUrl: null,
    viewMode: null,
    sortOrder: 0,
    alwaysExtract: false,
    lastFetchedAt: null,
    lastError: null,
    unreadCount,
  };
}

describe('Sidebar feed & folder sorting', () => {
  it('sorts folders and feeds A-Z case-insensitively in alpha mode', () => {
    const folders = [makeFolder('f1', 'Tech', 10), makeFolder('f2', 'art', 2), makeFolder('f3', 'News', 50)];
    expect(sortSidebarFolders(folders, 'alpha').map((f) => f.name)).toEqual(['art', 'News', 'Tech']);

    const subs = [makeSub('s1', 'Verge', 20), makeSub('s2', 'ars', 1), makeSub('s3', 'TechCrunch', 5)];
    expect(sortSidebarSubscriptions(subs, 'alpha').map((s) => s.title)).toEqual([
      'ars',
      'TechCrunch',
      'Verge',
    ]);
  });

  it('sorts by unread count descending with A-Z tie-breaking in unread mode', () => {
    const subs = [
      makeSub('s1', 'Zeta', 5),
      makeSub('s2', 'Alpha', 5),
      makeSub('s3', 'TopNews', 42),
      makeSub('s4', 'Quiet', 0),
    ];
    expect(sortSidebarSubscriptions(subs, 'unread').map((s) => s.title)).toEqual([
      'TopNews',
      'Alpha',
      'Zeta',
      'Quiet',
    ]);
  });

  it('builds keyboard nav items matching both alpha and unread sort modes', () => {
    const snapshot: SidebarSnapshot = {
      folders: [makeFolder('f-tech', 'Tech', 12), makeFolder('f-comics', 'Comics', 30)],
      subscriptions: [
        makeSub('tc', 'TechCrunch', 2, 'f-tech'),
        makeSub('ars', 'Ars Technica', 10, 'f-tech'),
        makeSub('xkcd', 'xkcd', 30, 'f-comics'),
        makeSub('z-blog', 'Z Blog', 1, null),
        makeSub('a-blog', 'A Blog', 9, null),
      ],
      tags: [],
      savedSearches: [],
      counts: { allUnread: 52, starred: 0, readLater: 0, today: 0 },
    };

    const alphaKeys = buildSidebarNavItems(snapshot, 'all', { type: 'all' }, 'alpha').map((i) => i.key);
    expect(alphaKeys).toEqual([
      'dashboard',
      'all',
      'starred',
      'read_later',
      'folder:f-comics',
      'feed:xkcd',
      'folder:f-tech',
      'feed:ars',
      'feed:tc',
      'feed:a-blog',
      'feed:z-blog',
    ]);

    const unreadKeys = buildSidebarNavItems(snapshot, 'all', { type: 'all' }, 'unread').map((i) => i.key);
    expect(unreadKeys).toEqual([
      'dashboard',
      'all',
      'starred',
      'read_later',
      'folder:f-comics',
      'feed:xkcd',
      'folder:f-tech',
      'feed:ars',
      'feed:tc',
      'feed:a-blog',
      'feed:z-blog',
    ]);

    // Flip Tech unread > Comics unread and make TechCrunch > Ars to confirm unread sort reorders both folders & nested feeds
    snapshot.folders[0].unreadCount = 80;
    snapshot.subscriptions[0].unreadCount = 70;
    const reorderedKeys = buildSidebarNavItems(snapshot, 'all', { type: 'all' }, 'unread').map((i) => i.key);
    expect(reorderedKeys).toEqual([
      'dashboard',
      'all',
      'starred',
      'read_later',
      'folder:f-tech',
      'feed:tc',
      'feed:ars',
      'folder:f-comics',
      'feed:xkcd',
      'feed:a-blog',
      'feed:z-blog',
    ]);
  });
});
