-- Who drives which start for which team. A driver may belong to several teams, but takes part in a start for one of them only.
-- Live telemetry of a paired PC goes to the team of the start that is running.
CREATE TABLE starts(
  userId TEXT NOT NULL REFERENCES users ON DELETE CASCADE, slotId TEXT NOT NULL,
  teamId TEXT NOT NULL REFERENCES teams ON DELETE CASCADE, startMs INTEGER NOT NULL, endMs INTEGER NOT NULL,
  PRIMARY KEY(userId,slotId)
);
CREATE INDEX starts_time ON starts(userId,endMs);
