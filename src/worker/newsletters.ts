import PostalMime from 'postal-mime';
import type { Env } from './env';
import { generateId, sha256Hex } from './auth';
import { putArticleBody } from './content-store';
import { assertSafeFeedUrl } from './feeds-service';
import { applyRulesForFeedSubscribers } from './rules';
import { createSummary, decodeHtmlEntities, extractFirstImageUrl, sanitizeHtml } from './sanitize';
import { ingestInboundEmail, type InboundEmailLike, type IngestSupportEmailResult } from './support';
import { enforceRateLimit } from './security';
import {
  MAX_NEWSLETTER_EMAILS_PER_FEED_DAY,
  MAX_NEWSLETTER_EMAILS_PER_USER_DAY,
  getPlanLimits,
  getUtcDateKey,
  resolveEffectivePlan,
} from '../shared/types';

export const MAX_NEWSLETTER_EMAIL_BYTES = 5 * 1024 * 1024; // 5 MiB max raw MIME email size
export const MAX_NEWSLETTER_HTML_CHARS = 1_500_000;
const FUTURE_TIMESTAMP_SKEW_MS = 24 * 60 * 60 * 1000;
const BASE32_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export interface ParsedRecipient {
  email: string;
  localPart: string;
  baseLocalPart: string;
  domain: string;
}

export interface IngestNewsletterResult {
  matched: boolean;
  status?: 'ingested' | 'duplicate' | 'paused' | 'plan_inactive' | 'rate_limited' | 'rejected';
  inboxId?: string;
  feedId?: string;
  articleId?: string;
  title?: string;
  reason?: string;
}

export type RouteInboundEmailResult =
  | { route: 'support'; result: IngestSupportEmailResult }
  | { route: 'newsletter'; result: IngestNewsletterResult }
  | { route: 'rejected'; reason: string };

/**
 * Resolves the email domain used for dedicated Newsletter-to-RSS addresses.
 * Uses `NEWSLETTER_EMAIL_DOMAIN` when configured; otherwise falls back to the
 * domain of `EMAIL_FROM` or `SUPPORT_EMAIL` (defaulting to `wellspring.app`).
 */
export function getNewsletterEmailDomain(
  env: Pick<Env, 'NEWSLETTER_EMAIL_DOMAIN' | 'EMAIL_FROM' | 'SUPPORT_EMAIL'>
): string {
  const explicit = (env.NEWSLETTER_EMAIL_DOMAIN || '').trim().toLowerCase().replace(/^@+/, '');
  if (explicit && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(explicit)) {
    return explicit;
  }
  const fallbackAddr = (env.EMAIL_FROM || env.SUPPORT_EMAIL || 'support@wellspring.app').trim().toLowerCase();
  const atIdx = fallbackAddr.lastIndexOf('@');
  if (atIdx !== -1) {
    const derived = fallbackAddr.slice(atIdx + 1).replace(/>.*$/, '').trim();
    if (derived && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(derived)) {
      return derived;
    }
  }
  return 'wellspring.app';
}

export function buildNewsletterAddress(localPart: string, domain: string): string {
  return `${localPart.trim().toLowerCase()}@${domain.trim().toLowerCase()}`;
}

export function parseRecipientAddress(raw: string | null | undefined): ParsedRecipient {
  const str = (raw || '').trim();
  const angleMatch = str.match(/<([^>]+)>/);
  const email = (angleMatch ? angleMatch[1] : str).trim().toLowerCase();
  const atIdx = email.lastIndexOf('@');
  if (atIdx <= 0) {
    return { email, localPart: email, baseLocalPart: email.split('+')[0] || '', domain: '' };
  }
  const localPart = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  const plusIdx = localPart.indexOf('+');
  const baseLocalPart = plusIdx >= 0 ? localPart.slice(0, plusIdx) : localPart;
  return { email, localPart, baseLocalPart, domain };
}

function randomBase32(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += BASE32_ALPHABET[bytes[i] % BASE32_ALPHABET.length];
  }
  return out;
}

/**
 * Generates a human-recognizable, unguessable newsletter local-part:
 * e.g. `nl-stratechery-7k9m2x4p8q` (or `nl-7k9m2x4p8q2r` when label has no ASCII slug).
 */
