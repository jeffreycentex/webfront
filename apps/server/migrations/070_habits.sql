-- Habit tracker (server-only, not synced). See docs/PLAN-2026-12-journal-habits.md.
-- Dates are the owner's local calendar dates (YYYY-MM-DD) as sent by the web app; the server
-- never decides what "today" is. Timestamps (created/updated/archived) are UTC ISO strings.
-- Columns for later features (reminders, scale labels, event values, notes) are created now so
-- adding those features needs no migration on live data.

CREATE TABLE habits (
  id                TEXT    PRIMARY KEY,
  name              TEXT    NOT NULL,
  description       TEXT,
  colour            TEXT,
  icon              TEXT,
  position          INTEGER NOT NULL DEFAULT 0,
  kind              TEXT    NOT NULL CHECK (kind IN ('check', 'number', 'scale', 'event')),
  unit              TEXT,
  target            REAL,
  target_direction  TEXT    NOT NULL DEFAULT 'at_least' CHECK (target_direction IN ('at_least', 'at_most')),
  scale_min         INTEGER NOT NULL DEFAULT 1,
  scale_max         INTEGER NOT NULL DEFAULT 5,
  scale_labels      TEXT    CHECK (scale_labels IS NULL OR json_valid(scale_labels)),
  event_value_label TEXT,
  event_value_min   INTEGER,
  event_value_max   INTEGER,
  -- Days of the week, Monday = 1, Tuesday = 2, … Sunday = 64; 127 = every day.
  days              INTEGER NOT NULL DEFAULT 127 CHECK (days BETWEEN 1 AND 127),
  start_date        TEXT    NOT NULL,
  reminder_enabled  INTEGER NOT NULL DEFAULT 0 CHECK (reminder_enabled IN (0, 1)),
  reminder_time     TEXT,
  reminder_message  TEXT,
  archived_at       TEXT,
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL
) STRICT;

-- One row per habit per day for check, number and scale habits. No row means not done.
CREATE TABLE habit_values (
  habit_id   TEXT NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  value      REAL,
  note       TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (habit_id, date)
) STRICT;

CREATE INDEX habit_values_date ON habit_values (date);

-- One row per occurrence for event habits; the daily count is derived.
CREATE TABLE habit_events (
  id          TEXT PRIMARY KEY,
  habit_id    TEXT NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  -- Local time with its UTC offset, e.g. 2026-12-26T08:15:00-06:00.
  occurred_at TEXT NOT NULL,
  value       REAL,
  note        TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

CREATE INDEX habit_events_habit_date ON habit_events (habit_id, date);
CREATE INDEX habit_events_date ON habit_events (date);

-- Single row: the owner's time zone (reminders need local time) and reminder preferences.
CREATE TABLE habit_settings (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  time_zone       TEXT,
  summary_enabled INTEGER NOT NULL DEFAULT 0 CHECK (summary_enabled IN (0, 1)),
  summary_time    TEXT,
  quiet_start     TEXT,
  quiet_end       TEXT,
  updated_at      TEXT NOT NULL
) STRICT;

-- Reminders sent (or skipped / failed), so restarts never repeat one. habit_id is NULL for the
-- nightly summary. Unique per kind, habit and date.
CREATE TABLE habit_reminder_log (
  id       INTEGER PRIMARY KEY,
  kind     TEXT NOT NULL CHECK (kind IN ('habit', 'summary')),
  habit_id TEXT REFERENCES habits (id) ON DELETE CASCADE,
  date     TEXT NOT NULL,
  sent_at  TEXT NOT NULL,
  status   TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error    TEXT
) STRICT;

CREATE UNIQUE INDEX habit_reminder_log_once ON habit_reminder_log (kind, COALESCE(habit_id, ''), date);
