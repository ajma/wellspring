export interface EmojiEntry {
  unicode: string;
  label: string;
  group: number;
  searchText: string;
}

export interface EmojiCategory {
  id: number;
  label: string;
  shortLabel: string;
  emojis: EmojiEntry[];
}

export const EMOJI_CATEGORY_META: ReadonlyArray<{ id: number; label: string; shortLabel: string }> = [
  { id: 0, label: 'Smileys & Emotion', shortLabel: 'Smileys' },
  { id: 1, label: 'People & Body', shortLabel: 'People' },
  { id: 3, label: 'Animals & Nature', shortLabel: 'Nature' },
  { id: 4, label: 'Food & Drink', shortLabel: 'Food' },
  { id: 5, label: 'Travel & Places', shortLabel: 'Travel' },
  { id: 6, label: 'Activities', shortLabel: 'Activities' },
  { id: 7, label: 'Objects', shortLabel: 'Objects' },
  { id: 8, label: 'Symbols', shortLabel: 'Symbols' },
  { id: 9, label: 'Flags', shortLabel: 'Flags' },
];

interface CompactEmojiRecord {
  hexcode?: string;
  unicode: string;
  label: string;
  group?: number;
  order?: number;
  tags?: string[];
}

// Recent Unicode emoji releases probed against the host OS color-emoji font so
// unreleased or unshipped glyphs never render as tofu/missing-glyph boxes.
const RECENT_UNICODE_VERSIONS: ReadonlyArray<{
  probe: string;
  defaultSupported: boolean;
  hexcodes: readonly string[];
}> = [
  {
    probe: '\u{1FAE9}', // Unicode 16.0: face with bags under eyes
    defaultSupported: true,
    hexcodes: ['1FAE9', '1FAC6', '1FABE', '1FADC', '1FA89', '1FA8F', '1FADF', '1F1E8-1F1F6'],
  },
  {
    probe: '\u{1FAEA}', // Unicode 17.0: distorted face
    defaultSupported: true,
    hexcodes: ['1FAEA', '1FAEF', '1FAC8', '1F9D1-200D-1FA70', '1FACD', '1F6D8', '1FA8A', '1FA8E'],
  },
  {
    probe: '\u{1FAEB}', // Unicode 18.0 draft: cracking face
    defaultSupported: false,
    hexcodes: ['1FAEB', '1FAF9', '1FAFA', '1FACC', '1FADD', '1F6D9', '1FA8B', '1FA8C', '1FA8D'],
  },
];

function supportsColorEmoji(emoji: string): boolean | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.textBaseline = 'top';
    ctx.font = '18px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.fillText(emoji, 0, 0);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0) {
        if (Math.abs(data[i] - data[i + 1]) > 8 || Math.abs(data[i] - data[i + 2]) > 8) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return null;
  }
}

export function getUnsupportedEmojiHexcodes(): Set<string> {
  const unsupported = new Set<string>();
  for (const version of RECENT_UNICODE_VERSIONS) {
    const detected = supportsColorEmoji(version.probe);
    const supported = detected === null ? version.defaultSupported : detected;
    if (!supported) {
      for (const hex of version.hexcodes) unsupported.add(hex);
    }
  }
  return unsupported;
}

export interface EmojiCatalog {
  all: EmojiEntry[];
  categories: EmojiCategory[];
  byUnicode: Map<string, EmojiEntry>;
}

let cachedCatalogPromise: Promise<EmojiCatalog> | null = null;

export function buildEmojiCatalog(
  records: ReadonlyArray<CompactEmojiRecord>,
  unsupportedHexcodes: ReadonlySet<string> = getUnsupportedEmojiHexcodes()
): EmojiCatalog {
  const buckets = new Map<number, Array<{ order: number; entry: EmojiEntry }>>();
  for (const meta of EMOJI_CATEGORY_META) {
    buckets.set(meta.id, []);
  }

  const all: EmojiEntry[] = [];
  const byUnicode = new Map<string, EmojiEntry>();

  for (const rec of records) {
    if (typeof rec.group !== 'number' || !buckets.has(rec.group)) continue;
    if (!rec.unicode) continue;
    if (rec.hexcode && unsupportedHexcodes.has(rec.hexcode)) continue;
    const label = rec.label || '';
    const tags = Array.isArray(rec.tags) ? rec.tags : [];
    const entry: EmojiEntry = {
      unicode: rec.unicode,
      label,
      group: rec.group,
      searchText: `${label} ${tags.join(' ')}`.toLowerCase(),
    };
    buckets.get(rec.group)!.push({ order: rec.order ?? Number.MAX_SAFE_INTEGER, entry });
    byUnicode.set(entry.unicode, entry);
  }

  const categories: EmojiCategory[] = EMOJI_CATEGORY_META.map((meta) => {
    const items = buckets.get(meta.id)!;
    items.sort((a, b) => a.order - b.order);
    const emojis = items.map((item) => item.entry);
    all.push(...emojis);
    return {
      id: meta.id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      emojis,
    };
  });

  return { all, categories, byUnicode };
}

export function loadEmojiCatalog(): Promise<EmojiCatalog> {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = import('emojibase-data/en/compact.json').then((mod) => {
      const records = (mod.default ?? mod) as CompactEmojiRecord[];
      return buildEmojiCatalog(records);
    });
  }
  return cachedCatalogPromise;
}

export function searchEmojiCatalog(catalog: EmojiCatalog, rawQuery: string): EmojiEntry[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const tokens = q.split(/\s+/).filter(Boolean);
  const labelPrefixMatches: EmojiEntry[] = [];
  const labelMatches: EmojiEntry[] = [];
  const tagMatches: EmojiEntry[] = [];

  for (const entry of catalog.all) {
    if (entry.unicode === rawQuery.trim()) {
      labelPrefixMatches.unshift(entry);
      continue;
    }
    let allMatched = true;
    for (const token of tokens) {
      if (!entry.searchText.includes(token)) {
        allMatched = false;
        break;
      }
    }
    if (!allMatched) continue;

    const lowerLabel = entry.label.toLowerCase();
    if (lowerLabel.startsWith(q)) {
      labelPrefixMatches.push(entry);
    } else if (lowerLabel.includes(q)) {
      labelMatches.push(entry);
    } else {
      tagMatches.push(entry);
    }
  }

  return [...labelPrefixMatches, ...labelMatches, ...tagMatches];
}
