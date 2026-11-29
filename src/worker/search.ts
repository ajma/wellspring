/**
 * Converts free-form user search text into a safe SQLite FTS5 MATCH expression.
 *
 * - Supports quoted phrases ("exact phrase")
 * - Applies prefix matching ("term"*) for unquoted terms
 * - Safely quotes all terms so FTS5 operators (OR, NOT, NEAR, *, :, ^, -, etc.)
 *   never trigger syntax errors
 * - Returns null if no searchable alphanumeric tokens exist
 */
export function buildFtsQuery(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  const clauses: string[] = [];
  const seen = new Set<string>();

  // Extract quoted phrases first, then remaining text
  const phraseRegex = /"([^"]+)"/g;
  let remaining = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = phraseRegex.exec(input)) !== null) {
    remaining += ` ${input.slice(lastIndex, match.index)}`;
    lastIndex = phraseRegex.lastIndex;

    const phraseTokens = match[1].match(/[\p{L}\p{N}]+/gu);
    if (phraseTokens && phraseTokens.length > 0) {
      const phrase = `"${phraseTokens.join(' ')}"`;
      if (!seen.has(phrase)) {
        seen.add(phrase);
        clauses.push(phrase);
      }
    }
  }
  remaining += ` ${input.slice(lastIndex)}`;

  const tokens = remaining.match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const token of tokens) {
    const normalized = token.toLowerCase();
    const clause = `"${normalized}"*`;
    if (!seen.has(clause)) {
      seen.add(clause);
      clauses.push(clause);
    }
    if (clauses.length >= 12) break;
  }

  return clauses.length > 0 ? clauses.join(' ') : null;
}
