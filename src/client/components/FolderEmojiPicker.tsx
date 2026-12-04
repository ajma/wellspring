import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Coffee,
  Flag,
  Folder as FolderIcon,
  Hash,
  Leaf,
  Lightbulb,
  Plane,
  Search,
  Smile,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { sanitizeFolderIcon } from '../../shared/types';
import {
  EMOJI_CATEGORY_META,
  loadEmojiCatalog,
  searchEmojiCatalog,
  type EmojiCatalog,
  type EmojiCategory,
  type EmojiEntry,
} from '../utils/emoji-catalog';

interface FolderEmojiPickerProps {
  left: number;
  top: number;
  currentIcon: string | null;
  onSelect: (emoji: string | null) => void;
  onClose: () => void;
}

const CATEGORY_ICONS: Record<number, React.ComponentType<{ className?: string }>> = {
  0: Smile,
  1: Users,
  3: Leaf,
  4: Coffee,
  5: Plane,
  6: Trophy,
  7: Lightbulb,
  8: Hash,
  9: Flag,
};

const CategorySection = React.memo<{
  category: EmojiCategory;
  currentIcon: string | null;
  setSectionRef: (id: number, el: HTMLDivElement | null) => void;
}>(({ category, currentIcon, setSectionRef }) => {
  const estimatedRows = Math.ceil(category.emojis.length / 8);
  const estimatedHeight = 28 + estimatedRows * 38;

  return (
    <div
      ref={(el) => setSectionRef(category.id, el)}
      data-category-id={category.id}
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: `auto ${estimatedHeight}px`,
      }}
    >
      <div
        className="sticky top-0 z-10 px-2 py-1 text-[11px] font-semibold tracking-tight backdrop-blur-sm"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 92%, transparent)',
          color: 'var(--text-secondary)',
        }}
      >
        {category.label}
      </div>
      <div className="grid grid-cols-7 sm:grid-cols-8 gap-0.5 px-1.5 pb-2">
        {category.emojis.map((item) => {
          const isSelected = currentIcon === item.unicode;
          return (
            <button
              key={item.unicode}
              type="button"
              data-emoji={item.unicode}
              data-label={item.label}
              title={item.label}
              aria-label={`Set icon to ${item.label}`}
              className="h-10 sm:h-9 w-full rounded-md text-[20px] sm:text-[19px] leading-none flex items-center justify-center hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
              style={
                isSelected
                  ? {
                      backgroundColor: 'var(--accent-subtle)',
                      boxShadow: 'inset 0 0 0 1.5px var(--accent)',
                    }
                  : undefined
              }
            >
              {item.unicode}
            </button>
          );
        })}
      </div>
    </div>
  );
});
CategorySection.displayName = 'CategorySection';

