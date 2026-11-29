import { describe, expect, it } from 'vitest';
import { buildFtsQuery } from '../src/worker/search';

describe('buildFtsQuery', () => {
  it('converts space-separated terms into prefix-matched quoted FTS5 tokens', () => {
    expect(buildFtsQuery('cloudflare workers')).toBe('"cloudflare"* "workers"*');
  });

  it('preserves quoted phrases alongside unquoted prefix terms', () => {
    expect(buildFtsQuery('"durable objects" sqlite')).toBe('"durable objects" "sqlite"*');
  });

  it('safely quotes FTS5 operators and strips unsafe punctuation', () => {
    expect(buildFtsQuery('C++ OR NOT (next.js:v15) -foo*')).toBe(
      '"c"* "or"* "not"* "next"* "js"* "v15"* "foo"*'
    );
  });

  it('returns null for empty or punctuation-only input', () => {
    expect(buildFtsQuery('')).toBeNull();
    expect(buildFtsQuery('   --- !!! :::   ')).toBeNull();
  });

  it('deduplicates repeated terms and caps clause count', () => {
    expect(buildFtsQuery('Rust rust RUST')).toBe('"rust"*');
    const many = Array.from({ length: 20 }, (_, i) => `term${i}`).join(' ');
    expect(buildFtsQuery(many)?.split(' ').length).toBe(12);
  });
});
