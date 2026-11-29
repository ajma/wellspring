import { describe, expect, it } from 'vitest';
import { computeFeverApiKey, md5Hex } from '../src/worker/md5';

describe('Fever API MD5 & key derivation', () => {
  it('matches RFC 1321 test vectors', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('a')).toBe('0cc175b9c0f1b6a831c399e269772661');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0');
    expect(md5Hex('abcdefghijklmnopqrstuvwxyz')).toBe('c3fcd3d76192e4007dfb496cca67e13b');
    expect(
      md5Hex('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')
    ).toBe('d174ab98d277d9f5a5611c2c9f419d9f');
  });

  it('derives Fever api_key as md5(lowercaseEmail:password)', () => {
    const key = computeFeverApiKey('  Reader@Example.COM ', 'secret-pass-123');
    expect(key).toBe(md5Hex('reader@example.com:secret-pass-123'));
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it('handles UTF-8 characters consistently', () => {
    const key = computeFeverApiKey('user@example.com', 'café-🔑');
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(key).toBe(md5Hex('user@example.com:café-🔑'));
  });
});
