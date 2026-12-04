import React, { useMemo } from 'react';
import { ChevronUp, ExternalLink, FileText, Loader2, Sparkles } from 'lucide-react';
import type { Article, FontFamily } from '../../shared/types';
import { formatFullDate, getDomain, isHttpUrl, sanitizeForRender } from '../utils/format';

interface ArticleBodyProps {
  article: Article;
  fontSize: number;
  fontFamily: FontFamily;
  showExtracted: boolean;
  extracting: boolean;
  alwaysExtractFeed?: boolean;
  onToggleExtracted: () => void;
  onToggleAlwaysExtractFeed?: () => void;
  onSelectFeed?: (feedId: string) => void;
  onOutboundClick?: () => void;
  onCollapse?: () => void;
  actionsBar?: React.ReactNode;
  compactHeader?: boolean;
}

export const ArticleBody: React.FC<ArticleBodyProps> = ({
  article,
  fontSize,
  fontFamily,
  showExtracted,
  extracting,
  alwaysExtractFeed = false,
  onToggleExtracted,
  onToggleAlwaysExtractFeed,
  onSelectFeed,
  onOutboundClick,
  onCollapse,
  actionsBar,
  compactHeader = false,
}) => {
  const htmlToRender = useMemo(() => {
    const raw = showExtracted && article.fullContentHtml ? article.fullContentHtml : article.contentHtml;
    if (!raw || raw.trim().length === 0) {
      return article.summary ? `<p>${article.summary}</p>` : '';
    }
    return sanitizeForRender(raw);
  }, [article.contentHtml, article.fullContentHtml, article.summary, showExtracted]);

  const hasWebUrl = isHttpUrl(article.url);
  const domain = hasWebUrl ? getDomain(article.url) : '';

  return (
    <div>
      {!compactHeader && (
        <header className="mb-4">
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0" style={{ color: 'var(--text-muted)' }}>
              {onSelectFeed ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectFeed(article.feedId);
                  }}
                  title={`View all articles from ${article.feedTitle}`}
                  className="inline-flex items-center gap-1.5 font-medium rounded hover:underline hover:text-[var(--accent)] cursor-pointer transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {article.feedIconUrl && (
                    <img
                      src={article.feedIconUrl}
                      alt=""
                      className="w-4 h-4 rounded-sm object-cover shrink-0"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  )}
                  <span>{article.feedTitle}</span>
                </button>
              ) : (
                <>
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
                </>
              )}
              {article.author && (
                <>
                  <span>/</span>
                  <span>{article.author}</span>
                </>
              )}
              <span>/</span>
              <time title={formatFullDate(article.publishedAt)}>{formatFullDate(article.publishedAt)}</time>
            </div>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                title="Collapse article (o or Esc)"
                aria-label="Collapse article"
                className="touch-icon-btn inline-flex items-center justify-center p-1 -mt-1 -mr-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer shrink-0 transition-colors"
                style={{ color: 'var(--text-muted)' }}
              >
                <ChevronUp className="w-4 h-4" />
              </button>
            )}
          </div>

          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight leading-snug">
            {hasWebUrl ? (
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
            ) : (
              <span style={{ color: 'var(--text-primary)' }}>{article.title}</span>
            )}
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

          {actionsBar && (
            <div
              className="mt-3 py-1.5 -mx-1 px-1 border-y"
              style={{ borderColor: 'var(--border)' }}
            >
              {actionsBar}
            </div>
          )}
        </header>
      )}

      {/* Article extractor status bar */}
      {showExtracted && article.fullContentHtml && (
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
            onClick={onToggleExtracted}
            className="underline hover:opacity-80 cursor-pointer"
          >
            Show RSS summary
          </button>
        </div>
      )}

      {extracting && (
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

      {hasWebUrl && (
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
            onClick={onToggleExtracted}
            disabled={extracting}
            className="touch-action-btn inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer disabled:opacity-60"
            style={{
              borderColor: showExtracted ? 'var(--accent)' : 'var(--border-strong)',
              color: showExtracted ? 'var(--accent)' : 'var(--text-secondary)',
              backgroundColor: showExtracted ? 'var(--accent-subtle)' : 'transparent',
            }}
          >
            <FileText className="w-4 h-4" />
            <span>{showExtracted ? 'Showing full text' : 'Load full text'}</span>
            <kbd className="hidden md:inline-flex ml-1">w</kbd>
          </button>
          {onToggleAlwaysExtractFeed && (
            <label
              className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none"
              style={{ color: alwaysExtractFeed ? 'var(--accent)' : 'var(--text-muted)' }}
            >
              <input
                type="checkbox"
                checked={alwaysExtractFeed}
                onChange={onToggleAlwaysExtractFeed}
                className="cursor-pointer"
              />
              <span>Always for this feed</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
};
