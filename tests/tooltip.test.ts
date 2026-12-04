import { describe, expect, it } from 'vitest';
import { parseTooltipContent } from '../src/client/components/GlobalTooltip';
import { isOpenSettingsShortcut, KEYBOARD_SHORTCUTS } from '../src/shared/shortcuts';

describe('parseTooltipContent', () => {
  it('extracts single-key and modifier keyboard shortcuts', () => {
    expect(parseTooltipContent('List view (1)')).toEqual({ text: 'List view', shortcut: '1' });
    expect(parseTooltipContent('Toggle sidebar (u)')).toEqual({ text: 'Toggle sidebar', shortcut: 'u' });
    expect(parseTooltipContent('Keyboard shortcuts (?)')).toEqual({
      text: 'Keyboard shortcuts',
      shortcut: '?',
    });
    expect(parseTooltipContent('Mark all as read (Shift+a)')).toEqual({
      text: 'Mark all as read',
      shortcut: 'Shift+a',
    });
    expect(parseTooltipContent('Search & quick actions (⌘K)')).toEqual({
      text: 'Search & quick actions',
      shortcut: '⌘K',
    });
    expect(parseTooltipContent('Search & quick actions (Ctrl K)')).toEqual({
      text: 'Search & quick actions',
      shortcut: 'Ctrl K',
    });
    expect(parseTooltipContent('Settings (⌘,)')).toEqual({ text: 'Settings', shortcut: '⌘,' });
    expect(parseTooltipContent('Settings (Ctrl+,)')).toEqual({ text: 'Settings', shortcut: 'Ctrl+,' });
    expect(parseTooltipContent('Close (Esc)')).toEqual({ text: 'Close', shortcut: 'Esc' });
  });

  it('normalizes alternative and chord shortcuts cleanly', () => {
    expect(parseTooltipContent('Star / Favorite (f or s)')).toEqual({
      text: 'Star / Favorite',
      shortcut: 'f / s',
    });
    expect(parseTooltipContent('Collapse article (o or Esc)')).toEqual({
      text: 'Collapse article',
      shortcut: 'o / Esc',
    });
    expect(parseTooltipContent('Dashboard (g then d)')).toEqual({
      text: 'Dashboard',
      shortcut: 'g then d',
    });
  });

  it('leaves non-shortcut parentheticals inside the text label', () => {
    expect(parseTooltipContent('Save as Smart Stream (Pro)')).toEqual({
      text: 'Save as Smart Stream (Pro)',
      shortcut: null,
    });
    expect(parseTooltipContent('Always load full text for this feed (enabled)')).toEqual({
      text: 'Always load full text for this feed (enabled)',
      shortcut: null,
    });
    expect(parseTooltipContent('Sorted: Newest first (click for Oldest)')).toEqual({
      text: 'Sorted: Newest first (click for Oldest)',
      shortcut: null,
    });
    expect(parseTooltipContent('New folder')).toEqual({
      text: 'New folder',
      shortcut: null,
    });
  });
});

describe('Settings shortcut (Cmd+, / Ctrl+,)', () => {
  it('matches Cmd+, and Ctrl+, while ignoring modified or plain comma', () => {
    expect(
      isOpenSettingsShortcut({
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        key: ',',
        code: 'Comma',
      })
    ).toBe(true);
    expect(
      isOpenSettingsShortcut({
        metaKey: false,
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        key: ',',
        code: 'Comma',
      })
    ).toBe(true);
    expect(
      isOpenSettingsShortcut({
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        key: ',',
        code: 'Comma',
      })
    ).toBe(false);
    expect(
      isOpenSettingsShortcut({
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: true,
        key: '<',
        code: 'Comma',
      })
    ).toBe(false);
    expect(KEYBOARD_SHORTCUTS.some((s) => s.keys.includes(','))).toBe(true);
  });
});
