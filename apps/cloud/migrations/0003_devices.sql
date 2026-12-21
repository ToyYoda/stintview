CREATE TABLE devices(
  deviceId TEXT PRIMARY KEY,
  codeHash TEXT UNIQUE,
  proofHash TEXT,
  expiresMs INTEGER NOT NULL,
  userId TEXT REFERENCES users ON DELETE CASCADE,
  tokenHash TEXT UNIQUE
);
CREATE INDEX pending_expiry ON devices(expiresMs) WHERE tokenHash IS NULL;
