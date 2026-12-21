CREATE TABLE oauth_states(hash TEXT PRIMARY KEY, expiresMs INTEGER NOT NULL);
CREATE INDEX states_expiry ON oauth_states(expiresMs);
CREATE TABLE users(userId TEXT PRIMARY KEY, discordId TEXT UNIQUE NOT NULL);
CREATE TABLE sessions(
  hash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  csrf TEXT NOT NULL, expiresMs INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expiresMs);
CREATE TABLE teams(teamId TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE members(
  memberId TEXT PRIMARY KEY, teamId TEXT NOT NULL REFERENCES teams ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('chief','member')), UNIQUE(teamId,userId)
);
