import { Hono } from 'hono';
import type { AppContext } from '../env';
import { getSessionUser } from '../auth';
import { CACHE_KEYS, CACHE_TTLS, kvGetJson, kvPutJson } from '../cache';
import { proxyFeedIconUrl } from './favicon';
import type {
  PublicProfileFeed,
  PublicProfileStarredArticle,
  PublicUserProfile,
} from '../../shared/types';

export const profileRoutes = new Hono<AppContext>();

profileRoutes.get('/:handle', async (c) => {
  const rawHandle = (c.req.param('handle') || '').trim().replace(/^@+/, '').toLowerCase();
  if (!rawHandle || rawHandle.length > 32) {
    return c.json({ error: 'Profile not found' }, 404);
  }

  const session = await getSessionUser(c);
  const profileCacheKey = CACHE_KEYS.publicProfile(rawHandle);

  // Serve cached public profile for anonymous or non-owner requests when available
  const cachedProfile = await kvGetJson<PublicUserProfile & { ownerId?: string }>(
    c.env.CACHE_KV,
    profileCacheKey
  );
  if (cachedProfile && (!session || session.user.id !== cachedProfile.ownerId)) {
    const { ownerId: _ignored, ...publicProfile } = cachedProfile;
    return c.json({ profile: { ...publicProfile, isOwner: false, isPrivatePreview: false } });
  }

  const row = await c.env.DB.prepare(
    `SELECT id, username, handle, bio, profile_public, profile_show_blogroll, profile_show_starred, profile_show_stats, created_at
     FROM users
     WHERE handle = ?`
  )
    .bind(rawHandle)
    .first<{
      id: string;
      username: string;
      handle: string;
      bio: string | null;
      profile_public: number;
      profile_show_blogroll: number;
      profile_show_starred: number;
      profile_show_stats: number;
      created_at: number;
    }>();

  if (!row) {
    return c.json({ error: 'Profile not found' }, 404);
  }

  const isOwner = Boolean(session && session.user.id === row.id);
  const isPublic = row.profile_public !== 0;

  if (!isPublic && !isOwner) {
    return c.json({ error: 'Profile not found' }, 404);
  }

  let stats: PublicUserProfile['stats'] = null;
  if (row.profile_show_stats) {
    const countRow = await c.env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM subscriptions WHERE user_id = ?'
    )
      .bind(row.id)
      .first<{ cnt: number }>();
    stats = {
      memberSince: row.created_at,
      feedCount: Number(countRow?.cnt || 0),
    };
  }

  let blogroll: PublicProfileFeed[] | null = null;
  if (row.profile_show_blogroll) {
    const { results } = await c.env.DB.prepare(
      `SELECT f.id AS feed_id,
              COALESCE(s.custom_title, f.title) AS title,
              f.url,
              f.site_url,
              f.description,
              f.icon_url,
              fo.name AS folder_name
       FROM subscriptions s
       JOIN feeds f ON f.id = s.feed_id
       LEFT JOIN folders fo ON fo.id = s.folder_id
       WHERE s.user_id = ? AND COALESCE(f.kind, 'rss') = 'rss'
       ORDER BY COALESCE(fo.sort_order, 999999) ASC, LOWER(COALESCE(s.custom_title, f.title)) ASC
       LIMIT 250`
    )
      .bind(row.id)
      .all<{
        feed_id: string;
        title: string;
        url: string;
        site_url: string | null;
        description: string | null;
        icon_url: string | null;
        folder_name: string | null;
      }>();

    blogroll = (results ?? []).map((r) => ({
      feedId: r.feed_id,
      title: r.title,
      url: r.url,
      siteUrl: r.site_url,
      description: r.description,
      iconUrl: proxyFeedIconUrl(r.feed_id, r.icon_url),
      folderName: r.folder_name,
    }));
  }

  let starred: PublicProfileStarredArticle[] | null = null;
  if (row.profile_show_starred) {
    const { results } = await c.env.DB.prepare(
      `SELECT a.id, a.title, a.url, a.summary, a.published_at,
              f.id AS feed_id, f.title AS feed_title, f.icon_url AS feed_icon_url
       FROM user_articles ua
       JOIN articles a ON a.id = ua.article_id
       JOIN feeds f ON f.id = a.feed_id
       WHERE ua.user_id = ? AND ua.is_starred = 1 AND COALESCE(f.kind, 'rss') = 'rss'
       ORDER BY COALESCE(ua.starred_at, a.published_at) DESC
       LIMIT 30`
    )
      .bind(row.id)
      .all<{
        id: string;
        title: string;
        url: string;
        summary: string | null;
        published_at: number;
        feed_id: string;
        feed_title: string;
        feed_icon_url: string | null;
      }>();

    starred = (results ?? []).map((r) => ({
      id: r.id,
      title: r.title,
      url: r.url,
      summary: r.summary || '',
      feedTitle: r.feed_title,
      feedIconUrl: proxyFeedIconUrl(r.feed_id, r.feed_icon_url),
      publishedAt: r.published_at,
    }));
  }

  const profile: PublicUserProfile = {
    handle: row.handle,
    username: row.username,
    bio: row.bio,
    isOwner,
    isPrivatePreview: !isPublic && isOwner,
    stats,
    blogroll,
    starred,
  };

  if (isPublic) {
    await kvPutJson(
      c.env.CACHE_KV,
      profileCacheKey,
      { ...profile, isOwner: false, isPrivatePreview: false, ownerId: row.id },
      CACHE_TTLS.publicProfileSeconds
    );
  }

  return c.json({ profile });
});