export function generateNewsletterLocalPart(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18)
    .replace(/-+$/g, '');

  if (slug.length >= 2) {
    return `nl-${slug}-${randomBase32(10)}`;
  }
  return `nl-${randomBase32(12)}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips invisible email preheaders, MSO conditional blocks, zero-width spacer floods,
 * and 1x1 / ESP open-tracking pixels BEFORE generic HTML sanitization removes `style` attrs.
 */
export function stripNewsletterTrackingAndPreheaders(html: string): string {
  if (!html) return '';
  let out = html;

  // Remove Microsoft Outlook conditional comment blocks (<!--[if mso]>...<![endif]-->)
  out = out.replace(/<!--\[if[^\]]*\]>[\s\S]*?<!\[endif\]-->/gi, '');

  // Remove hidden email preheader elements (display:none, max-height:0, opacity:0, mso-hide:all, visibility:hidden)
  out = out.replace(
    /<(div|span|p)\b[^>]*\bstyle\s*=\s*(["'])[^"']*(?:display\s*:\s*none|max-height\s*:\s*0(?:px)?\b|opacity\s*:\s*0(?:\.0+)?\b|visibility\s*:\s*hidden|mso-hide\s*:\s*all)[^"']*\2[^>]*>[\s\S]*?<\/\1>/gi,
    ''
  );

  // Remove tracking pixel <img> tags (0x0 / 1x1 dimensions, hidden styles, or known ESP open trackers)
  out = out.replace(/<img\b[^>]*>/gi, (tag) => {
    const isTinyAttr =
      /\b(?:width|height)\s*=\s*["']?(?:0|1)(?:px)?["']?(?=[\s/>])/i.test(tag);
    const isHiddenStyle =
      /\bstyle\s*=\s*(["'])[^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\b|(?:width|height)\s*:\s*(?:0|1)px)[^"']*\1/i.test(
        tag
      );
    const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    const src = srcMatch ? decodeHtmlEntities(srcMatch[1]) : '';
    const isTrackerUrl =
      /(?:open\.substack\.com|list-manage\.com\/track\/open|mailchi\.mp\/track|sendgrid\.net\/wf\/open|mandrillapp\.com\/track\/open|clicks\.beehiiv\.com\/open|convertkit-mail\d?\.com\/o\/|awstrack\.me\/I0\/|sparkpostmail\.com\/q\/|customeriomail\.com\/e\/o\/|\/track\/open\b|\/pixel\.gif|\/spacer\.gif|beacon\.gif)/i.test(
        src
      );
    if (isTinyAttr || isHiddenStyle || isTrackerUrl) {
      return '';
    }
    return tag;
  });

  // Remove invisible zero-width spacer characters commonly stuffed into newsletter preheaders
  out = out
    .replace(/(?:&#847;|&#8199;|&#65279;|&zwnj;|&shy;|\u034f|\u200b|\u200c|\u200d|\ufeff)+/gi, '')
    .trim();

  return out;
}

/**
 * Converts plain-text newsletter emails into clean semantic HTML with auto-linked http(s) URLs.
 */
export function plainTextToNewsletterHtml(text: string): string {
  const normalized = (text || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';
  const paragraphs = normalized.split(/\n{2,}/);
  const urlRegex = /https?:\/\/[^\s<>"')]+/gi;

  return paragraphs
    .map((para) => {
      const trimmed = para.trim();
      if (!trimmed) return '';
      let html = '';
      let lastIndex = 0;
      let match: RegExpExecArray | null;
      urlRegex.lastIndex = 0;
      while ((match = urlRegex.exec(trimmed)) !== null) {
        html += escapeHtml(trimmed.slice(lastIndex, match.index));
        // Trim trailing punctuation like '.', ',', ';' that usually ends a sentence
        let url = match[0];
        let trailing = '';
        while (/[.,;:!?)]$/.test(url)) {
          trailing = url.slice(-1) + trailing;
          url = url.slice(0, -1);
        }
        try {
          const safe = assertSafeFeedUrl(url, false);
          html += `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>${escapeHtml(trailing)}`;
        } catch {
          html += escapeHtml(match[0]);
        }
        lastIndex = match.index + match[0].length;
      }
      html += escapeHtml(trimmed.slice(lastIndex));
      return `<p>${html.replace(/\n/g, '<br />')}</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

