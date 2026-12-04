import React from 'react';
import {
  Star,
  Bookmark,
  CheckCircle2,
  Circle,
  FileText,
  Tag as TagIcon,
  ExternalLink,
  ArrowUpToLine,
  ArrowDownToLine,
} from 'lucide-react';
import { canMarkArticleUnread, type Article } from '../../shared/types';
import { isHttpUrl } from '../utils/format';

interface ArticleActionsBarProps {
  article: Article;
  showExtracted: boolean;
  extracting: boolean;
  onToggleRead: () => void;
  onToggleStar: () => void;
  onToggleReadLater: () => void;
  onToggleExtract: () => void;
  onOpenTags: () => void;
  onOpenOriginal: () => void;
  onMarkAboveRead?: () => void;
  onMarkBelowRead?: () => void;
}

export const ArticleActionsBar: React.FC<ArticleActionsBarProps> = ({
  article,
  showExtracted,
  extracting,
  onToggleRead,
  onToggleStar,
  onToggleReadLater,
  onToggleExtract,
  onOpenTags,
  onOpenOriginal,
  onMarkAboveRead,
  onMarkBelowRead,
}) => {
  const btnClass =
    'touch-action-btn inline-flex items-center gap-1.5 px-2.5 sm:px-2 py-2 sm:py-1 rounded-md sm:rounded text-xs font-medium leading-none shrink-0 whitespace-nowrap transition-colors cursor-pointer hover:bg-[var(--bg-hover)]';
  const iconClass = 'w-[18px] h-[18px] sm:w-4 sm:h-4';
  const unreadLocked = article.isRead && !canMarkArticleUnread(article);
  const hasWebUrl = isHttpUrl(article.url);

  return (
    <div
      data-ui-region="Article Action Bar"
      data-ui-group="control"
      className="flex items-center gap-1 sm:gap-0.5 text-xs overflow-x-auto no-scrollbar sm:flex-wrap"
      style={{ color: 'var(--text-secondary)' }}
    >
      <button
        type="button"
        onClick={onToggleStar}
        title="Star / Favorite (f or s)"
        className={btnClass}
        style={{ color: article.isStarred ? 'var(--star)' : 'var(--text-secondary)' }}
      >
        <Star className={iconClass} fill={article.isStarred ? 'currentColor' : 'none'} />
        <span>{article.isStarred ? 'Starred' : 'Star'}</span>
      </button>

      <button
        type="button"
        onClick={onToggleReadLater}
        title="Save for Read Later (l)"
        className={btnClass}
        style={{ color: article.isReadLater ? 'var(--accent)' : 'var(--text-secondary)' }}
      >
        <Bookmark className={iconClass} fill={article.isReadLater ? 'currentColor' : 'none'} />
        <span>{article.isReadLater ? 'Saved' : 'Read later'}</span>
      </button>

      <button
        type="button"
        onClick={onToggleRead}
        disabled={unreadLocked}
        title={
          unreadLocked
            ? 'Read articles 30 days or older cannot be marked unread'
            : 'Toggle read/unread (m)'
        }
        className={`${btnClass} ${unreadLocked ? 'opacity-45 !cursor-not-allowed hover:!bg-transparent' : ''}`}
      >
        {article.isRead ? (
          <Circle className={iconClass} />
        ) : (
          <CheckCircle2 className={iconClass} style={{ color: 'var(--accent)' }} />
        )}
        <span>{article.isRead ? (unreadLocked ? 'Read' : 'Keep unread') : 'Mark read'}</span>
      </button>

      {hasWebUrl && (
        <button
          type="button"
          onClick={onToggleExtract}
          disabled={extracting}
          title={showExtracted ? 'Show RSS summary (w)' : 'Load full text (w)'}
          className={btnClass}
          style={{ color: showExtracted ? 'var(--accent)' : 'var(--text-secondary)' }}
        >
          <FileText className={iconClass} />
          <span>{extracting ? 'Loading…' : 'Full text'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onOpenTags}
        title="Manage tags (t)"
        className={btnClass}
      >
        <TagIcon className={iconClass} />
        <span>Tag{article.tags.length > 0 ? ` (${article.tags.length})` : ''}</span>
      </button>

      {onMarkAboveRead && (
        <button
          type="button"
          onClick={onMarkAboveRead}
          title="Mark this and all above as read (Ctrl+m)"
          className={btnClass}
        >
          <ArrowUpToLine className={iconClass} />
          <span className="hidden sm:inline">Read above</span>
        </button>
      )}

      {onMarkBelowRead && (
        <button
          type="button"
          onClick={onMarkBelowRead}
          title="Mark this and all below as read (Shift+m)"
          className={btnClass}
        >
          <ArrowDownToLine className={iconClass} />
          <span className="hidden sm:inline">Read below</span>
        </button>
      )}

      {hasWebUrl && (
        <button
          type="button"
          onClick={onOpenOriginal}
          title="Open original page (v)"
          className={btnClass}
        >
          <ExternalLink className={iconClass} />
          <span className="hidden sm:inline">Original</span>
        </button>
      )}
    </div>
  );
};
