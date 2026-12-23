CREATE TABLE medications (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 dose TEXT NOT NULL,
 times_per_day INTEGER NOT NULL,
 min_hours REAL NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1,
 revision INTEGER NOT NULL DEFAULT 1
);
-- SQLite cannot alter a CHECK constraint, so events is rebuilt to allow medication doses.
CREATE TABLE events_next (
 id TEXT PRIMARY KEY,
 at TEXT NOT NULL,
 type TEXT NOT NULL CHECK(type IN ('breast','bottle','pump','nappy','weight','note','vomit','medication')),
 value REAL,
 side TEXT NOT NULL DEFAULT '',
 wet INTEGER NOT NULL DEFAULT 0,
 poo INTEGER NOT NULL DEFAULT 0,
 notes TEXT NOT NULL DEFAULT '',
 milk TEXT NOT NULL DEFAULT '',
 wet_size TEXT NOT NULL DEFAULT '',
 poo_size TEXT NOT NULL DEFAULT '',
 vomit_size TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1,
 deleted INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 date_only INTEGER NOT NULL DEFAULT 0,
 duration_seconds INTEGER,
 left_seconds INTEGER,
 right_seconds INTEGER,
 scale TEXT NOT NULL DEFAULT '',
 weight_context TEXT NOT NULL DEFAULT '',
 medication TEXT NOT NULL DEFAULT ''
);
INSERT INTO events_next(id,at,type,value,side,wet,poo,notes,milk,wet_size,poo_size,vomit_size,revision,deleted,updated_at,date_only,duration_seconds,left_seconds,right_seconds,scale,weight_context)
 SELECT id,at,type,value,side,wet,poo,notes,milk,wet_size,poo_size,vomit_size,revision,deleted,updated_at,date_only,duration_seconds,left_seconds,right_seconds,scale,weight_context FROM events;
DROP TABLE events;
ALTER TABLE events_next RENAME TO events;
CREATE INDEX events_at ON events(at);
