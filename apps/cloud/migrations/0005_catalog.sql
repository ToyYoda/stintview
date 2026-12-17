CREATE TABLE catalog (
  slotId TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  publishedMs INTEGER NOT NULL,
  eligible INTEGER NOT NULL
);
