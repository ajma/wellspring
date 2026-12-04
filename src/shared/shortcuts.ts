export interface ShortcutDefinition {
  keys: string[];
  description: string;
  category: ShortcutCategory;
}

export type ShortcutCategory =
  | 'Article Navigation'
  | 'Mark, Star & Tag'
  | 'Views & Display'
  | 'Sidebar Navigation'
  | 'Jump & Quick Access';

export const KEYBOARD_SHORTCUTS: ShortcutDefinition[] = [
  // Article Navigation
  { keys: ['j', '/', '→'], description: 'Open next article', category: 'Article Navigation' },
  { keys: ['k', '/', '←'], description: 'Open previous article', category: 'Article Navigation' },
  { keys: ['Space'], description: 'Scroll down or open next article / next unread feed', category: 'Article Navigation' },
  { keys: ['Shift', 'Space'], description: 'Scroll up or open previous article', category: 'Article Navigation' },
  { keys: ['n'], description: 'Select next article without opening', category: 'Article Navigation' },
  { keys: ['p'], description: 'Select previous article without opening', category: 'Article Navigation' },
  { keys: ['o', '/', 'Enter'], description: 'Open or collapse selected article', category: 'Article Navigation' },
  { keys: ['v'], description: 'Open original article in a new tab', category: 'Article Navigation' },
  { keys: ['b'], description: 'Open original article in a background tab', category: 'Article Navigation' },
  { keys: ['w'], description: 'Load full text', category: 'Article Navigation' },
  { keys: ['Esc'], description: 'Close modal, overlay, or collapse article', category: 'Article Navigation' },

  // Mark, Star & Tag
  { keys: ['m'], description: 'Toggle read / unread on selected article', category: 'Mark, Star & Tag' },
  { keys: ['f', '/', 's'], description: 'Toggle star / favorite on selected article', category: 'Mark, Star & Tag' },
  { keys: ['l'], description: 'Toggle Read Later on selected article', category: 'Mark, Star & Tag' },
  { keys: ['t'], description: 'Tag selected article', category: 'Mark, Star & Tag' },
  { keys: ['Shift', 'a'], description: 'Mark all articles in current view as read', category: 'Mark, Star & Tag' },
  { keys: ['Shift', 'm'], description: 'Mark selected and all articles below as read', category: 'Mark, Star & Tag' },
  { keys: ['Ctrl', 'm'], description: 'Mark selected and all articles above as read', category: 'Mark, Star & Tag' },

  // Views & Display
  { keys: ['1'], description: 'Switch to List view', category: 'Views & Display' },
  { keys: ['2'], description: 'Switch to Expanded view', category: 'Views & Display' },
  { keys: ['3'], description: 'Switch to Column (3-pane) view', category: 'Views & Display' },
  { keys: ['4'], description: 'Switch to Card view', category: 'Views & Display' },
  { keys: ['5'], description: 'Switch to Magazine view', category: 'Views & Display' },
  { keys: ['Shift', '1'], description: 'Show unread articles only', category: 'Views & Display' },
  { keys: ['Shift', '2'], description: 'Show all articles', category: 'Views & Display' },
  { keys: ['+', '/', '='], description: 'Increase article text size', category: 'Views & Display' },
  { keys: ['-'], description: 'Decrease article text size', category: 'Views & Display' },
  { keys: ['0'], description: 'Reset article text size', category: 'Views & Display' },
  { keys: ['u'], description: 'Toggle sidebar visibility', category: 'Views & Display' },

  // Sidebar Navigation
  { keys: ['Shift', 'j'], description: 'Open next item in sidebar', category: 'Sidebar Navigation' },
  { keys: ['Shift', 'k'], description: 'Open previous item in sidebar', category: 'Sidebar Navigation' },
  { keys: ['Shift', 'n'], description: 'Highlight next sidebar item', category: 'Sidebar Navigation' },
  { keys: ['Shift', 'p'], description: 'Highlight previous sidebar item', category: 'Sidebar Navigation' },
  { keys: ['Shift', 'o'], description: 'Open highlighted sidebar item', category: 'Sidebar Navigation' },
  { keys: ['Shift', 'x'], description: 'Expand or collapse highlighted folder', category: 'Sidebar Navigation' },

  // Jump & Quick Access
  { keys: ['⌘/Ctrl', 'k'], description: 'Open search & quick actions', category: 'Jump & Quick Access' },
  { keys: ['⌘/Ctrl', ','], description: 'Open or close Settings', category: 'Jump & Quick Access' },
  { keys: ['/'], description: 'Open search & quick actions', category: 'Jump & Quick Access' },
  { keys: ['.'], description: 'Open search & quick actions', category: 'Jump & Quick Access' },
  { keys: ['g', 'then', 'a'], description: 'Go to All Articles', category: 'Jump & Quick Access' },
  { keys: ['g', 'then', 'f'], description: 'Go to Starred / Saved (also g then s)', category: 'Jump & Quick Access' },
  { keys: ['g', 'then', 'l'], description: 'Go to Read Later', category: 'Jump & Quick Access' },
  { keys: ['g', 'then', 'd'], description: 'Go to Dashboard', category: 'Jump & Quick Access' },
  { keys: ['g', 'then', 'u'], description: 'Jump to feed', category: 'Jump & Quick Access' },
  { keys: ['g', 'then', 't'], description: 'Jump to folder or tag', category: 'Jump & Quick Access' },
  { keys: ['r'], description: 'Refresh current stream', category: 'Jump & Quick Access' },
  { keys: ['a'], description: 'Add feed / subscribe', category: 'Jump & Quick Access' },
  { keys: ['?', '/', 'h'], description: 'Open this keyboard shortcuts guide', category: 'Jump & Quick Access' },
];

export function isOpenSettingsShortcut(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'key' | 'code'>
): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return false;
  return e.key === ',' || e.code === 'Comma';
}

export const VIEW_LABELS: Record<string, { label: string; key: string; description: string }> = {
  list: { label: 'List', key: '1', description: 'Compact rows with inline article expansion' },
  expanded: { label: 'Expanded', key: '2', description: 'Full articles stacked vertically' },
  column: { label: 'Column', key: '3', description: '3-pane split with dedicated reading panel' },
  card: { label: 'Card', key: '4', description: 'Visual card grid with overlay reader' },
  magazine: { label: 'Magazine', key: '5', description: 'Editorial list with thumbnails and overlay reader' },
};