const WEB_VIEW_LINK_TEXT_RE =
  /\b(?:view|read|open)\s+(?:this\s+)?(?:email|post|issue|newsletter|article|story|edition)?\s*(?:in\s+(?:your\s+)?browser|on\s+(?:the\s+)?web|online)\b/i;

/**
 * Extracts a safe "View in browser" / "Read online" canonical URL from newsletter HTML if present.
 */
export function extractWebViewUrl(html: string): string | null {
  if (!html) return null;
  const anchorRegex = /<a\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = decodeHtmlEntities(match[2]).trim();
    const linkText = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!linkText || linkText.length > 90) continue;
    if (!WEB_VIEW_LINK_TEXT_RE.test(linkText)) continue;
    try {
      return assertSafeFeedUrl(rawHref, false);
    } catch {
      // Ignore unsafe/non-http URLs
    }
  }
  return null;
}

function normalizeSenderAddress(raw: string | null | undefined): string {
  return parseRecipientAddress(raw).email;
}

/**
 * Builds a realistic RFC 2822 multipart MIME email for testing a Newsletter Inbox end-to-end
 * through the exact same `PostalMime` → sanitizer → R2 → D1 → FTS5 → Rules pipeline.
 */
export function buildSampleNewsletterRawMime(params: {
  toAddress: string;
  inboxLabel: string;
  fromName?: string;
  fromEmail?: string;
  subject?: string;
  html?: string;
  text?: string;
  now?: number;
}): string {
  const now = params.now ?? Date.now();
  const dateHeader = new Date(now).toUTCString();
  const boundary = `wellspring-${generateId().replace(/-/g, '').slice(0, 16)}`;
  const msgId = `<sample-${generateId()}@wellspring.app>`;
  const fromName = (params.fromName || params.inboxLabel || 'Wellspring Digest').replace(/[\r\n"]/g, ' ').trim();
  const fromEmail = (params.fromEmail || 'digest@wellspring.app').replace(/[\r\n<>]/g, '').trim();
  const subject = (
    params.subject ||
    `Welcome to ${params.inboxLabel} — your newsletter feed is ready`
  )
    .replace(/[\r\n]+/g, ' ')
    .trim();

  const textBody =
    params.text ||
    [
      `Your dedicated newsletter address (${params.toAddress}) is live.`,
      '',
      'Use this address whenever you sign up for email newsletters on Substack, Ghost, Beehiiv, Buttondown, ConvertKit, or any mailing list.',
      '',
      'Every issue arrives cleanly in this feed with:',
      '- Open-tracking pixels and hidden preheader clutter stripped automatically',
      '- Full-text search, Smart Streams, Tags, Starred, Read Later, and Automation Rules',
      '- Sync across desktop, mobile offline cache, and third-party Fever API apps',
      '',
      'You can pause or rotate this address anytime from Settings > Newsletters.',
    ].join('\n');

  const htmlBody =
    params.html ||
    `<!doctype html>
<html>
  <body>
    <div style="display:none;max-height:0;opacity:0;">Hidden preview text that Wellspring strips automatically &zwnj;&nbsp;&zwnj;&nbsp;</div>
    <p>Your dedicated newsletter address <strong>${escapeHtml(params.toAddress)}</strong> is live and delivering straight into <strong>${escapeHtml(params.inboxLabel)}</strong>.</p>
    <p>Use this address whenever you subscribe to email newsletters on Substack, Ghost, Beehiiv, Buttondown, ConvertKit, or any mailing list — or set up an auto-forwarding filter from your personal email client.</p>
    <h3>What happens automatically</h3>
    <ul>
      <li><strong>Privacy first:</strong> Open-tracking pixels and invisible preheader padding are stripped before storage.</li>
      <li><strong>First-class RSS workflow:</strong> Organize into folders, apply automation Rules, search with Smart Streams, star, or save for Read Later.</li>
      <li><strong>Full control:</strong> Pause deliveries or rotate this address in one click from <em>Settings &rarr; Newsletters</em>.</li>
    </ul>
    <img src="https://list-manage.com/track/open.php?u=sample" width="1" height="1" alt="" />
  </body>
</html>`;

  return [
    `From: "${fromName}" <${fromEmail}>`,
    `To: <${params.toAddress}>`,
    `Subject: ${subject}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${msgId}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    '',
    textBody,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    '',
    htmlBody,
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<ArrayBuffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error(`Email exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB)`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined.buffer;
}

interface MatchedInboxRow {
  id: string;
  user_id: string;
  feed_id: string;
  local_part: string;
  label: string;
  paused: number;
  daily_count_date: string | null;
  daily_count: number;
  user_daily_count: number;
  plan: string;
  plan_status: string;
  plan_expires_at: number | null;
}

/**
 * Attempts to ingest an inbound email into a matching user's Newsletter-to-RSS inbox.
 * Enforces per-feed (15/day) and per-user (200/day) daily quotas atomically BEFORE
 * reading `message.raw`, parsing MIME, or writing to R2 to prevent email-flood DoS.
 * Returns `{ matched: false }` when the recipient local-part does not correspond to any inbox.
 */
export async function ingestNewsletterEmail(
  env: Pick<Env, 'DB' | 'CONTENT_BUCKET' | 'NEWSLETTER_EMAIL_DOMAIN' | 'EMAIL_FROM' | 'SUPPORT_EMAIL'>,
  message: InboundEmailLike,
  now = Date.now()
): Promise<IngestNewsletterResult> {
  const recipient = parseRecipientAddress(message.to);
  if (!recipient.baseLocalPart) {
    return { matched: false };
  }

  const todayKey = getUtcDateKey(now);
  const inbox = await env.DB.prepare(
    `SELECT ni.id, ni.user_id, ni.feed_id, ni.local_part, ni.label, ni.paused,
            ni.daily_count_date, ni.daily_count,
            COALESCE(
              (SELECT SUM(CASE WHEN ni2.daily_count_date = ? THEN ni2.daily_count ELSE 0 END)
               FROM newsletter_inboxes ni2
               WHERE ni2.user_id = ni.user_id),
              0
            ) AS user_daily_count,
            u.plan, u.plan_status, u.plan_expires_at
     FROM newsletter_inboxes ni
     JOIN users u ON u.id = ni.user_id
     WHERE LOWER(ni.local_part) = ?
     LIMIT 1`
  )
    .bind(todayKey, recipient.baseLocalPart)
    .first<MatchedInboxRow>();

  if (!inbox) {
    return { matched: false };
  }

  // Paused inboxes silently discard mail without SMTP hard-bounce so ESPs do not suppress the address
  if (Number(inbox.paused) === 1) {
    return {
      matched: true,
      status: 'paused',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
    };
  }

  // Verify the owner still has an active Pro entitlement (silently skip without hard-bouncing if downgraded)
  const effectivePlan = resolveEffectivePlan(inbox.plan, inbox.plan_status, inbox.plan_expires_at, now);
  if (!getPlanLimits(effectivePlan).allowNewsletters) {
    return {
      matched: true,
      status: 'plan_inactive',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
    };
  }

  // Enforce payload size limit upfront before claiming quota or buffering/parsing MIME
  if (typeof message.rawSize === 'number' && message.rawSize > MAX_NEWSLETTER_EMAIL_BYTES) {
    const reason = 'Message exceeds maximum allowed size (5 MB)';
    message.setReject?.(reason);
    return {
      matched: true,
      status: 'rejected',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
      reason,
    };
  }

  // Fast pre-MIME daily rate-limit checks (per-feed 15/day and per-account 200/day)
  const feedUsedToday = inbox.daily_count_date === todayKey ? Number(inbox.daily_count || 0) : 0;
  if (feedUsedToday >= MAX_NEWSLETTER_EMAILS_PER_FEED_DAY) {
    const reason = `Daily email limit (${MAX_NEWSLETTER_EMAILS_PER_FEED_DAY}/day) reached for this newsletter feed`;
    message.setReject?.(reason);
    return {
      matched: true,
      status: 'rate_limited',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
      reason,
    };
  }

  const userUsedToday = Number(inbox.user_daily_count || 0);
  if (userUsedToday >= MAX_NEWSLETTER_EMAILS_PER_USER_DAY) {
    const reason = `Daily newsletter email limit (${MAX_NEWSLETTER_EMAILS_PER_USER_DAY}/day) reached for this account`;
    message.setReject?.(reason);
    return {
      matched: true,
      status: 'rate_limited',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
      reason,
    };
  }

  // Atomic conditional daily-quota claim BEFORE reading message.raw or parsing MIME
  // (prevents concurrent bursts or duplicate Message-ID floods from burning CPU/R2)
  const claim = await env.DB.prepare(
    `UPDATE newsletter_inboxes
     SET daily_count_date = ?,
         daily_count = CASE WHEN daily_count_date = ? THEN daily_count + 1 ELSE 1 END,
         updated_at = ?
     WHERE id = ?
       AND (daily_count_date IS NULL OR daily_count_date != ? OR daily_count < ?)`
  )
    .bind(todayKey, todayKey, now, inbox.id, todayKey, MAX_NEWSLETTER_EMAILS_PER_FEED_DAY)
    .run();

  if ((claim.meta?.changes ?? 0) === 0) {
    const reason = `Daily email limit (${MAX_NEWSLETTER_EMAILS_PER_FEED_DAY}/day) reached for this newsletter feed`;
    message.setReject?.(reason);
    return {
      matched: true,
      status: 'rate_limited',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
      reason,
    };
  }

  let rawBuffer: ArrayBuffer;
  try {
    rawBuffer = await readStreamWithLimit(message.raw, MAX_NEWSLETTER_EMAIL_BYTES);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Message exceeds maximum allowed size (5 MB)';
    message.setReject?.(reason);
    return {
      matched: true,
      status: 'rejected',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
      reason,
    };
  }

  const parsed = await PostalMime.parse(rawBuffer);

  const senderEmail = normalizeSenderAddress(parsed.from?.address || message.from);
  const senderName = (parsed.from?.name || '').trim();
  const author = (senderName || senderEmail || null)?.slice(0, 160) ?? null;

  const rawSubject = (parsed.subject || message.headers.get('subject') || '').trim();
  const title = (rawSubject || '(No subject)').slice(0, 300);

  let publishedAt = now;
  if (parsed.date) {
    const parsedMs = Date.parse(parsed.date);
    if (Number.isFinite(parsedMs) && parsedMs > 0) {
      publishedAt = Math.min(parsedMs, now + FUTURE_TIMESTAMP_SKEW_MS);
    }
  }

  const rawHtml = (parsed.html || '').slice(0, MAX_NEWSLETTER_HTML_CHARS);
  const rawText = (parsed.text || '').slice(0, MAX_NEWSLETTER_HTML_CHARS);

  const webViewUrl = rawHtml ? extractWebViewUrl(rawHtml) : null;
  let contentHtml = '';
  if (rawHtml.trim()) {
    const cleaned = stripNewsletterTrackingAndPreheaders(rawHtml);
    contentHtml = sanitizeHtml(cleaned);
  } else if (rawText.trim()) {
    contentHtml = plainTextToNewsletterHtml(rawText);
  }
  if (!contentHtml.trim()) {
    contentHtml = '<p>(Empty email message)</p>';
  }

  const summary = createSummary(contentHtml || rawText || title, 280);
  const thumbnailUrl = extractFirstImageUrl(contentHtml);

  const headerMessageId = (parsed.messageId || message.headers.get('message-id') || '').trim();
  let guid: string;
  if (headerMessageId) {
    guid = `email:${headerMessageId.slice(0, 240)}`;
  } else {
    const fingerprint = await sha256Hex(
      `${senderEmail}|${title}|${Math.floor(publishedAt / 60_000)}|${(rawText || rawHtml).slice(0, 512)}`
    );
    guid = `email:sha256:${fingerprint}`;
  }

  // Check duplicate before writing R2 object
  const existing = await env.DB.prepare('SELECT id FROM articles WHERE feed_id = ? AND guid = ? LIMIT 1')
    .bind(inbox.feed_id, guid)
    .first<{ id: string }>();
  if (existing) {
    return {
      matched: true,
      status: 'duplicate',
      inboxId: inbox.id,
      feedId: inbox.feed_id,
      articleId: existing.id,
      title,
    };
  }

  const articleId = generateId();
  const articleUrl = webViewUrl || `newsletter://${inbox.id}/${articleId}`;

  const bodyMeta = await putArticleBody(env.CONTENT_BUCKET, articleId, {
    contentHtml,
    fullContentHtml: null,
  });

  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO articles
         (id, feed_id, guid, url, title, author, summary, thumbnail_url,
          has_content, has_full_content, content_bytes, published_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      articleId,
      inbox.feed_id,
      guid,
      articleUrl,
      title,
      author,
      summary,
      thumbnailUrl,
      bodyMeta.hasContent ? 1 : 0,
      bodyMeta.hasFullContent ? 1 : 0,
      bodyMeta.bytes,
      publishedAt,
      now
    ),
    env.DB.prepare(
      `UPDATE feeds
       SET last_fetched_at = ?,
           last_error = NULL,
           consecutive_errors = 0,
           last_article_at = CASE
             WHEN last_article_at IS NULL OR ? > last_article_at THEN ?
             ELSE last_article_at
           END
       WHERE id = ?`
    ).bind(now, publishedAt, publishedAt, inbox.feed_id),
    env.DB.prepare(
      `UPDATE newsletter_inboxes
       SET emails_received = emails_received + 1,
           last_email_at = ?,
           last_sender_email = COALESCE(NULLIF(?, ''), last_sender_email),
           updated_at = ?
       WHERE id = ?`
    ).bind(now, senderEmail, now, inbox.id),
  ]);

  // Run the reader's automation rules on the newly delivered newsletter issue
  await applyRulesForFeedSubscribers(env.DB, inbox.feed_id, [
    {
      id: articleId,
      feedId: inbox.feed_id,
      title,
      contentHtml,
      summary,
      author,
      url: articleUrl,
    },
  ]);

  return {
    matched: true,
    status: 'ingested',
    inboxId: inbox.id,
    feedId: inbox.feed_id,
    articleId,
    title,
  };
}

