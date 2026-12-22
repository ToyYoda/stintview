-- iRacing TrackIDs by layout name (lower case, "Name|Config"), learned from practice uploads of the desktop app.
CREATE TABLE tracks(name TEXT PRIMARY KEY, trackId INTEGER NOT NULL);
INSERT INTO tracks VALUES ('brands hatch circuit|grand prix',145),('autodromo nazionale monza',239);
