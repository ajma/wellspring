import PostalMime from 'postal-mime';
import type { Env } from './env';
import { generateId } from './auth';

export interface InboundEmailLike {
  from: string;
  to: string;
  headers: Headers;
  raw: ReadableStream<Uint8Array>;
  rawSize?: number;
  forward?: (rcptTo: string, headers?: Headers) => Promise<void>;
  setReject?: (reason: string) => void;
}

export interface SupportAttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export interface IngestSupportEmailResult {
  ticketId: string;
  ticketNumber: number;
  messageId: string;
  isNewTicket: boolean;
  matchedUserId: string | null;
}

const MAX_BODY_TEXT_CHARS = 50_000;
const MAX_BODY_HTML_CHARS = 100_000;
const MAX_SUPPORT_RAW_EMAIL_BYTES = 5 * 1024 * 1024;
const SUBJECT_THREAD_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Strips leading Re:/Fwd:/Fw: prefixes and [Ticket #NNNN] / [#NNNN] tags
 * so reply subjects normalize consistently for fallback thread matching.
 */
export function normalizeSubjectForThreading(rawSubject: string): string {
  let s = (rawSubject || '').trim();
  // Repeatedly strip common reply/forward prefixes and ticket tags
  for (let i = 0; i < 6; i++) {
    const next = s
      .replace(/^(?:re|fwd?|aw|sv)\s*:\s*/i, '')
      .replace(/^\[(?:ticket\s*)?#\d+\]\s*/i, '')
      .trim();
    if (next === s) break;
    s = next;
  }
  return s.toLowerCase().replace(/\s+/g, ' ').slice(0, 200);
}

/**
 * Extracts a Wellspring ticket number like `[#1001]` or `[Ticket #1001]` from a subject.
 */
export function extractTicketNumberFromSubject(rawSubject: string): number | null {
  const match = (rawSubject || '').match(/\[(?:ticket\s*)?#(\d+)\]/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num > 0 ? num : null;
}

/**
 * Parses RFC 2822 Message-ID tokens (e.g. `<abc@mail.example.com>`) from
 * `In-Reply-To` and `References` headers in order.
 */
export function parseMessageIdList(...rawHeaders: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawHeaders) {
    if (!raw) continue;
    const matches = raw.match(/<[^>]+>/g);
    if (matches) {
      for (const m of matches) {
        const clean = m.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    } else {
      const trimmed = raw.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  return out;
}

/**
 * Formats an outbound reply subject cleanly as `Re: [#1001] Original subject`.
 */
export function buildReplySubject(originalSubject: string, ticketNumber: number): string {
  const clean = (originalSubject || 'Support request')
    .replace(/^(?:re\s*:\s*)+/i, '')
    .trim();
  const tag = `[#${ticketNumber}]`;
  const withTag = clean.includes(tag) ? clean : `${tag} ${clean}`;
  return `Re: ${withTag}`;
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildPreview(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length > 180 ? `${collapsed.slice(0, 177)}…` : collapsed;
}

function normalizeEmailAddress(raw: string | null | undefined): string {
  const str = (raw || '').trim();
  const angleMatch = str.match(/<([^>]+)>/);
  return (angleMatch ? angleMatch[1] : str).trim().toLowerCase();
}

/**
 * Ingests an inbound email from Cloudflare Email Routing (`email()` Worker handler),
 * parses raw MIME once with `postal-mime`, threads it into an existing or new ticket
 * in `wellspring-ops` (`OPS_DB`), links the sender to `wellspring-core` `users` if
 * registered, and optionally forwards a notification copy to `SUPPORT_FORWARD_EMAIL`.
 */
export async function ingestInboundEmail(
  env: Pick<Env, 'DB' | 'OPS_DB' | 'SUPPORT_FORWARD_EMAIL'>,
  message: InboundEmailLike,
  now = Date.now()
): Promise<IngestSupportEmailResult> {
  // Single-use stream: buffer once with a strict 5 MiB cap before parsing
  if (typeof message.rawSize === 'number' && message.rawSize > MAX_SUPPORT_RAW_EMAIL_BYTES) {
    message.setReject?.('Message exceeds maximum allowed size (5 MB)');
    throw new Error('Support email exceeds maximum allowed size (5 MB)');
  }
  const reader = message.raw.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_SUPPORT_RAW_EMAIL_BYTES) {
          await reader.cancel();
          message.setReject?.('Message exceeds maximum allowed size (5 MB)');
          throw new Error('Support email exceeds maximum allowed size (5 MB)');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const rawBuffer = combined.buffer;
  const parsed = await PostalMime.parse(rawBuffer);

  // Envelope MAIL FROM (`message.from`) is trustworthy; fall back to parsed From header if absent
  const senderEmail = normalizeEmailAddress(message.from || parsed.from?.address);
  const senderName = (parsed.from?.name || '').trim() || null;
  const recipientEmail = normalizeEmailAddress(message.to || 'support@wellspring.app');

  const rawSubject = (parsed.subject || message.headers.get('subject') || '(no subject)').trim();
  const normalizedSubject = normalizeSubjectForThreading(rawSubject);

  const rawBodyText = (parsed.text || '').trim();
  const rawBodyHtml = (parsed.html || '').trim() || null;
  const bodyText = (
    rawBodyText ||
    (rawBodyHtml ? stripHtmlToPlainText(rawBodyHtml) : '') ||
    '(empty message)'
  ).slice(0, MAX_BODY_TEXT_CHARS);
  const bodyHtml = rawBodyHtml ? rawBodyHtml.slice(0, MAX_BODY_HTML_CHARS) : null;

  const emailMessageId =
    (parsed.messageId || message.headers.get('message-id') || '').trim() || null;
  const inReplyTo =
    (parsed.inReplyTo || message.headers.get('in-reply-to') || '').trim() || null;
  const referencesHeader =
    (parsed.references || message.headers.get('references') || '').trim() || null;

  const attachments: SupportAttachmentMeta[] = (parsed.attachments || []).map((att) => ({
    filename: att.filename || 'attachment',
    mimeType: att.mimeType || 'application/octet-stream',
    size:
      typeof att.content === 'string'
        ? att.content.length
        : att.content instanceof ArrayBuffer
        ? att.content.byteLength
        : ArrayBuffer.isView(att.content)
        ? att.content.byteLength
        : 0,
  }));

  // Look up matching Wellspring user in wellspring-core by email
  let matchedUserId: string | null = null;
  if (senderEmail && env.DB) {
    try {
      const userRow = await env.DB.prepare('SELECT id FROM users WHERE LOWER(email) = ?')
        .bind(senderEmail)
        .first<{ id: string }>();
      matchedUserId = userRow?.id ?? null;
    } catch {
      // Non-fatal if core lookup fails
    }
  }

  // 1) Try matching an existing ticket by In-Reply-To / References Message-IDs
  let existingTicket: { id: string; ticket_number: number } | null = null;
  const refIds = parseMessageIdList(inReplyTo, referencesHeader);
  if (refIds.length > 0) {
    const placeholders = refIds.map(() => '?').join(', ');
    const msgMatch = await env.OPS_DB.prepare(
      `SELECT t.id, t.ticket_number
       FROM support_messages m
       JOIN support_tickets t ON t.id = m.ticket_id
       WHERE m.email_message_id IN (${placeholders})
       ORDER BY m.created_at DESC
       LIMIT 1`
    )
      .bind(...refIds)
      .first<{ id: string; ticket_number: number }>();
    if (msgMatch) existingTicket = msgMatch;
  }

  // 2) Try matching `[#1001]` ticket tag in subject from the same sender
  if (!existingTicket && senderEmail) {
    const subjectTicketNum = extractTicketNumberFromSubject(rawSubject);
    if (subjectTicketNum !== null) {
      const numMatch = await env.OPS_DB.prepare(
        `SELECT id, ticket_number FROM support_tickets
         WHERE ticket_number = ? AND sender_email = ?
         LIMIT 1`
      )
        .bind(subjectTicketNum, senderEmail)
        .first<{ id: string; ticket_number: number }>();
      if (numMatch) existingTicket = numMatch;
    }
  }

  // 3) Fallback: recent (30d) ticket with same sender + normalized subject
  if (!existingTicket && senderEmail && normalizedSubject) {
    const subjMatch = await env.OPS_DB.prepare(
      `SELECT id, ticket_number FROM support_tickets
       WHERE sender_email = ? AND normalized_subject = ? AND last_message_at >= ?
       ORDER BY last_message_at DESC
       LIMIT 1`
    )
      .bind(senderEmail, normalizedSubject, now - SUBJECT_THREAD_LOOKBACK_MS)
      .first<{ id: string; ticket_number: number }>();
    if (subjMatch) existingTicket = subjMatch;
  }

  const messageId = generateId();
  const preview = buildPreview(bodyText);
  let ticketId: string;
  let ticketNumber: number;
  let isNewTicket = false;

  if (existingTicket) {
    ticketId = existingTicket.id;
    ticketNumber = Number(existingTicket.ticket_number);
    await env.OPS_DB.batch([
      env.OPS_DB.prepare(
        `INSERT INTO support_messages
           (id, ticket_id, direction, sender_email, sender_name, recipient_email, subject,
            body_text, body_html, email_message_id, in_reply_to, references_header,
            attachments_json, delivery_status, created_at)
         VALUES (?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?)`
      ).bind(
        messageId,
        ticketId,
        senderEmail,
        senderName,
        recipientEmail,
        rawSubject,
        bodyText,
        bodyHtml,
        emailMessageId,
        inReplyTo,
        referencesHeader,
        JSON.stringify(attachments),
        now
      ),
      env.OPS_DB.prepare(
        `UPDATE support_tickets
         SET status = 'open',
             matched_user_id = COALESCE(matched_user_id, ?),
             sender_name = COALESCE(sender_name, ?),
             unread_count = unread_count + 1,
             message_count = message_count + 1,
             last_message_preview = ?,
             last_message_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).bind(matchedUserId, senderName, preview, now, now, ticketId),
    ]);
  } else {
    isNewTicket = true;
    ticketId = generateId();
    const maxRow = await env.OPS_DB.prepare(
      'SELECT COALESCE(MAX(ticket_number), 1000) AS max_num FROM support_tickets'
    ).first<{ max_num: number }>();
    ticketNumber = Number(maxRow?.max_num || 1000) + 1;

    await env.OPS_DB.batch([
      env.OPS_DB.prepare(
        `INSERT INTO support_tickets
           (id, ticket_number, sender_email, sender_name, recipient_email, subject, normalized_subject,
            status, source, matched_user_id, unread_count, message_count, last_message_preview,
            last_message_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', 'email', ?, 1, 1, ?, ?, ?, ?)`
      ).bind(
        ticketId,
        ticketNumber,
        senderEmail,
        senderName,
        recipientEmail,
        rawSubject,
        normalizedSubject,
        matchedUserId,
        preview,
        now,
        now,
        now
      ),
      env.OPS_DB.prepare(
        `INSERT INTO support_messages
           (id, ticket_id, direction, sender_email, sender_name, recipient_email, subject,
            body_text, body_html, email_message_id, in_reply_to, references_header,
            attachments_json, delivery_status, created_at)
         VALUES (?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?)`
      ).bind(
        messageId,
        ticketId,
        senderEmail,
        senderName,
        recipientEmail,
        rawSubject,
        bodyText,
        bodyHtml,
        emailMessageId,
        inReplyTo,
        referencesHeader,
        JSON.stringify(attachments),
        now
      ),
    ]);
  }

  // Optional notification forward to founder's verified personal address (non-fatal)
  const forwardTo = (env.SUPPORT_FORWARD_EMAIL || '').trim();
  if (forwardTo && typeof message.forward === 'function') {
    try {
      await message.forward(
        forwardTo,
        new Headers({
          'X-Wellspring-Ticket': `#${ticketNumber}`,
        })
      );
    } catch (err) {
      console.warn('Optional support forward failed (ticket still stored in OPS_DB):', err);
    }
  }

  return {
    ticketId,
    ticketNumber,
    messageId,
    isNewTicket,
    matchedUserId,
  };
}