/**
 * Top-level inbound Cloudflare Email Routing dispatcher for Wellspring's Worker `email()` handler.
 * Strictly routes only `SUPPORT_EMAIL` to Support Inbox (`OPS_DB`) and known `newsletter_inboxes`
 * addresses to Newsletter-to-RSS feeds, rejecting all unknown catch-all addresses with SMTP 550.
 */
export async function routeInboundEmail(
  env: Pick<
    Env,
    | 'DB'
    | 'OPS_DB'
    | 'CONTENT_BUCKET'
    | 'CACHE_KV'
    | 'RATE_LIMIT_API'
    | 'SUPPORT_EMAIL'
    | 'SUPPORT_FORWARD_EMAIL'
    | 'EMAIL_FROM'
    | 'NEWSLETTER_EMAIL_DOMAIN'
  >,
  message: InboundEmailLike,
  now = Date.now()
): Promise<RouteInboundEmailResult> {
  const recipient = parseRecipientAddress(message.to);
  const supportRecipient = parseRecipientAddress(env.SUPPORT_EMAIL || 'support@wellspring.app');

  // 1. Explicit support address (including +subtags like support+billing@...) routes to Support Inbox
  const isSupportAddress =
    Boolean(recipient.baseLocalPart) &&
    recipient.baseLocalPart === supportRecipient.baseLocalPart &&
    recipient.domain === supportRecipient.domain;

  if (isSupportAddress) {
    if (typeof message.rawSize === 'number' && message.rawSize > MAX_NEWSLETTER_EMAIL_BYTES) {
      const reason = 'Message exceeds maximum allowed size (5 MB)';
      message.setReject?.(reason);
      return { route: 'rejected', reason };
    }
    const senderKey = normalizeSenderAddress(message.from) || 'unknown';
    const rl = await enforceRateLimit({
      scope: 'inbound:support',
      key: senderKey,
      maxRequests: 20,
      windowSec: 60 * 60,
      binding: env.RATE_LIMIT_API,
      kv: env.CACHE_KV,
    });
    if (!rl.allowed) {
      const reason = 'Too many support emails from this sender. Please try again later.';
      message.setReject?.(reason);
      return { route: 'rejected', reason };
    }
    const result = await ingestInboundEmail(env, message, now);
    return { route: 'support', result };
  }

  // 2. Match a dedicated Newsletter-to-RSS inbox address
  if (env.DB && recipient.baseLocalPart) {
    const newsletterResult = await ingestNewsletterEmail(env, message, now);
    if (newsletterResult.matched) {
      return { route: 'newsletter', result: newsletterResult };
    }
  }

  // 3. Reject every unknown recipient cleanly so catch-all spam never floods Support Inbox
  const reason = 'Unknown recipient address';
  message.setReject?.(reason);
  return { route: 'rejected', reason };
}
