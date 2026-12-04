import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { api, setActiveDemoStore } from '../src/client/api';
import { DemoStore, type DemoDataset } from '../src/client/utils/demo-store';
import {
  EMOJI_CATEGORY_META,
  loadEmojiCatalog,
  searchEmojiCatalog,
} from '../src/client/utils/emoji-catalog';
import { sanitizeFolderIcon } from '../src/shared/types';

function loadDemoDataset(): DemoDataset {
  const filePath = path.resolve(process.cwd(), 'public/demo-data.json');
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as DemoDataset;
}

describe('sanitizeFolderIcon', () => {
  it('returns null for null, undefined, non-strings, and empty/whitespace strings', () => {
    expect(sanitizeFolderIcon(null)).toBeNull();
    expect(sanitizeFolderIcon(undefined)).toBeNull();
    expect(sanitizeFolderIcon(123)).toBeNull();
    expect(sanitizeFolderIcon('')).toBeNull();
    expect(sanitizeFolderIcon('   \t\n  ')).toBeNull();
    expect(sanitizeFolderIcon('\u0000\u001f')).toBeNull();
  });

  it('trims whitespace and preserves standard and multi-codepoint emojis', () => {
    expect(sanitizeFolderIcon('  🗞️  ')).toBe('🗞️');
    expect(sanitizeFolderIcon('🚀')).toBe('🚀');
    expect(sanitizeFolderIcon('👨‍💻')).toBe('👨‍💻');
    expect(sanitizeFolderIcon('🇺🇸')).toBe('🇺🇸');
  });

  it('strips control characters and caps overlong values without splitting surrogate pairs', () => {
    expect(sanitizeFolderIcon('\u0007🧠\u007f')).toBe('🧠');
    const longEmojiString = '🚀🗞️💻🧠⚡🌍🎨🎧📚✨';
    const sanitized = sanitizeFolderIcon(longEmojiString);
    expect(sanitized).not.toBeNull();
    expect(Array.from(sanitized!).length).toBeLessThanOrEqual(8);
    // Should never end with an unpaired surrogate
    expect(() => encodeURIComponent(sanitized!)).not.toThrow();
  });
});

describe('Folder icon CRUD and folder deletion in DemoStore', () => {
  afterEach(() => {
    setActiveDemoStore(null);
  });

  it('creates a folder with an optional emoji, updates it, clears it back to default, and deletes it cleanly', async () => {
    const store = new DemoStore(loadDemoDataset());
    setActiveDemoStore(store);

    // Existing folders default to null icon (uses default Lucide folder icon)
    const initialSidebar = await api.getSidebar();
    expect(initialSidebar.folders.length).toBeGreaterThan(0);
    for (const folder of initialSidebar.folders) {
      expect(folder.icon).toBeNull();
    }

    // Create a folder with an emoji
    const created = await api.createFolder('AI Research', '🧠');
    const createdFolder = created.sidebar.folders.find((f) => f.id === created.id);
    expect(createdFolder?.name).toBe('AI Research');
    expect(createdFolder?.icon).toBe('🧠');

    // Update the emoji and rename
    const updated = await api.updateFolder(created.id, {
      name: 'AI & ML',
      icon: '🚀',
    });
    const updatedFolder = updated.sidebar.folders.find((f) => f.id === created.id);
    expect(updatedFolder?.name).toBe('AI & ML');
    expect(updatedFolder?.icon).toBe('🚀');

    // Clear the emoji back to null (default folder icon)
    const cleared = await api.updateFolder(created.id, { icon: null });
    const clearedFolder = cleared.sidebar.folders.find((f) => f.id === created.id);
    expect(clearedFolder?.icon).toBeNull();

    // Move a subscription into the folder, then delete the folder and confirm the subscription moves to Top level
    const sub = initialSidebar.subscriptions[0];
    await api.updateSubscription(sub.id, { folderId: created.id });
    expect(
      (await api.getSidebar()).subscriptions.find((s) => s.id === sub.id)?.folderId
    ).toBe(created.id);

    await api.deleteFolder(created.id);
    const afterDelete = await api.getSidebar();
    expect(afterDelete.folders.some((f) => f.id === created.id)).toBe(false);
    expect(afterDelete.subscriptions.find((s) => s.id === sub.id)?.folderId).toBeNull();
  });
});

describe('Full Unicode emoji catalog', () => {
  it('loads all 9 standard Unicode categories with 1,900+ emojis that all survive sanitizeFolderIcon', async () => {
    const catalog = await loadEmojiCatalog();
    expect(catalog.categories).toHaveLength(EMOJI_CATEGORY_META.length);
    expect(catalog.all.length).toBeGreaterThanOrEqual(1900);

    for (const cat of catalog.categories) {
      expect(cat.emojis.length).toBeGreaterThan(50);
    }

    // Every single emoji in the picker must survive sanitizeFolderIcon intact
    for (const entry of catalog.all) {
      expect(sanitizeFolderIcon(entry.unicode)).toBe(entry.unicode);
    }
  });

  it('searches across labels and keyword tags', async () => {
    const catalog = await loadEmojiCatalog();

    const rocketResults = searchEmojiCatalog(catalog, 'rocket');
    expect(rocketResults[0]?.unicode).toBe('🚀');

    const keyboardResults = searchEmojiCatalog(catalog, 'keyboard');
    expect(keyboardResults.some((e) => e.unicode === '⌨️')).toBe(true);

    const fitnessResults = searchEmojiCatalog(catalog, 'workout');
    expect(fitnessResults.length).toBeGreaterThan(0);

    expect(searchEmojiCatalog(catalog, '   ')).toEqual([]);
  });
});
