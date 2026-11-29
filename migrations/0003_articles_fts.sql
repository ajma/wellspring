-- Wellspring - SQLite FTS5 full-text search index for articles
CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
  title,
  summary,
  author,
  content='articles',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS articles_fts_ai AFTER INSERT ON articles BEGIN
  INSERT INTO articles_fts(rowid, title, summary, author)
  VALUES (new.rowid, new.title, new.summary, new.author);
END;

CREATE TRIGGER IF NOT EXISTS articles_fts_ad AFTER DELETE ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, summary, author)
  VALUES ('delete', old.rowid, old.title, old.summary, old.author);
END;

CREATE TRIGGER IF NOT EXISTS articles_fts_au AFTER UPDATE OF title, summary, author ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, summary, author)
  VALUES ('delete', old.rowid, old.title, old.summary, old.author);
  INSERT INTO articles_fts(rowid, title, summary, author)
  VALUES (new.rowid, new.title, new.summary, new.author);
END;

INSERT INTO articles_fts(articles_fts) VALUES ('rebuild');
