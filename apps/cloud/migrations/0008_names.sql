-- The Discord display name, refreshed at every sign-in, so each page can say who is signed in.
CREATE TABLE user_names(userId TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, name TEXT NOT NULL);
