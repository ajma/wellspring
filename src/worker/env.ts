import type { User } from '../shared/types';

export interface EmailSendBinding {
  send(message: {
    to: string | string[];
    from: string | { email: string; name?: string };
    replyTo?: string | { email: string; name?: string };
    subject: string;
    html?: string;
    text?: string;
    headers?: Record<string, string>;
  }): Promise<{ messageId?: string } | void>;
}

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: D1Database;
  ANALYTICS_DB: D1Database;
  OPS_DB: D1Database;
  CONTENT_BUCKET: R2Bucket;
  CACHE_KV: KVNamespace;
  EMAIL?: EmailSendBinding;
  RATE_LIMIT_AUTH?: RateLimitBinding;
  RATE_LIMIT_API?: RateLimitBinding;
  ASSETS?: Fetcher;
  ALLOW_DEV_PLAN_SWITCH?: string;
  ADMIN_EMAILS?: string;
  EMAIL_FROM?: string;
  SUPPORT_EMAIL?: string;
  SUPPORT_FORWARD_EMAIL?: string;
  NEWSLETTER_EMAIL_DOMAIN?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
}

export interface AppVariables {
  user: User;
  sessionId: string;
}

export type AppContext = {
  Bindings: Env;
  Variables: AppVariables;
};
