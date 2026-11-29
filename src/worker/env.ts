import type { User } from '../shared/types';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
}

export interface AppVariables {
  user: User;
  sessionId: string;
}

export type AppContext = {
  Bindings: Env;
  Variables: AppVariables;
};
