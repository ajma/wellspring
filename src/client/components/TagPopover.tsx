import React, { useState } from 'react';
import { Check, Plus, Tag as TagIcon, X } from 'lucide-react';
import type { Article, Tag } from '../../shared/types';

const TAG_COLORS = ['#1A56DB', '#059669', '#D97706', '#DC2626', '#7C3AED', '#0891B2', '#DB2777'];

interface TagPopoverProps {
  article: Article;
  allTags: Tag[];
  onToggleTag: (articleId: string, tagId: string, hasTag: boolean) => Promise<void>;
  onCreateAndApplyTag: (articleId: string, name: string, color: string) => Promise<void>;
  onClose: () => void;
}

export const TagPopover: React.FC<TagPopoverProps> = ({
  article,
  allTags,
  onToggleTag,
  onCreateAndApplyTag,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]);
  const [busy, setBusy] = useState(false);

  const appliedIds = new Set(article.tags.map((t) => t.id));
  const filtered = name.trim()
    ? allTags.filter((t) => t.name.toLowerCase().includes(name.trim().toLowerCase()))
    : allTags;

  const exactMatch = allTags.some((t) => t.name.toLowerCase() === name.trim().toLowerCase());

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreateAndApplyTag(article.id, name.trim(), color);
      setName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-lg border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <TagIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="text-sm font-semibold truncate">Tag article</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-icon-btn p-2 sm:p-1.5 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-5 h-5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-2">
          <div className="text-xs truncate mb-3" style={{ color: 'var(--text-muted)' }}>
            {article.title}
          </div>

          <form onSubmit={handleCreate} className="flex gap-2">
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Filter or create a tag…"
              className="flex-1 px-2.5 py-1.5 text-sm rounded border outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            {name.trim() && !exactMatch && (
              <button
                type="submit"
                disabled={busy}
                className="px-2.5 py-1.5 rounded text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Plus className="w-4 h-4" />
                Add
              </button>
            )}
          </form>

          {name.trim() && !exactMatch && (
            <div className="flex items-center gap-1.5 mt-2">
              {TAG_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className="w-4 h-4 rounded-full cursor-pointer transition-transform"
                  style={{
                    backgroundColor: c,
                    transform: color === c ? 'scale(1.25)' : 'scale(1)',
                    outline: color === c ? '2px solid var(--text-primary)' : 'none',
                    outlineOffset: '1px',
                  }}
                />
              ))}
            </div>
          )}
        </div>

        <div className="max-h-60 overflow-y-auto px-2 pb-3">
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
              {name.trim() ? (
                <>
                  <span className="hidden md:inline">Press Enter to create this tag.</span>
                  <span className="md:hidden">Tap Create to add this tag.</span>
                </>
              ) : (
                'No tags yet. Type a name above to create one.'
              )}
            </div>
          ) : (
            filtered.map((tag) => {
              const active = appliedIds.has(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => onToggleTag(article.id, tag.id, active)}
                  className="w-full px-2.5 py-2 rounded flex items-center justify-between text-sm hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span>{tag.name}</span>
                  </span>
                  {active && <Check className="w-4 h-4" style={{ color: 'var(--accent)' }} />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