export const FolderEmojiPicker: React.FC<FolderEmojiPickerProps> = ({
  left,
  top,
  currentIcon,
  onSelect,
  onClose,
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sectionRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [catalog, setCatalog] = useState<EmojiCatalog | null>(null);
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<number>(EMOJI_CATEGORY_META[0].id);
  const [hovered, setHovered] = useState<{ unicode: string; label: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadEmojiCatalog().then((loaded) => {
      if (!cancelled) setCatalog(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-focus search on desktop (avoid popping virtual keyboard on touch devices)
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
      searchInputRef.current?.focus();
    }
  }, []);

  // Close on outside click or Escape
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (!popoverRef.current?.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  const setSectionRef = useCallback((id: number, el: HTMLDivElement | null) => {
    if (el) {
      sectionRefs.current.set(id, el);
    } else {
      sectionRefs.current.delete(id);
    }
  }, []);

  const searchResults = useMemo<EmojiEntry[]>(() => {
    if (!catalog || !query.trim()) return [];
    return searchEmojiCatalog(catalog, query);
  }, [catalog, query]);

  const isSearching = query.trim().length > 0;
  const directEmojiCandidate = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return null;
    // Detect non-ASCII emoji/symbol input (e.g. user pasted a custom emoji directly into search)
    if (!/[^\u0000-\u007F]/.test(trimmed)) return null;
    return sanitizeFolderIcon(trimmed);
  }, [query]);

  const jumpToCategory = (categoryId: number) => {
    setQuery('');
    setActiveCategory(categoryId);
    // Defer if switching back from search view so sections are mounted
    requestAnimationFrame(() => {
      const container = scrollRef.current;
      const target = sectionRefs.current.get(categoryId);
      if (container && target) {
        container.scrollTo({ top: target.offsetTop, behavior: 'auto' });
      }
    });
  };

  const handleScroll = () => {
    if (isSearching) return;
    const container = scrollRef.current;
    if (!container) return;
    const scrollTop = container.scrollTop + 36;
    let current = EMOJI_CATEGORY_META[0].id;
    for (const meta of EMOJI_CATEGORY_META) {
      const el = sectionRefs.current.get(meta.id);
      if (el && el.offsetTop <= scrollTop) {
        current = meta.id;
      }
    }
    setActiveCategory((prev) => (prev === current ? prev : current));
  };

  const handleGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-emoji]');
    if (!btn) return;
    const emoji = btn.dataset.emoji;
    if (emoji) onSelect(emoji);
  };

  const handleGridMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-emoji]');
    if (!btn) return;
    const unicode = btn.dataset.emoji;
    const label = btn.dataset.label || '';
    if (unicode) {
      setHovered((prev) => (prev?.unicode === unicode ? prev : { unicode, label }));
    }
  };

  const currentEntry = currentIcon && catalog ? catalog.byUnicode.get(currentIcon) : null;
  const preview = hovered ?? (currentIcon ? { unicode: currentIcon, label: currentEntry?.label ?? 'Current folder emoji' } : null);

  return (
    <div
      ref={popoverRef}
      data-ui-group="overlay"
      role="dialog"
      aria-label="Choose folder icon"
      className="fixed z-50 w-[min(340px,calc(100vw-24px))] rounded-xl border shadow-2xl overflow-hidden flex flex-col modal-panel-enter"
      style={{
        left,
        top,
        height: 'min(420px, calc(100vh - 24px))',
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      {/* Header */}
      <div
        className="px-3 pt-2.5 pb-2 border-b space-y-2 shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">Folder icon</span>
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
            style={{
              color: currentIcon === null ? 'var(--accent)' : 'var(--text-secondary)',
              backgroundColor: currentIcon === null ? 'var(--accent-subtle)' : undefined,
            }}
          >
            <FolderIcon className="w-3 h-3" />
            <span>Use default folder</span>
          </button>
        </div>

        {/* Search input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (searchResults.length > 0) {
              onSelect(searchResults[0].unicode);
            } else if (directEmojiCandidate) {
              onSelect(directEmojiCandidate);
            }
          }}
          className="relative"
        >
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search all emojis or paste one…"
            aria-label="Search emojis"
            className="w-full h-8 pl-8 pr-7 rounded-lg border text-xs outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </form>
      </div>

      {/* Category tabs */}
      <div
        className="px-1.5 py-1 border-b grid grid-cols-9 gap-0.5 shrink-0"
        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
        role="tablist"
        aria-label="Emoji categories"
      >
        {EMOJI_CATEGORY_META.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id] ?? Smile;
          const active = !isSearching && activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={cat.label}
              aria-label={cat.label}
              onClick={() => jumpToCategory(cat.id)}
              className="h-8 sm:h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer hover:bg-[var(--bg-hover)]"
              style={
                active
                  ? {
                      backgroundColor: 'var(--accent-subtle)',
                      color: 'var(--accent)',
                    }
                  : { color: 'var(--text-muted)' }
              }
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          );
        })}
      </div>

      {/* Scrollable emoji grid */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onClick={handleGridClick}
        onMouseOver={handleGridMouseOver}
        onMouseLeave={() => setHovered(null)}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative"
      >
        {!catalog ? (
          <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            Loading emojis…
          </div>
        ) : isSearching ? (
          searchResults.length > 0 ? (
            <div>
              <div
                className="sticky top-0 z-10 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--bg-surface) 92%, transparent)',
                  color: 'var(--text-secondary)',
                }}
              >
                {searchResults.length} {searchResults.length === 1 ? 'result' : 'results'}
              </div>
              <div className="grid grid-cols-7 sm:grid-cols-8 gap-0.5 px-1.5 pb-2">
                {searchResults.map((item) => {
                  const isSelected = currentIcon === item.unicode;
                  return (
                    <button
                      key={item.unicode}
                      type="button"
                      data-emoji={item.unicode}
                      data-label={item.label}
                      title={item.label}
                      aria-label={`Set icon to ${item.label}`}
                      className="h-10 sm:h-9 w-full rounded-md text-[20px] sm:text-[19px] leading-none flex items-center justify-center hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                      style={
                        isSelected
                          ? {
                              backgroundColor: 'var(--accent-subtle)',
                              boxShadow: 'inset 0 0 0 1.5px var(--accent)',
                            }
                          : undefined
                      }
                    >
                      {item.unicode}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-6 text-center space-y-2.5">
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No matching emojis for “{query.trim()}”.
              </div>
              {directEmojiCandidate && (
                <button
                  type="button"
                  onClick={() => onSelect(directEmojiCandidate)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <span>Use “{directEmojiCandidate}”</span>
                </button>
              )}
            </div>
          )
        ) : (
          catalog.categories.map((cat) => (
            <CategorySection
              key={cat.id}
              category={cat}
              currentIcon={currentIcon}
              setSectionRef={setSectionRef}
            />
          ))
        )}
      </div>

      {/* Footer preview bar */}
      <div
        className="px-3 h-9 border-t flex items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: 'var(--bg-chrome)', borderColor: 'var(--border)' }}
      >
        {preview ? (
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-lg leading-none shrink-0" aria-hidden="true">
              {preview.unicode}
            </span>
            <span className="text-xs truncate capitalize" style={{ color: 'var(--text-secondary)' }}>
              {preview.label}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <FolderIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
              Default folder icon
            </span>
          </div>
        )}
        {catalog && (
          <span className="text-[10px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
            {catalog.all.length.toLocaleString()} emojis
          </span>
        )}
      </div>
    </div>
  );
};
