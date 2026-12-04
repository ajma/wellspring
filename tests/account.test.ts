import { describe, expect, it } from 'vitest';
import {
  validatePasswordChange,
  validateProfileUpdate,
  validatePublicProfileUpdate,
} from '../src/worker/routes/auth';

describe('account profile and password validation', () => {
  it('allows updating display name without current password when email is unchanged', () => {
    const res = validateProfileUpdate({
      currentEmail: 'alex@example.com',
      currentUsername: 'Alex',
      username: '  Alex Rivera  ',
      email: 'ALEX@example.com',
    });
    expect(res).toEqual({
      ok: true,
      username: 'Alex Rivera',
      email: 'alex@example.com',
      emailChanged: false,
    });
  });

  it('requires current password when changing email address', () => {
    const missing = validateProfileUpdate({
      currentEmail: 'alex@example.com',
      currentUsername: 'Alex',
      email: 'new@example.com',
    });
    expect(missing.ok).toBe(false);

    const present = validateProfileUpdate({
      currentEmail: 'alex@example.com',
      currentUsername: 'Alex',
      email: 'New@Example.com',
      currentPassword: 'secret-password',
    });
    expect(present).toEqual({
      ok: true,
      username: 'Alex',
      email: 'new@example.com',
      emailChanged: true,
    });
  });

  it('rejects invalid display names and emails', () => {
    expect(
      validateProfileUpdate({
        currentEmail: 'alex@example.com',
        currentUsername: 'Alex',
        username: 'A',
      }).ok
    ).toBe(false);

    expect(
      validateProfileUpdate({
        currentEmail: 'alex@example.com',
        currentUsername: 'Alex',
        email: 'not-an-email',
        currentPassword: 'secret-password',
      }).ok
    ).toBe(false);
  });

  it('validates password change rules', () => {
    expect(validatePasswordChange({ currentPassword: '', newPassword: 'newpassword123' }).ok).toBe(
      false
    );
    expect(validatePasswordChange({ currentPassword: 'oldpassword', newPassword: 'short' }).ok).toBe(
      false
    );
    expect(
      validatePasswordChange({ currentPassword: 'samepassword', newPassword: 'samepassword' }).ok
    ).toBe(false);
    expect(
      validatePasswordChange({ currentPassword: 'oldpassword1', newPassword: 'newpassword2' })
    ).toEqual({
      ok: true,
      currentPassword: 'oldpassword1',
      newPassword: 'newpassword2',
    });
  });

  it('normalizes and validates @handles, reserved words, bio length, and opt-in toggles', () => {
    const base = {
      handle: null,
      bio: null,
      profilePublic: true,
      profileShowBlogroll: false,
      profileShowStarred: false,
      profileShowStats: false,
    };

    expect(
      validatePublicProfileUpdate({
        handle: ' @AjMa ',
        bio: '  RSS enthusiast  ',
        profileShowBlogroll: true,
        current: base,
      })
    ).toEqual({
      ok: true,
      handle: 'ajma',
      bio: 'RSS enthusiast',
      profilePublic: true,
      profileShowBlogroll: true,
      profileShowStarred: false,
      profileShowStats: false,
    });

    // Rejects reserved handles
    expect(validatePublicProfileUpdate({ handle: 'admin', current: base }).ok).toBe(false);
    expect(validatePublicProfileUpdate({ handle: 'settings', current: base }).ok).toBe(false);
    // Rejects too short or invalid chars
    expect(validatePublicProfileUpdate({ handle: 'ab', current: base }).ok).toBe(false);
    expect(validatePublicProfileUpdate({ handle: '-bad', current: base }).ok).toBe(false);
    expect(validatePublicProfileUpdate({ handle: 'bad.name', current: base }).ok).toBe(false);
    // Allows clearing handle
    expect(validatePublicProfileUpdate({ handle: '', current: { ...base, handle: 'ajma' } })).toMatchObject({
      ok: true,
      handle: null,
    });
    // Rejects overly long bio
    expect(validatePublicProfileUpdate({ bio: 'x'.repeat(241), current: base }).ok).toBe(false);
  });
});
