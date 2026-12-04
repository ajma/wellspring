import type { Env } from './env';

export interface PasswordResetEmailParams {
  to: string;
  username: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export interface SupportReplyEmailParams {
  to: string;
  subject: string;
  bodyText: string;
  ticketNumber: number;
  inReplyTo?: string | null;
  references?: string | null;
  fromEmail?: string;
}

export interface EmailSendResult {
  sent: boolean;
  devLogged?: boolean;
  messageId?: string;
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
 * Sends a transactional password reset email via the Cloudflare Email Service
 * Workers binding (`env.EMAIL`). Always supplies both HTML and plain-text bodies
 * for deliverability. In local development (`ALLOW_DEV_PLAN_SWITCH=true`) when
 * the binding is unavailable or unconfigured, logs the reset URL to the console
 * so the flow can be tested end-to-end without a verified domain.
 */
export async function sendPasswordResetEmail(
  env: Pick<Env, 'EMAIL' | 'EMAIL_FROM' | 'SUPPORT_EMAIL' | 'ALLOW_DEV_PLAN_SWITCH'>,
  params: PasswordResetEmailParams
): Promise<EmailSendResult> {
  const fromEmail = (env.EMAIL_FROM || 'noreply@wellspring.app').trim();
  const replyTo = (env.SUPPORT_EMAIL || 'support@wellspring.app').trim();
  const safeName = escapeHtml(params.username || 'there');
  const safeUrl = escapeHtml(params.resetUrl);

  const subject = 'Reset your Wellspring Reader password';
  const text = [
    `Hi ${params.username || 'there'},`,
    '',
    'We received a request to reset your Wellspring Reader password.',
    `Use this link within ${params.expiresInMinutes} minutes to choose a new password:`,
    '',
    params.resetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email — your password will stay unchanged.',
    '',
    '— Wellspring Reader',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.6;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;">
      <p style="margin:0 0 16px;font-size:15px;font-weight:600;color:#0f172a;">Wellspring Reader</p>
      <p style="margin:0 0 12px;font-size:14px;">Hi ${safeName},</p>
      <p style="margin:0 0 20px;font-size:14px;color:#334155;">
        We received a request to reset your password. Click the button below within ${params.expiresInMinutes} minutes to set a new password.
      </p>
      <p style="margin:0 0 22px;">
        <a href="${safeUrl}" style="display:inline-block;background:#0d9488;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">
          Reset password
        </a>
      </p>
      <p style="margin:0 0 8px;font-size:12px;color:#64748b;">
        Or paste this link into your browser:
      </p>
      <p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#0f766e;">
        ${safeUrl}
      </p>
      <p style="margin:0;font-size:12px;color:#64748b;">
        If you didn’t request this, you can safely ignore this email.
      </p>
    </div>
  </body>
</html>`;

  if (env.EMAIL && typeof env.EMAIL.send === 'function') {
    try {
      const res = await env.EMAIL.send({
        to: params.to,
        from: { email: fromEmail, name: 'Wellspring Reader' },
        replyTo,
        subject,
        html,
        text,
      });
      return { sent: true, messageId: res?.messageId };
    } catch (err) {
      if (env.ALLOW_DEV_PLAN_SWITCH === 'true') {
        console.warn('[Wellspring dev] EMAIL.send failed locally; logging reset link:', params.resetUrl, err);
        return { sent: false, devLogged: true };
      }
      console.error('Failed to send password reset email:', err);
      return { sent: false };
    }
  }

  if (env.ALLOW_DEV_PLAN_SWITCH === 'true') {
    console.info(`[Wellspring dev] Password reset link for ${params.to}: ${params.resetUrl}`);
    return { sent: false, devLogged: true };
  }

  console.warn('EMAIL binding is not configured; cannot send password reset email.');
  return { sent: false };
}

/**
 * Sends a threaded support reply via the Cloudflare Email Service Workers binding
 * (`env.EMAIL`), setting RFC 2822 `In-Reply-To` and `References` headers so recipient
 * email clients keep the conversation grouped in a single thread.
 */
export async function sendSupportReplyEmail(
  env: Pick<Env, 'EMAIL' | 'SUPPORT_EMAIL' | 'EMAIL_FROM' | 'ALLOW_DEV_PLAN_SWITCH'>,
  params: SupportReplyEmailParams
): Promise<EmailSendResult> {
  const supportEmail = (params.fromEmail || env.SUPPORT_EMAIL || env.EMAIL_FROM || 'support@wellspring.app').trim();
  const safeBodyHtml = escapeHtml(params.bodyText.trim()).replace(/\r?\n/g, '<br />');

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:20px;background:#ffffff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;line-height:1.6;">
    <div style="max-width:600px;">
      <p style="margin:0 0 18px;">${safeBodyHtml}</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
      <p style="margin:0;font-size:12px;color:#64748b;">
        Wellspring Reader Support · Ticket #${params.ticketNumber} · Reply directly to this email to continue the conversation.
      </p>
    </div>
  </body>
</html>`;

  const text = `${params.bodyText.trim()}\n\n---\nWellspring Reader Support · Ticket #${params.ticketNumber}\nReply directly to this email to continue the conversation.`;

  const headers: Record<string, string> = {};
  if (params.inReplyTo?.trim()) {
    headers['In-Reply-To'] = params.inReplyTo.trim();
  }
  if (params.references?.trim()) {
    headers['References'] = params.references.trim();
  } else if (params.inReplyTo?.trim()) {
    headers['References'] = params.inReplyTo.trim();
  }

  if (env.EMAIL && typeof env.EMAIL.send === 'function') {
    try {
      const res = await env.EMAIL.send({
        to: params.to,
        from: { email: supportEmail, name: 'Wellspring Reader Support' },
        replyTo: supportEmail,
        subject: params.subject,
        html,
        text,
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      });
      return { sent: true, messageId: res?.messageId };
    } catch (err) {
      if (env.ALLOW_DEV_PLAN_SWITCH === 'true') {
        console.warn('[Wellspring dev] Support reply EMAIL.send failed locally; logged reply:', {
          to: params.to,
          subject: params.subject,
          headers,
        }, err);
        return { sent: false, devLogged: true };
      }
      console.error('Failed to send support reply email:', err);
      return { sent: false };
    }
  }

  if (env.ALLOW_DEV_PLAN_SWITCH === 'true') {
    console.info('[Wellspring dev] Support reply email (not sent — local dev):', {
      to: params.to,
      from: supportEmail,
      subject: params.subject,
      headers,
      bodyText: params.bodyText,
    });
    return { sent: false, devLogged: true };
  }

  console.warn('EMAIL binding is not configured; cannot send support reply email.');
  return { sent: false };
}
