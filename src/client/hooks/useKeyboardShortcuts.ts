import { useEffect, useRef } from 'react';
import type { FilterMode, ViewMode } from '../../shared/types';

export interface KeyboardShortcutHandlers {
  enabled: boolean;
  hasModalOpen: boolean;
  hasArticleOverlayOpen: boolean;
  onChordChange: (chord: string | null) => void;

  // Article navigation
  onNextArticle: (open: boolean) => void;
  onPrevArticle: (open: boolean) => void;
  onSpaceScrollOrNext: (reverse: boolean) => void;
  onToggleOpenArticle: () => void;
  onOpenOriginal: (background: boolean) => void;
  onMobilizeArticle: () => void;
  onEscape: () => void;

  // Mark, Star & Tag
  onToggleRead: () => void;
  onToggleStar: () => void;
  onToggleReadLater: () => void;
  onOpenTagPopover: () => void;
  onMarkAllRead: () => void;
  onMarkBelowRead: () => void;
  onMarkAboveRead: () => void;

  // Views & display
  onSetViewMode: (mode: ViewMode) => void;
  onSetFilterMode: (filter: FilterMode) => void;
  onAdjustFontSize: (delta: number | 'reset') => void;
  onToggleSidebar: () => void;

  // Sidebar navigation
  onSidebarMove: (delta: 1 | -1, openImmediately: boolean) => void;
  onSidebarOpenHighlighted: () => void;
  onSidebarToggleFolder: () => void;

  // Jump & Quick Access
  onOpenQuickAccess: (scope: 'all' | 'feeds' | 'folders_tags') => void;
  onGoAll: () => void;
  onGoStarred: () => void;
  onGoReadLater: () => void;
  onGoDashboard: () => void;
  onFocusSearch: () => void;
  onRefresh: () => void;
  onOpenAddFeed: () => void;
  onOpenShortcutsHelp: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function useKeyboardShortcuts(handlers: KeyboardShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const chordRef = useRef<string | null>(null);
  const chordTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearChord = () => {
      chordRef.current = null;
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
        chordTimerRef.current = null;
      }
      handlersRef.current.onChordChange(null);
    };

    const startChord = (key: string) => {
      clearChord();
      chordRef.current = key;
      handlersRef.current.onChordChange(key);
      chordTimerRef.current = window.setTimeout(() => {
        clearChord();
      }, 1800);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const h = handlersRef.current;
      if (!h.enabled) return;

      // Always allow Escape even inside inputs/modals
      if (e.key === 'Escape') {
        clearChord();
        if (isEditableElement(e.target)) {
          (e.target as HTMLElement).blur();
        }
        h.onEscape();
        return;
      }

      // Cmd+K / Ctrl+K toggles unified Search & Quick Actions anywhere (Slack-style)
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        clearChord();
        h.onFocusSearch();
        return;
      }

      // Never hijack typing inside text inputs
      if (isEditableElement(e.target)) return;

      // If a blocking dialog (Quick Access, Add Feed, Rules, Preferences, Shortcuts, Tag) is open, skip global shortcuts
      if (h.hasModalOpen) return;

