import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Inbox,
  Loader2,
  Mail,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  StickyNote,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  SupportInboxResponse,
  SupportTicketDetail,
  SupportTicketStatus,
  SupportTicketSummary,
} from '../../shared/admin';
import { api } from '../api';
import { formatRelativeTime } from '../utils/format';

interface AdminSupportPanelProps {
  refreshSignal: number;
  onCountsChange?: (counts: SupportInboxResponse['counts']) => void;
  onInspectUserEmail?: (email: string) => void;
  onToast: (message: string) => void;
}

function statusPillStyle(status: SupportTicketStatus): { bg: string; color: string; label: string } {
  if (status === 'open') {
    return { bg: 'var(--accent-subtle)', color: 'var(--accent)', label: 'Open' };
  }
  if (status === 'pending') {
    return { bg: 'rgba(217, 119, 6, 0.14)', color: 'var(--star)', label: 'Pending' };
  }
  return { bg: 'var(--bg-chrome)', color: 'var(--text-muted)', label: 'Closed' };
}

function formatDateShort(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatBytesShort(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export const AdminSupportPanel: React.FC<AdminSupportPanelProps> = ({
  refreshSignal,
  onCountsChange,
  onInspectUserEmail,
  onToast,
}) => {
  const [statusFilter, setStatusFilter] = useState<SupportTicketStatus | 'all'>('open');
  const [query, setQuery] = useState('');
  const [inbox, setInbox] = useState<SupportInboxResponse | null>(null);
  const [loadingList, setLoadingList] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportTicketDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply');
  const [replyDraft, setReplyDraft] = useState('');
  const [statusAfterReply, setStatusAfterReply] = useState<SupportTicketStatus>('pending');
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Simulate inbound email modal/drawer (for testing Email Routing intake & threading locally)
  const [showSimulate, setShowSimulate] = useState(false);
  const [simFromEmail, setSimFromEmail] = useState('');
  const [simFromName, setSimFromName] = useState('');
  const [simSubject, setSimSubject] = useState('');
  const [simBody, setSimBody] = useState('');
  const [simulating, setSimulating] = useState(false);

  const loadInbox = useCallback(
    async (filterStatus = statusFilter, search = query) => {
      setLoadingList(true);
      try {
        const res = await api.getAdminSupportTickets({
          status: filterStatus,
          q: search.trim() || undefined,
        });
        setInbox(res);
        onCountsChange?.(res.counts);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to load support inbox');
      } finally {
        setLoadingList(false);
      }
    },
    [statusFilter, query, onCountsChange, onToast]
  );

  const loadTicketDetail = useCallback(
    async (ticketId: string) => {
      setLoadingDetail(true);
      try {
        const res = await api.getAdminSupportTicket(ticketId);
        setDetail(res);
        // Clear unread indicator locally in list
        setInbox((prev) =>
          prev
            ? {
                ...prev,
                tickets: prev.tickets.map((t) =>
                  t.id === ticketId ? { ...t, unreadCount: 0 } : t
                ),
              }
            : prev
        );
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to load support thread');
      } finally {
        setLoadingDetail(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadInbox(statusFilter, query);
    }, 150);
    return () => window.clearTimeout(t);
  }, [statusFilter, query, refreshSignal, loadInbox]);

  useEffect(() => {
    if (!selectedId && inbox && inbox.tickets.length > 0) {
      const firstId = inbox.tickets[0].id;
      setSelectedId(firstId);
      void loadTicketDetail(firstId);
    }
  }, [inbox, selectedId, loadTicketDetail]);

  const handleSelectTicket = (ticket: SupportTicketSummary) => {
    setSelectedId(ticket.id);
    setReplyDraft('');
    void loadTicketDetail(ticket.id);
  };

  const handleSendComposer = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!detail || !replyDraft.trim() || sending) return;
    setSending(true);
    try {
      if (composerMode === 'reply') {
        const res = await api.replyAdminSupportTicket(detail.ticket.id, {
          bodyText: replyDraft.trim(),
          statusAfter: statusAfterReply,
        });
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                ticket: {
                  ...prev.ticket,
                  status: res.status,
                  messageCount: prev.ticket.messageCount + 1,
                  lastMessageAt: res.message.createdAt,
                },
                messages: [...prev.messages, res.message],
              }
            : prev
        );
        setReplyDraft('');
        onToast(
          res.delivered
            ? `Reply sent to ${detail.ticket.senderEmail}`
            : res.devLogged
            ? 'Reply saved (logged locally — EMAIL binding sends in production)'
            : 'Reply saved to thread (email delivery failed — check Worker logs)'
        );
        void loadInbox(statusFilter, query);
      } else {
        const res = await api.addAdminSupportNote(detail.ticket.id, replyDraft.trim());
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                messages: [...prev.messages, res.message],
              }
            : prev
        );
        setReplyDraft('');
        onToast('Internal note added');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit message');
    } finally {
      setSending(false);
    }
  };

  const handleStatusChange = async (nextStatus: SupportTicketStatus) => {
    if (!detail || updatingStatus || detail.ticket.status === nextStatus) return;
    setUpdatingStatus(true);
    try {
      await api.updateAdminSupportTicket(detail.ticket.id, nextStatus);
      setDetail((prev) =>
        prev ? { ...prev, ticket: { ...prev.ticket, status: nextStatus } } : prev
      );
      onToast(`Ticket #${detail.ticket.ticketNumber} marked ${nextStatus}`);
      void loadInbox(statusFilter, query);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update ticket status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSimulateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (simulating) return;
    setSimulating(true);
    try {
      const res = await api.simulateAdminSupportInbound({
        fromEmail: simFromEmail.trim(),
        fromName: simFromName.trim() || undefined,
        subject: simSubject.trim(),
        bodyText: simBody.trim(),
      });
      setShowSimulate(false);
      setSimFromEmail('');
      setSimFromName('');
      setSimSubject('');
      setSimBody('');
      setStatusFilter('open');
      setSelectedId(res.ticketId);
      onToast(
        res.isNewTicket
          ? `Simulated inbound email → Ticket #${res.ticketNumber}`
          : `Threaded reply into Ticket #${res.ticketNumber}`
      );
      await loadInbox('open', query);
      await loadTicketDetail(res.ticketId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to simulate inbound email');
    } finally {
      setSimulating(false);
    }
  };

  const counts = inbox?.counts ?? { open: 0, pending: 0, closed: 0, unread: 0 };
  const supportEmail = inbox?.supportEmail || 'support@wellspring.app';
  const tickets = inbox?.tickets ?? [];

  return (
    <div className="space-y-4">
      {/* Header & filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Support Inbox</h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Inbound emails to <span className="font-mono">{supportEmail}</span> via Cloudflare Email Routing · Replies send via Email Service with full threading.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 p-0.5 rounded-md border text-xs"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            {(
              [
                { id: 'open', label: 'Open', count: counts.open },
                { id: 'pending', label: 'Pending', count: counts.pending },
                { id: 'closed', label: 'Closed', count: counts.closed },
                { id: 'all', label: 'All', count: counts.open + counts.pending + counts.closed },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setStatusFilter(opt.id);
                  setSelectedId(null);
                  setDetail(null);
                }}
                className="px-2.5 py-1 rounded font-medium cursor-pointer inline-flex items-center gap-1.5"
                style={{
                  backgroundColor: statusFilter === opt.id ? 'var(--bg-canvas)' : 'transparent',
                  color: statusFilter === opt.id ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <span>{opt.label}</span>
                <span className="text-[10.5px] opacity-80 tabular-nums">{opt.count}</span>
              </button>
            ))}
          </div>

          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs w-full sm:w-64"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search #ticket, email, subject…"
              className="flex-1 bg-transparent outline-none min-w-0"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>

          <button
            type="button"
            onClick={() => setShowSimulate((v) => !v)}
            className="touch-action-btn px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{
              backgroundColor: showSimulate ? 'var(--accent-subtle)' : 'var(--bg-surface)',
              borderColor: showSimulate ? 'var(--accent)' : 'var(--border-strong)',
              color: showSimulate ? 'var(--accent)' : 'var(--text-primary)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Test inbound</span>
          </button>
        </div>
      </div>

      {/* Inline Test Inbound Email Simulator */}
      {showSimulate && (
        <form
          onSubmit={handleSimulateInbound}
          className="rounded-xl border p-4 space-y-3 text-xs"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>Simulate inbound email to {supportEmail}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowSimulate(false)}
              className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="email"
              required
              value={simFromEmail}
              onChange={(e) => setSimFromEmail(e.target.value)}
              placeholder="Sender email (e.g. user@example.com)"
              className="px-2.5 py-1.5 rounded-md border outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type="text"
              value={simFromName}
              onChange={(e) => setSimFromName(e.target.value)}
              placeholder="Sender name (optional)"
              className="px-2.5 py-1.5 rounded-md border outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type="text"
              required
              value={simSubject}
              onChange={(e) => setSimSubject(e.target.value)}
              placeholder="Subject (include [#1001] to test threading)"
              className="px-2.5 py-1.5 rounded-md border outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <textarea
            required
            rows={2}
            value={simBody}
            onChange={(e) => setSimBody(e.target.value)}
            placeholder="Message body…"
            className="w-full px-2.5 py-1.5 rounded-md border outline-none resize-y"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Runs a raw RFC 2822 email through the exact <span className="font-mono">postal-mime</span> intake pipeline.
            </span>
            <button
              type="submit"
              disabled={simulating}
              className="touch-action-btn px-3 py-1.5 rounded-md text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {simulating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Ingest email</span>
            </button>
          </div>
        </form>
      )}

      {/* Split-Pane Inbox (Left: Ticket List | Right: Thread + Reply Composer) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Ticket List */}
        <div
          className="xl:col-span-4 rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          <div
            className="px-4 py-2.5 border-b flex items-center justify-between text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
          >
            <span>Conversations ({tickets.length})</span>
            {counts.unread > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums"
                style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
              >
                {counts.unread} unread
              </span>
            )}
          </div>

          {loadingList && tickets.length === 0 ? (
            <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
              Loading tickets…
            </div>
          ) : tickets.length === 0 ? (
            <div className="py-12 px-5 text-center space-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Inbox className="w-6 h-6 mx-auto opacity-50" />
              <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                No {statusFilter === 'all' ? '' : statusFilter} tickets
              </div>
              <p className="text-[11px] leading-relaxed">
                Emails routed to <span className="font-mono">{supportEmail}</span> will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y max-h-[72vh] overflow-y-auto" style={{ borderColor: 'var(--border)' }}>
              {tickets.map((t) => {
                const active = selectedId === t.id;
                const pill = statusPillStyle(t.status);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTicket(t)}
                    className="w-full text-left px-4 py-3 transition-colors cursor-pointer block"
                    style={{
                      backgroundColor: active ? 'var(--bg-active-row)' : 'transparent',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {t.unreadCount > 0 && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: 'var(--accent)' }}
                          />
                        )}
                        <span className="font-mono font-semibold" style={{ color: 'var(--text-muted)' }}>
                          #{t.ticketNumber}
                        </span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                          style={{ backgroundColor: pill.bg, color: pill.color }}
                        >
                          {pill.label}
                        </span>
                      </div>
                      <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                        {formatRelativeTime(t.lastMessageAt)}
                      </span>
                    </div>

                    <div
                      className={`mt-1 text-xs truncate ${t.unreadCount > 0 ? 'font-semibold' : 'font-medium'}`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {t.subject}
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      <span className="truncate">
                        {t.senderName ? `${t.senderName} <${t.senderEmail}>` : t.senderEmail}
                      </span>
                      <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {t.messageCount} msg{t.messageCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    {t.lastMessagePreview && (
                      <div
                        className="mt-1 text-[11px] line-clamp-2 leading-snug"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {t.lastMessagePreview}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Thread & Reply Composer */}
        <div
          className="xl:col-span-8 rounded-xl border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          {loadingDetail && !detail ? (
            <div className="py-20 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading conversation…</span>
            </div>
          ) : !detail ? (
            <div className="p-8 sm:p-10 space-y-4 text-xs">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                >
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Cloudflare Email Support Intake Ready</h3>
                  <p style={{ color: 'var(--text-muted)' }}>
                    Select a conversation on the left or route live emails to this Worker.
                  </p>
                </div>
              </div>
              <div
                className="rounded-lg border p-4 space-y-2 leading-relaxed"
                style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Cloudflare Dashboard Setup (once deployed):
                </div>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>
                    Enable <strong>Email Routing</strong> and create a routing rule sending{' '}
                    <code className="font-mono">{supportEmail}</code> → Worker <code className="font-mono">wellspring</code>.
                  </li>
                  <li>
                    Enable <strong>Email Sending</strong> on your domain so replies sent from this tab deliver with SPF/DKIM and RFC 2822 threading headers.
                  </li>
                  <li>
                    Optional: set <code className="font-mono">SUPPORT_FORWARD_EMAIL</code> in Worker vars to also forward inbound alerts to your personal inbox.
                  </li>
                </ol>
              </div>
            </div>
          ) : (
            <div className="flex flex-col">
              {/* Ticket Header */}
              <div
                className="px-5 py-4 border-b space-y-3"
                style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-mono text-xs font-semibold px-1.5 py-0.5 rounded"
                        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
                      >
                        #{detail.ticket.ticketNumber}
                      </span>
                      <h3 className="text-sm sm:text-base font-semibold tracking-tight">
                        {detail.ticket.subject}
                      </h3>
                    </div>
                    <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                      From{' '}
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {detail.ticket.senderName
                          ? `${detail.ticket.senderName} <${detail.ticket.senderEmail}>`
                          : detail.ticket.senderEmail}
                      </span>{' '}
                      → <span className="font-mono">{detail.ticket.recipientEmail}</span> · Opened{' '}
                      {formatDateShort(detail.ticket.createdAt)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label="Ticket status"
                      disabled={updatingStatus}
                      value={detail.ticket.status}
                      onChange={(e) => void handleStatusChange(e.target.value as SupportTicketStatus)}
                      className="px-2.5 py-1.5 rounded-md border text-xs font-medium outline-none cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="open">Status: Open</option>
                      <option value="pending">Status: Pending</option>
                      <option value="closed">Status: Closed</option>
                    </select>
                  </div>
                </div>

                {/* Matched Wellspring Account Strip */}
                {detail.matchedUser ? (
                  <div
                    className="rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <UserIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        <span>{detail.matchedUser.username}</span>
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold uppercase"
                        style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
                      >
                        {detail.matchedUser.plan}
                        {detail.matchedUser.discountPercent > 0
                          ? ` (${detail.matchedUser.discountPercent}% off)`
                          : ''}
                      </span>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {detail.matchedUser.feedsCount} feeds
                      </span>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        Last login:{' '}
                        {detail.matchedUser.lastLoginAt
                          ? formatRelativeTime(detail.matchedUser.lastLoginAt)
                          : 'Never'}
                      </span>
                    </div>
                    {onInspectUserEmail && (
                      <button
                        type="button"
                        onClick={() => onInspectUserEmail(detail.matchedUser!.email)}
                        className="text-[11px] font-medium hover:underline cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        View in Users →
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    No matching Wellspring account found for {detail.ticket.senderEmail}.
                  </div>
                )}
              </div>

              {/* Conversation Thread */}
              <div className="p-5 space-y-3.5 max-h-[48vh] overflow-y-auto">
                {detail.messages.map((msg) => {
                  const isInbound = msg.direction === 'inbound';
                  const isNote = msg.direction === 'note';
                  return (
                    <div
                      key={msg.id}
                      className="rounded-xl border p-4 space-y-2 text-xs"
                      style={{
                        backgroundColor: isNote
                          ? 'rgba(217, 119, 6, 0.06)'
                          : isInbound
                          ? 'var(--bg-canvas)'
                          : 'color-mix(in srgb, var(--accent) 5%, var(--bg-canvas))',
                        borderColor: isNote
                          ? 'rgba(217, 119, 6, 0.35)'
                          : isInbound
                          ? 'var(--border)'
                          : 'color-mix(in srgb, var(--accent) 30%, var(--border))',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {msg.senderName || msg.senderEmail}
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1"
                            style={{
                              backgroundColor: isNote
                                ? 'rgba(217, 119, 6, 0.14)'
                                : isInbound
                                ? 'var(--bg-chrome)'
                                : 'var(--accent-subtle)',
                              color: isNote
                                ? 'var(--star)'
                                : isInbound
                                ? 'var(--text-secondary)'
                                : 'var(--accent)',
                            }}
                          >
                            {isNote ? (
                              <>
                                <StickyNote className="w-3 h-3" />
                                <span>Internal note — not emailed</span>
                              </>
                            ) : isInbound ? (
                              <>
                                <Mail className="w-3 h-3" />
                                <span>Inbound email</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>
                                  {msg.deliveryStatus === 'sent'
                                    ? 'Reply sent'
                                    : msg.deliveryStatus === 'dev_logged'
                                    ? 'Reply logged (dev)'
                                    : 'Reply saved'}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                        <span
                          className="tabular-nums inline-flex items-center gap-1"
                          style={{ color: 'var(--text-muted)' }}
                          title={new Date(msg.createdAt).toLocaleString()}
                        >
                          <Clock className="w-3 h-3" />
                          <span>{formatRelativeTime(msg.createdAt)}</span>
                        </span>
                      </div>

                      <div
                        className="whitespace-pre-wrap break-words leading-relaxed text-[13px]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {msg.bodyText}
                      </div>

                      {msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {msg.attachments.map((att, idx) => (
                            <span
                              key={`${att.filename}-${idx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px]"
                              style={{
                                backgroundColor: 'var(--bg-chrome)',
                                borderColor: 'var(--border)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <Paperclip className="w-3 h-3" />
                              <span>{att.filename}</span>
                              <span style={{ color: 'var(--text-muted)' }}>
                                ({formatBytesShort(att.size)})
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Reply / Internal Note Composer */}
              <form
                onSubmit={handleSendComposer}
                className="p-4 border-t space-y-3"
                style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div
                    className="inline-flex p-0.5 rounded-md border"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setComposerMode('reply')}
                      className="px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        backgroundColor: composerMode === 'reply' ? 'var(--accent-subtle)' : 'transparent',
                        color: composerMode === 'reply' ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Reply via email</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode('note')}
                      className="px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        backgroundColor: composerMode === 'note' ? 'rgba(217, 119, 6, 0.14)' : 'transparent',
                        color: composerMode === 'note' ? 'var(--star)' : 'var(--text-muted)',
                      }}
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      <span>Internal note</span>
                    </button>
                  </div>

                  {composerMode === 'reply' ? (
                    <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      To: <span className="font-mono">{detail.ticket.senderEmail}</span> · From:{' '}
                      <span className="font-mono">{supportEmail}</span>
                    </span>
                  ) : (
                    <span className="text-[11px]" style={{ color: 'var(--star)' }}>
                      Visible only to admins — never emailed to the user
                    </span>
                  )}
                </div>

                <textarea
                  rows={4}
                  value={replyDraft}
                  disabled={sending}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && replyDraft.trim()) {
                      e.preventDefault();
                      void handleSendComposer();
                    }
                  }}
                  placeholder={
                    composerMode === 'reply'
                      ? `Write your email reply to ${detail.ticket.senderEmail}… (Ctrl/Cmd+Enter to send)`
                      : 'Add an internal note for admins… (Ctrl/Cmd+Enter to save)'
                  }
                  className="w-full rounded-lg border px-3 py-2 text-xs sm:text-sm outline-none resize-y"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {composerMode === 'reply' ? (
                    <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span>After sending:</span>
                      <select
                        value={statusAfterReply}
                        onChange={(e) => setStatusAfterReply(e.target.value as SupportTicketStatus)}
                        className="px-2 py-1 rounded border text-xs outline-none cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <option value="pending">Set status to Pending</option>
                        <option value="open">Keep status Open</option>
                        <option value="closed">Close ticket</option>
                      </select>
                    </label>
                  ) : (
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Logged to the Audit Trail
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={sending || !replyDraft.trim()}
                    className="touch-action-btn px-4 py-2 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: composerMode === 'reply' ? 'var(--accent)' : 'var(--star)',
                    }}
                  >
                    {sending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : composerMode === 'reply' ? (
                      <Send className="w-3.5 h-3.5" />
                    ) : (
                      <StickyNote className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {sending
                        ? composerMode === 'reply'
                          ? 'Sending…'
                          : 'Saving…'
                        : composerMode === 'reply'
                        ? 'Send email reply'
                        : 'Save internal note'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
