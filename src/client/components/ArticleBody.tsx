import React, { useMemo } from 'react';
import { ExternalLink, FileText, Loader2, Sparkles } from 'lucide-react';
import type { Article, FontFamily } from '../../shared/types';
import { formatFullDate, getDomain, sanitizeForRender } from '../utils/format';

interface ArticleBodyProps {
  article: Article;
  fontSize: number;
  fontFamily: FontFamily;
  showMobilized: boolean;
  mobilizing: boolean;
  alwaysMobilizeFeed?: boolean;
  onToggleMobilized: () => void;
  onToggleAlwaysMobilizeFeed?: () => void;
  onOutboundClick?: () => void;
  compactHeader?: boolean;
}

export const ArticleBody: React.FC<ArticleBodyProps> = ({
  article,
  fontSize,
  fontFamily,
  showMobilized,
  mobilizing,
  alwaysMobilizeFeed = false,
  onToggleMobilized,
  onToggleAlwaysMobilizeFeed,
  onOutboundClick,
  compactHeader = false,
}) => {
  const htmlToRender = useMemo(() => {
    const raw = showMobilized && article.fullContentHtml ? article.fullContentHtml : article.contentHtml;
    if (!raw || raw.trim().length === 0) {
      return article.summary ? `<p>${article.summary}</p>` : '';
    }
    return sanitizeForRender(raw);
  }, [article.contentHtml, article.fullContentHtml, article.summary, showMobilized]);

  const domain = getDomain(article.url);

  return (
    <div>
      {!compactHeader && (
        <header className="mb-4">
          <div className="flex flex-wrap items-center gap-1.5 text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
            {article.feedIconUrl && (
              <img
                src={article.feedIconUrl}
                alt=""
                className="w-4 h-4 rounded-sm object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            )}
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {article.feedTitle}
            </span>
            {article.author && (
              <>
                <span>/</span>
                <span>{article.author}</span>
              </>
            )}
            <span>/</span>
            <time title={formatFullDate(article.publishedAt)}>{formatFullDate(article.publishedAt)}</time>
          </div>

          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight leading-snug">
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOutboundClick?.()}
              className="hover:underline"
              style={{ color: 'var(--text-primary)' }}
            >
              {article.title}
            </a>
          </h2>

          {article.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {article.tags.map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
                  style={{
                    backgroundColor: `${tag.color}1A`,
                    color: tag.color,
                  }}
                >
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
                  {tag.name}
                </span>
              ))}
            </div>
          )}
        </header>
      )}

      {/* Mobilizer status bar */}
      {showMobilized && article.fullContentHtml && (
        <div
          className="mb-4 px-3 py-1.5 rounded-md text-xs flex items-center justify-between border"
          style={{
            backgroundColor: 'var(--accent-subtle)',
            borderColor: 'var(--border)',
            color: 'var(--accent)',
          }}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Sparkles className="w-4 h-4" />
            Full text loaded
          </span>
          <button
            type="button"
            onClick={onToggleMobilized}
            className="underline hover:opacity-80 cursor-pointer"
          >
            Show RSS summary
          </button>
        </div>
      )}

      {mobilizing && (
        <div
          className="mb-4 px-3 py-2 rounded-md text-xs flex items-center gap-2 border"
          style={{
            backgroundColor: 'var(--bg-chrome)',
            borderColor: 'var(--border)',
            color: 'var(--text-secondary)',
          }}
        >
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
          Extracting full article text from {domain || 'source'}…
        </div>
      )}

      <div
        className={`article-prose ${fontFamily === 'serif' ? 'font-serif-reader' : ''}`}
        style={{ fontSize: `${fontSize}px` }}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('a[href]')) {
            onOutboundClick?.();
          }
        }}
        dangerouslySetInnerHTML={{ __html: htmlToRender }}
      />

      <div className="mt-6 pt-4 border-t flex flex-wrap items-center gap-3" style={{ borderColor: 'var(--border)' }}>
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOutboundClick?.()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors"
          style={{
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
            backgroundColor: 'var(--bg-chrome)',
          }}
        >
          <ExternalLink className="w-4 h-4" />
          Visit {domain || 'original page'}
        </a>
        <button
          type="button"
          onClick={onToggleMobilized}
          disabled={mobilizing}
          className="touch-action-btn inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer disabled:opacity-60"
          style={{
            borderColor: showMobilized ? 'var(--accent)' : 'var(--border-strong)',
            color: showMobilized ? 'var(--accent)' : 'var(--text-secondary)',
            backgroundColor: showMobilized ? 'var(--accent-subtle)' : 'transparent',
          }}
        >
          <FileText className="w-4 h-4" />
          <span>{showMobilized ? 'Showing full text' : 'Load full text'}</span>
          <kbd className="hidden md:inline-flex ml-1">w</kbd>
        </button>
        {onToggleAlwaysMobilizeFeed && (
          <label
            className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none"
            style={{ color: alwaysMobilizeFeed ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            <input
              type="checkbox"
              checked={alwaysMobilizeFeed}
              onChange={onToggleAlwaysMobilizeFeed}
              className="cursor-pointer"
            />
            <span>Always for this feed</span>
          </label>
        )}
      </div>
    </div>
  );
};
