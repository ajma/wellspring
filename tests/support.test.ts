import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../src/worker/auth';
import { adminRoutes } from '../src/worker/routes/admin';
import {
  buildReplySubject,
  extractTicketNumberFromSubject,
  ingestInboundEmail,
  normalizeSubjectForThreading,
  parseMessageIdList,
} from '../src/worker/support';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import type { EmailSendBinding, Env } from '../src/worker/env';

interface TicketRow {
  id: string;
  ticket_number: number;
  sender_email: string;
  sender_name: string | null;
  recipient_email: string;
  subject: string;
  normalized_subject: string;
  status: string;
  source: string;
  matched_user_id: string | null;
  unread_count: number;
  message_count: number;
  last_message_preview: string | null;
  last_message_at: number;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  id: string;
  ticket_id: string;
  direction: string;
  sender_email: string;
  sender_name: string | null;
  recipient_email: string | null;
  subject: string | null;
  body_text: string;
  body_html: string | null;
  email_message_id: string | null;
  in_reply_to: string | null;
  references_header: string | null;
  attachments_json: string;
  delivery_status: string | null;
  created_at: number;
}

function makeRawEmailStream(raw: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(raw);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function createSupportHarness() {
  const adminToken = 'support-admin-tok';
  const adminTokenHash = await sha256Hex(adminToken);

  const tickets = new Map<string, TicketRow>();
  const messages: MessageRow[] = [];
  const auditLogs: Array<{ action: string; target_type: string; target_id: string | null; summary: string }> = [];
  const sentEmails: Array<Parameters<EmailSendBinding['send']>[0]> = [];

  const coreDb = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM sessions s') && sql.includes('JOIN users u')) {
            if (String(binds[0]) !== adminTokenHash) return null;
            return {
              session_id: adminTokenHash,
              expires_at: Date.now() + 3_600_000,
              id: 'admin-1',
              email: 'admin@wellspring.app',
              username: 'Founder',
              handle: null,
              bio: null,
              profile_public: 1,
              profile_show_blogroll: 0,
              profile_show_starred: 0,
              profile_show_stats: 0,
              is_admin: 1,
              plan: 'pro',
              plan_status: 'active',
              plan_expires_at: null,
              preferences_json: JSON.stringify(DEFAULT_PREFERENCES),
              last_active_at: Date.now(),
              created_at: Date.now() - 86_400_000,
            };
          }
          if (sql.includes('FROM users WHERE LOWER(email) = ?')) {
            return String(binds[0]) === 'reader@example.com' ? { id: 'u-reader-1' } : null;
          }
          if (sql.includes('FROM users u') && sql.includes('WHERE u.id = ? OR LOWER(u.email) = ?')) {
            if (String(binds[0]) === 'u-reader-1' || String(binds[1]) === 'reader@example.com') {
              return {
                id: 'u-reader-1',
                email: 'reader@example.com',
                username: 'Jane Reader',
                plan: 'plus',
                plan_status: 'active',
                discount_percent: 0,
                last_login_at: Date.now() - 120_000,
                created_at: Date.now() - 86_400_000 * 10,
                feeds_count: 42,
              };
            }
            return null;
          }
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          return { success: true, meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  } as unknown as D1Database;

  const opsDb = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (sql.includes('COALESCE(MAX(ticket_number), 1000)')) {
            let max = 1000;
            for (const t of tickets.values()) {
              if (t.ticket_number > max) max = t.ticket_number;
            }
            return { max_num: max };
          }
          if (sql.includes('FROM support_messages m') && sql.includes('WHERE m.email_message_id IN')) {
            const set = new Set(binds.map(String));
            const match = [...messages]
              .reverse()
              .find((m) => m.email_message_id && set.has(m.email_message_id));
            if (!match) return null;
            const t = tickets.get(match.ticket_id);
            return t ? { id: t.id, ticket_number: t.ticket_number } : null;
          }
          if (sql.includes('FROM support_tickets') && sql.includes('WHERE ticket_number = ? AND sender_email = ?')) {
            const num = Number(binds[0]);
            const email = String(binds[1]);
            for (const t of tickets.values()) {
              if (t.ticket_number === num && t.sender_email === email) {
                return { id: t.id, ticket_number: t.ticket_number };
              }
            }
            return null;
          }
          if (sql.includes('FROM support_tickets') && sql.includes('WHERE sender_email = ? AND normalized_subject = ?')) {
            const email = String(binds[0]);
            const subj = String(binds[1]);
            const cutoff = Number(binds[2]);
            for (const t of tickets.values()) {
              if (t.sender_email === email && t.normalized_subject === subj && t.last_message_at >= cutoff) {
                return { id: t.id, ticket_number: t.ticket_number };
              }
            }
            return null;
          }
          if (sql.includes('FROM support_tickets') && sql.includes('WHERE id = ?')) {
            return tickets.get(String(binds[0])) ?? null;
          }
          if (sql.includes('AS open_count') && sql.includes('FROM support_tickets')) {
            const all = Array.from(tickets.values());
            return {
              open_count: all.filter((t) => t.status === 'open').length,
              pending_count: all.filter((t) => t.status === 'pending').length,
              closed_count: all.filter((t) => t.status === 'closed').length,
              unread_count: all.filter((t) => t.unread_count > 0).length,
            };
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM support_messages') && sql.includes('WHERE ticket_id = ?')) {
            const tid = String(binds[0]);
            let filtered = messages.filter((m) => m.ticket_id === tid);
            if (sql.includes("direction IN ('inbound', 'outbound')")) {
              filtered = filtered.filter(
                (m) => (m.direction === 'inbound' || m.direction === 'outbound') && m.email_message_id !== null
              );
            }
            return { results: filtered };
          }
          if (sql.includes('FROM support_tickets')) {
            let list = Array.from(tickets.values()).sort((a, b) => b.last_message_at - a.last_message_at);
            if (sql.includes('WHERE status = ?')) {
              list = list.filter((t) => t.status === String(binds[0]));
            }
            return { results: list };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO support_tickets')) {
            const [
              id,
              ticket_number,
              sender_email,
              sender_name,
              recipient_email,
              subject,
              normalized_subject,
              matched_user_id,
              last_message_preview,
              last_message_at,
              created_at,
              updated_at,
            ] = binds;
            tickets.set(String(id), {
              id: String(id),
              ticket_number: Number(ticket_number),
              sender_email: String(sender_email),
              sender_name: sender_name ? String(sender_name) : null,
              recipient_email: String(recipient_email),
              subject: String(subject),
              normalized_subject: String(normalized_subject),
              status: 'open',
              source: 'email',
              matched_user_id: matched_user_id ? String(matched_user_id) : null,
              unread_count: 1,
              message_count: 1,
              last_message_preview: last_message_preview ? String(last_message_preview) : null,
              last_message_at: Number(last_message_at),
              created_at: Number(created_at),
              updated_at: Number(updated_at),
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO support_messages')) {
            if (sql.includes("'inbound'")) {
              const [
                id,
                ticket_id,
                sender_email,
                sender_name,
                recipient_email,
                subject,
                body_text,
                body_html,
                email_message_id,
                in_reply_to,
                references_header,
                attachments_json,
                created_at,
              ] = binds;
              messages.push({
                id: String(id),
                ticket_id: String(ticket_id),
                direction: 'inbound',
                sender_email: String(sender_email),
                sender_name: sender_name ? String(sender_name) : null,
                recipient_email: recipient_email ? String(recipient_email) : null,
                subject: subject ? String(subject) : null,
                body_text: String(body_text),
                body_html: body_html ? String(body_html) : null,
                email_message_id: email_message_id ? String(email_message_id) : null,
                in_reply_to: in_reply_to ? String(in_reply_to) : null,
                references_header: references_header ? String(references_header) : null,
                attachments_json: String(attachments_json),
                delivery_status: 'received',
                created_at: Number(created_at),
              });
            } else if (sql.includes("'outbound'")) {
              const [
                id,
                ticket_id,
                sender_email,
                sender_name,
                recipient_email,
                subject,
                body_text,
                email_message_id,
                in_reply_to,
                references_header,
                delivery_status,
                created_at,
              ] = binds;
              messages.push({
                id: String(id),
                ticket_id: String(ticket_id),
                direction: 'outbound',
                sender_email: String(sender_email),
                sender_name: sender_name ? String(sender_name) : null,
                recipient_email: recipient_email ? String(recipient_email) : null,
                subject: subject ? String(subject) : null,
                body_text: String(body_text),
                body_html: null,
                email_message_id: email_message_id ? String(email_message_id) : null,
                in_reply_to: in_reply_to ? String(in_reply_to) : null,
                references_header: references_header ? String(references_header) : null,
                attachments_json: '[]',
                delivery_status: delivery_status ? String(delivery_status) : null,
                created_at: Number(created_at),
              });
            } else if (sql.includes("'note'")) {
              const [id, ticket_id, sender_email, sender_name, body_text, created_at] = binds;
              messages.push({
                id: String(id),
                ticket_id: String(ticket_id),
                direction: 'note',
                sender_email: String(sender_email),
                sender_name: sender_name ? String(sender_name) : null,
                recipient_email: null,
                subject: null,
                body_text: String(body_text),
                body_html: null,
                email_message_id: null,
                in_reply_to: null,
                references_header: null,
                attachments_json: '[]',
                delivery_status: 'internal',
                created_at: Number(created_at),
              });
            }
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE support_tickets') && sql.includes('unread_count = unread_count + 1')) {
            const [matchedUserId, senderName, preview, lastAt, updatedAt, id] = binds;
            const t = tickets.get(String(id));
            if (t) {
              t.status = 'open';
              t.matched_user_id = t.matched_user_id ?? (matchedUserId ? String(matchedUserId) : null);
              t.sender_name = t.sender_name ?? (senderName ? String(senderName) : null);
              t.unread_count += 1;
              t.message_count += 1;
              t.last_message_preview = String(preview);
              t.last_message_at = Number(lastAt);
              t.updated_at = Number(updatedAt);
            }
            return { success: true, meta: { changes: t ? 1 : 0 } };
          }
          if (sql.startsWith('UPDATE support_tickets') && sql.includes('SET unread_count = 0 WHERE id = ?')) {
            const t = tickets.get(String(binds[0]));
            if (t) t.unread_count = 0;
            return { success: true, meta: { changes: t ? 1 : 0 } };
          }
          if (sql.startsWith('UPDATE support_tickets') && sql.includes('SET status = ?,') && sql.includes('unread_count = 0')) {
            const [status, preview, lastAt, updatedAt, id] = binds;
            const t = tickets.get(String(id));
            if (t) {
              t.status = String(status);
              t.unread_count = 0;
              t.message_count += 1;
              t.last_message_preview = String(preview);
              t.last_message_at = Number(lastAt);
              t.updated_at = Number(updatedAt);
            }
            return { success: true, meta: { changes: t ? 1 : 0 } };
          }
          if (sql.startsWith('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?')) {
            const [status, updatedAt, id] = binds;
            const t = tickets.get(String(id));
            if (t) {
              t.status = String(status);
              t.updated_at = Number(updatedAt);
            }
            return { success: true, meta: { changes: t ? 1 : 0 } };
          }
          if (sql.startsWith('INSERT INTO admin_audit_logs')) {
            auditLogs.push({
              action: String(binds[3]),
              target_type: String(binds[4]),
              target_id: binds[5] ? String(binds[5]) : null,
              summary: String(binds[7]),
            });
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
      return stmt;
    },
    async batch(stmts: Array<{ run(): Promise<unknown> }>) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  } as unknown as D1Database;

  const emailBinding: EmailSendBinding = {
    async send(msg) {
      sentEmails.push(msg);
      return { messageId: `<cf-out-${sentEmails.length}@wellspring.app>` };
    },
  };

  const env: Env = {
    DB: coreDb,
    OPS_DB: opsDb,
    ANALYTICS_DB: {} as D1Database,
    CONTENT_BUCKET: {} as R2Bucket,
    CACHE_KV: {} as KVNamespace,
    EMAIL: emailBinding,
    SUPPORT_EMAIL: 'support@wellspring.app',
    SUPPORT_FORWARD_EMAIL: 'founder@personal.example',
  };

  return { env, adminToken, tickets, messages, auditLogs, sentEmails };
}

describe('Support email threading utilities', () => {
  it('normalizes reply/forward subjects, extracts ticket numbers, and formats reply subjects', () => {
    expect(normalizeSubjectForThreading('Re: Fwd: [#1001] OPML import issue')).toBe('opml import issue');
    expect(extractTicketNumberFromSubject('Re: [Ticket #1042] Billing question')).toBe(1042);
    expect(extractTicketNumberFromSubject('Plain subject')).toBeNull();
    expect(parseMessageIdList('<a@x.com>', '<a@x.com> <b@y.com>')).toEqual(['<a@x.com>', '<b@y.com>']);
    expect(buildReplySubject('OPML import issue', 1001)).toBe('Re: [#1001] OPML import issue');
    expect(buildReplySubject('Re: [#1001] OPML import issue', 1001)).toBe('Re: [#1001] OPML import issue');
  });
});

describe('Cloudflare Email Routing intake + Admin two-way reply workflow', () => {
  it('ingests an inbound email, links the registered user, sends a threaded reply, and threads the customer follow-up back into the same ticket', async () => {
    const h = await createSupportHarness();
    const forwardSpy = vi.fn(async () => {});

    // 1. Customer emails support@wellspring.app
    const rawInitial = [
      'From: Jane Reader <reader@example.com>',
      'To: support@wellspring.app',
      'Subject: Need help importing OPML',
      'Message-ID: <cust-msg-1@mail.example.com>',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Hi! My OPML file has 120 feeds and I had a question.',
    ].join('\r\n');

    const first = await ingestInboundEmail(h.env, {
      from: 'reader@example.com',
      to: 'support@wellspring.app',
      headers: new Headers({
        subject: 'Need help importing OPML',
        'message-id': '<cust-msg-1@mail.example.com>',
      }),
      raw: makeRawEmailStream(rawInitial),
      forward: forwardSpy,
    });

    expect(first.isNewTicket).toBe(true);
    expect(first.ticketNumber).toBe(1001);
    expect(first.matchedUserId).toBe('u-reader-1');
    expect(forwardSpy).toHaveBeenCalledTimes(1);

    // 2. Admin opens ticket detail -> clears unread badge and includes matched user context
    const detailRes = await adminRoutes.request(
      `/support/${first.ticketId}`,
      { headers: { Cookie: `wellspring_session=${h.adminToken}` } },
      h.env
    );
    expect(detailRes.status).toBe(200);
    const detailData = (await detailRes.json()) as {
      ticket: { unreadCount: number; ticketNumber: number };
      messages: Array<{ direction: string; bodyText: string }>;
      matchedUser: { username: string; plan: string; feedsCount: number } | null;
    };
    expect(detailData.ticket.unreadCount).toBe(0);
    expect(detailData.matchedUser).toMatchObject({ username: 'Jane Reader', plan: 'plus', feedsCount: 42 });
    expect(detailData.messages).toHaveLength(1);

    // 3. Admin adds a private internal note (must NOT send an email)
    const noteRes = await adminRoutes.request(
      `/support/${first.ticketId}/notes`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `wellspring_session=${h.adminToken}`,
        },
        body: JSON.stringify({ bodyText: 'Checked her account — Plus plan supports 250 feeds.' }),
      },
      h.env
    );
    expect(noteRes.status).toBe(201);
    expect(h.sentEmails).toHaveLength(0);

    // 4. Admin sends an email reply -> calls env.EMAIL.send() with RFC 2822 threading headers
    const replyRes = await adminRoutes.request(
      `/support/${first.ticketId}/reply`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `wellspring_session=${h.adminToken}`,
        },
        body: JSON.stringify({
          bodyText: 'Hi Jane, Plus supports up to 250 feeds — go to Settings → Data to upload your OPML.',
          statusAfter: 'pending',
        }),
      },
      h.env
    );
    expect(replyRes.status).toBe(201);
    expect(h.sentEmails).toHaveLength(1);
    expect(h.sentEmails[0].to).toBe('reader@example.com');
    expect(h.sentEmails[0].subject).toBe('Re: [#1001] Need help importing OPML');
    expect(h.sentEmails[0].headers?.['In-Reply-To']).toBe('<cust-msg-1@mail.example.com>');
    expect(h.sentEmails[0].headers?.References).toContain('<cust-msg-1@mail.example.com>');
    expect(h.tickets.get(first.ticketId)?.status).toBe('pending');
    expect(h.auditLogs.some((a) => a.action === 'support.replied')).toBe(true);

    // 5. Customer replies to the outbound email -> threads into #1001 and reopens ticket!
    const rawFollowUp = [
      'From: Jane Reader <reader@example.com>',
      'To: support@wellspring.app',
      'Subject: Re: [#1001] Need help importing OPML',
      'Message-ID: <cust-msg-2@mail.example.com>',
      'In-Reply-To: <cf-out-1@wellspring.app>',
      'References: <cust-msg-1@mail.example.com> <cf-out-1@wellspring.app>',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'That worked immediately, thank you!',
    ].join('\r\n');

    const followUp = await ingestInboundEmail(h.env, {
      from: 'reader@example.com',
      to: 'support@wellspring.app',
      headers: new Headers({
        subject: 'Re: [#1001] Need help importing OPML',
        'message-id': '<cust-msg-2@mail.example.com>',
        'in-reply-to': '<cf-out-1@wellspring.app>',
      }),
      raw: makeRawEmailStream(rawFollowUp),
    });

    expect(followUp.isNewTicket).toBe(false);
    expect(followUp.ticketId).toBe(first.ticketId);
    expect(followUp.ticketNumber).toBe(1001);
    expect(h.tickets.get(first.ticketId)?.status).toBe('open');
    expect(h.tickets.get(first.ticketId)?.unread_count).toBe(1);
    expect(h.messages.filter((m) => m.ticket_id === first.ticketId)).toHaveLength(4); // inbound + note + outbound + inbound
  });
});
