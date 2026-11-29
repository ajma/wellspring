import { describe, expect, it } from 'vitest';
import { isEmailInAdminAllowlist } from '../src/worker/auth';

describe('isEmailInAdminAllowlist', () => {
  it('matches case-insensitively across comma-separated allowlists', () => {
    const allowlist = ' a@ajmas.com , Admin@Wellspring.App ';
    expect(isEmailInAdminAllowlist('A@AJMAS.COM', allowlist)).toBe(true);
    expect(isEmailInAdminAllowlist('admin@wellspring.app', allowlist)).toBe(true);
    expect(isEmailInAdminAllowlist('other@example.com', allowlist)).toBe(false);
  });

  it('returns false when allowlist is undefined or empty', () => {
    expect(isEmailInAdminAllowlist('a@ajmas.com', undefined)).toBe(false);
    expect(isEmailInAdminAllowlist('a@ajmas.com', '   ')).toBe(false);
  });
});