      // Ctrl+m: Mark above as read
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        clearChord();
        h.onMarkAboveRead();
        return;
      }

      // Ignore browser/OS Cmd/Ctrl/Alt combos
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key;
      const lower = key.toLowerCase();

      // Handle second key of 'g' chord
      if (chordRef.current === 'g') {
        clearChord();
        if (lower === 'a') {
          e.preventDefault();
          h.onGoAll();
          return;
        }
        if (lower === 'f' || lower === 's') {
          e.preventDefault();
          h.onGoStarred();
          return;
        }
        if (lower === 'l') {
          e.preventDefault();
          h.onGoReadLater();
          return;
        }
        if (lower === 'd') {
          e.preventDefault();
          h.onGoDashboard();
          return;
        }
        if (lower === 'u') {
          e.preventDefault();
          h.onOpenQuickAccess('feeds');
          return;
        }
        if (lower === 't') {
          e.preventDefault();
          h.onOpenQuickAccess('folders_tags');
          return;
        }
        return;
      }

      // Start 'g' chord
      if (key === 'g' && !e.shiftKey) {
        e.preventDefault();
        startChord('g');
        return;
      }

      // Shift + digit (Unread / All filter) - handle both code and shifted symbols (!, @)
      if (e.shiftKey && (e.code === 'Digit1' || key === '!')) {
        e.preventDefault();
        h.onSetFilterMode('unread');
        return;
      }
      if (e.shiftKey && (e.code === 'Digit2' || key === '@')) {
        e.preventDefault();
        h.onSetFilterMode('all');
        return;
      }

      // Space / Shift+Space
      if (key === ' ' || e.code === 'Space') {
        e.preventDefault();
        h.onSpaceScrollOrNext(e.shiftKey);
        return;
      }

      // Shift + letter shortcuts
      if (e.shiftKey) {
        switch (lower) {
          case 'a':
            e.preventDefault();
            h.onMarkAllRead();
            return;
          case 'm':
            e.preventDefault();
            h.onMarkBelowRead();
            return;
          case 'j':
            e.preventDefault();
            h.onSidebarMove(1, true);
            return;
          case 'k':
            e.preventDefault();
            h.onSidebarMove(-1, true);
            return;
          case 'n':
            e.preventDefault();
            h.onSidebarMove(1, false);
            return;
          case 'p':
            e.preventDefault();
            h.onSidebarMove(-1, false);
            return;
          case 'o':
            e.preventDefault();
            h.onSidebarOpenHighlighted();
            return;
          case 'x':
            e.preventDefault();
            h.onSidebarToggleFolder();
            return;
        }
        if (key === '?') {
          e.preventDefault();
          h.onOpenShortcutsHelp();
          return;
        }
        if (key === '+') {
          e.preventDefault();
          h.onAdjustFontSize(1);
          return;
        }
        return;
      }

      // Single-key shortcuts (no shift)
      switch (key) {
        case 'j':
        case 'ArrowRight':
          e.preventDefault();
          h.onNextArticle(true);
          return;
        case 'k':
        case 'ArrowLeft':
          e.preventDefault();
          h.onPrevArticle(true);
          return;
        case 'n':
          e.preventDefault();
          h.onNextArticle(false);
          return;
        case 'p':
          e.preventDefault();
          h.onPrevArticle(false);
          return;
        case 'o':
        case 'Enter':
          e.preventDefault();
          h.onToggleOpenArticle();
          return;
        case 'v':
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.repeat) return;
          h.onOpenOriginal(false);
          return;
        case 'b':
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.repeat) return;
          h.onOpenOriginal(true);
          return;
        case 'w':
          e.preventDefault();
          if (e.repeat) return;
          h.onMobilizeArticle();
          return;
        case 'm':
          e.preventDefault();
          if (e.repeat) return;
          h.onToggleRead();
          return;
        case 'f':
        case 's':
          e.preventDefault();
          if (e.repeat) return;
          h.onToggleStar();
          return;
        case 'l':
          e.preventDefault();
          if (e.repeat) return;
          h.onToggleReadLater();
          return;
        case 't':
          e.preventDefault();
          if (e.repeat) return;
          h.onOpenTagPopover();
          return;
        case '1':
          e.preventDefault();
          h.onSetViewMode('list');
          return;
        case '2':
          e.preventDefault();
          h.onSetViewMode('expanded');
          return;
        case '3':
          e.preventDefault();
          h.onSetViewMode('column');
          return;
        case '4':
          e.preventDefault();
          h.onSetViewMode('card');
          return;
        case '5':
          e.preventDefault();
          h.onSetViewMode('magazine');
          return;
        case '=':
        case '+':
          e.preventDefault();
          h.onAdjustFontSize(1);
          return;
        case '-':
          e.preventDefault();
          h.onAdjustFontSize(-1);
          return;
        case '0':
          e.preventDefault();
          h.onAdjustFontSize('reset');
          return;
        case 'u':
          e.preventDefault();
          h.onToggleSidebar();
          return;
        case '.':
          e.preventDefault();
          h.onOpenQuickAccess('all');
          return;
        case '/':
          e.preventDefault();
          h.onFocusSearch();
          return;
        case 'r':
          e.preventDefault();
          h.onRefresh();
          return;
        case 'a':
          e.preventDefault();
          h.onOpenAddFeed();
          return;
        case 'h':
        case '?':
          e.preventDefault();
          h.onOpenShortcutsHelp();
          return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearChord();
    };
  }, []);
}
