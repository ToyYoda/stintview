-- One profile per person for all teams: how the team sees them and their name in iRacing.
CREATE TABLE user_profiles(userId TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, displayName TEXT NOT NULL, iracingName TEXT NOT NULL DEFAULT '');
