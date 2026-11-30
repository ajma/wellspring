import type { User } from '../shared/types';

export interface Env {
  DB: D1Database;
  ANALYTICS_DB: D1Database;
  ASSETS?: Fetcher;
  ALLOW_DEV_PLAN_SWITCH?: string;
  ADMIN_EMAILS?: string;
}

export interface AppVariables {
  user: User;
  sessionId: string;
}

export type AppContext = {
  Bindings: Env;
  Variables: AppVariables;
};
