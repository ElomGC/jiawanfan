CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  time TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('comment', 'checkin')),
  status TEXT NOT NULL CHECK (status IN ('published', 'pending', 'rejected')),
  actor TEXT NOT NULL,
  day TEXT NOT NULL
);

CREATE INDEX messages_public ON messages(status, id);
CREATE INDEX messages_actor ON messages(actor, time);
CREATE UNIQUE INDEX daily_checkin ON messages(actor, day) WHERE kind = 'checkin';
