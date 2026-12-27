# Plan: Today page, daily journal, habit tracker — December 2026

Status: **design agreed, not started** (2026-12-26) · Base: `main` @ `150f595` · Branch to create: `feature/journal-habits`

## 1. Verdict

Both requests fit the current framework, with one deliberate split:

| Request                                  | Fits because                                                                                                                                                                  | Size |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Daily journal (one wiki page per day)    | Journal entries are ordinary wiki pages: search, `[[links]]`, backlinks, attachments and offline come for free. Only the revision policy and a "today's entry" helper are new | M    |
| Habit tracker (checks, numbers, events)  | Server-only feature with its own tables, like notifications and weather: no sync metadata, real deletes, atomic +1, trends computed in SQL. Nothing is stored on the phone    | L    |
| Today page (habits + journal, one place) | New web feature with a route and a nav entry, off by default through `enabledBy` (the MARS pattern)                                                                           | M    |
| Trends (week / month / year)             | Server aggregates over the habit tables; charts in the web app                                                                                                                | M    |

Why the split: the journal is text that benefits from offline editing and wiki search, and it stays
small once the revision history is cut down (section 4). Habit data is many small rows that only
need to work while online (the phone is always on Tailscale), so it skips sync entirely.

## 2. Decisions (agreed 2026-12-26)

1. **Journal lives in the wiki** and syncs like any wiki page, so today's entry works offline.
2. **Journal history:** on the current day, a snapshot at most **every hour** while editing. Once a
   later day's entry is opened, each earlier day keeps only its final snapshot (plus the page's
   first, which the wiki always keeps). Result: about one saved copy per day.
3. **Habits are online-only.** Server tables, no IndexedDB copy. With no connection, the Today page
   shows "Habits need a connection" and the journal half still works.
4. **No entry means not done.** A checkbox habit set back to off deletes its row.
5. **Any day can be edited** from the Today page's date picker, so the day boundary is plain
   midnight in the device's local time. A **Yesterday** shortcut covers late-night logging.
6. **Habit kinds:** `check` (done / not done), `number` (recorded value, target optional and
   secondary), `scale` (1–5, for mood and energy), `event` (each occurrence logged with its time and
   an optional note; the daily count is derived; for example bowel movements).
7. **Schedules are days of the week.** Days a habit is not scheduled do not count against it in
   trends or streaks.
8. **Journal template** (written once, when the entry is first created): the date as a heading, that
   day's weather forecast, and a short list of that day's calendar events. It is frozen text, a
   record of how the day looked that morning.
9. **Reminders are designed now, built later.** Every column they need is in the first migration,
   so adding them later is code only, with no schema change. Two kinds, both sent through the
   existing Pushover setup: a per-habit **Send reminder** at a chosen time (skipped if the habit is
   already done that day), and an optional **nightly summary** of what is still unchecked.
10. **Future-proof columns go in the first migration too** (section 3A): colour and icon,
    description, scale range and labels, target direction, start date, a value on events, and a
    note per day. Unused columns cost nothing; a later migration on live data is the effort being
    saved.

## 3. Workstreams

### A. Habits on the server

- **Migration `070_habits.sql`** (new range 070–079 for habits; add it to `docs/CONTRACTS.md`):
  - `habits` (STRICT):
    - Identity and display: `id` (uuid) PK, `name`, `description` nullable, `colour` nullable
      (a key from the existing palette), `icon` nullable (a lucide icon name), `position` (an integer; reordering rewrites them all).
    - Kind: `kind` CHECK in (`check`, `number`, `scale`, `event`), `unit` nullable ("cups").
    - Numbers and scales: `target` REAL nullable, `target_direction` CHECK in (`at_least`,
      `at_most`) default `at_least` (so "no more than 2 sodas" works later), `scale_min` and
      `scale_max` INTEGER default 1 and 5, `scale_labels` TEXT nullable (JSON array, e.g.
      `["Awful", …, "Great"]`).
    - Events: `event_value_label` nullable (names the optional value on each event, e.g.
      "Bristol type"), `event_value_min` / `event_value_max` INTEGER nullable.
    - Schedule: `days` INTEGER (bitmask, Mon = 1 … Sun = 64; 127 = every day), `start_date` TEXT
      (`YYYY-MM-DD`, defaults to the creation day; days before it never count as misses).
    - Reminders: `reminder_enabled` INTEGER 0/1 default 0, `reminder_time` TEXT nullable
      (`HH:MM`, local), `reminder_message` nullable (defaults to the habit name). Sent only on
      scheduled days.
    - Lifecycle: `archived_at` nullable, `created_at`, `updated_at`.
  - `habit_values`: `habit_id`, `date` TEXT (`YYYY-MM-DD`), `value` REAL, `note` TEXT nullable
    (capped; "felt bloated"), `updated_at`; PK (`habit_id`, `date`). Used by `check` (1),
    `number` and `scale`. A row with value 0 and a note is kept; with no note it is deleted.
  - `habit_events`: `id` PK, `habit_id`, `date` TEXT, `occurred_at` TEXT (local ISO time with
    offset), `value` REAL nullable (e.g. Bristol type 1–7), `note` nullable (capped length),
    `created_at`, `updated_at`; index (`habit_id`, `date`).
  - `habit_settings` (single row, `id = 1` CHECK, like `notification_config`): `time_zone` TEXT
    (IANA name, e.g. `America/Chicago`; the server has no idea of local time otherwise, and
    reminders need it), `summary_enabled` INTEGER 0/1 default 0, `summary_time` TEXT nullable
    (`HH:MM`), `quiet_start` / `quiet_end` TEXT nullable (`HH:MM`; no reminders in between),
    `updated_at`. The web app fills `time_zone` from the browser on first use and shows it in
    Settings.
  - `habit_reminder_log`: `habit_id` (nullable: null = the nightly summary), `date`, `kind` CHECK
    in (`habit`, `summary`), `sent_at`, `status` CHECK in (`sent`, `failed`, `skipped`), `error`
    nullable; unique (`kind`, `habit_id`, `date`). Stops repeats across restarts and updates (the
    service alerts do the same) and gives a "last sent" line in Settings.
  - Foreign keys with `ON DELETE CASCADE` from `habit_values`, `habit_events` and
    `habit_reminder_log` to `habits`.
- **Routes** under `/api/habits`, all `ctx.requireAuth`, zod-validated, small body limits; Origin,
  CSRF and fetch-metadata checks come from the global auth middleware:
  - `GET /api/habits` — definitions (archived included, flagged).
  - `POST /api/habits`, `PATCH /api/habits/:id`, `POST /api/habits/:id/archive`,
    `DELETE /api/habits/:id` (hard delete, with its history; the UI asks twice).
  - `GET /api/habits/day/:date` — habits scheduled that day, with their values and events.
  - `PUT /api/habits/:id/values/:date` `{ value, note? }` — set; `value` 0 or null for `check` deletes the
    row.
  - `POST /api/habits/:id/values/:date/increment` `{ by: 1 | -1 }` — atomic
    `INSERT … ON CONFLICT DO UPDATE SET value = value + ?`, never below 0, so taps from two devices
    are never lost.
  - `POST /api/habits/:id/events` `{ date, occurredAt, value?, note? }`, `PATCH` and `DELETE
/api/habits/:id/events/:eventId`.
  - `GET /api/habits/trends?from&to&bucket=day|week|month` — per habit and bucket: scheduled days,
    days done, sum / average / min / max for numbers and scales, event counts. Streaks (current and
    longest, scheduled days only).
  - `GET /api/habits/history?from&to` — raw values and events; the page builds the CSV export from it (with the existing formula-injection guard).
  - `GET /api/habits/settings`, `PUT /api/habits/settings` — time zone, nightly summary, quiet
    hours. Built in step A even though reminders come later, so the time zone is recorded from the
    start.
- Dates are validated as real calendar dates; the server never decides what "today" is (the client
  sends its local date).
- Files: `apps/server/src/features/habits/**`, `packages/shared/src/api/habits.ts`,
  `apps/server/migrations/070_habits.sql`, `apps/server/src/features/index.ts`.
- Tests: migration, every route (auth, CSRF, validation, 404s), atomic increment under parallel
  requests, delete-on-zero, schedule bitmask, trends and streaks over fixtures that include
  unscheduled days and archived habits, CSV escaping.

### B. Today page (web)

- New feature `apps/web/src/features/today/**`: route `/today`, nav entry, command-palette entries,
  `enabledBy` a `today.enabled` setting (off by default).
- **Header:** date with ‹ › buttons, **Today** and **Yesterday** shortcuts, and a date picker.
- **Habits block:** today's scheduled habits in your order. `check` = checkbox; `number` = field
  with − / +; `scale` = five buttons; `event` = **Add event** (time defaults to now, editable, plus
  an optional note) with that day's events listed and editable. Optimistic updates, rolled back on
  error. Offline: a short notice in place of the block.
- **Journal block:** today's entry in the existing wiki editor (reuse `useBodyEditor` and
  `MarkdownView`), with **Open in wiki**. Creates the entry from the template on first open.
- **Habit setup** in Settings: add, rename, reorder, set kind, unit, target, days; archive and
  restore; delete.
- Tests: component tests with a fake habits API; one e2e flow (enable, add habits, tick, +1, add an
  event, switch day, reload).

### C. Journal in the wiki

- **Marking journal pages:** add an optional `journalDate` field (`YYYY-MM-DD`, default `null`) to
  `wikiPageFields`. The default keeps existing records valid. It is not indexed (nullable); the
  lookup filters in memory (about 365 pages a year).
- **Where they go:** a `Journal` root page, with a page per year and per month under it
  (`Journal / 2026 / December`), so the wiki sidebar stays short. Entry title: `2026-12-26`
  (sorts correctly, easy to `[[link]]`).
- **Template** (frozen at creation):
  - `# Friday, 26 December 2026`
  - Weather: the forecast for that date from the existing `/api/weather/forecast` (high / low,
    conditions). Omitted when weather is not set up, when offline, or for dates outside the
    forecast window (for example backfilling an old day).
  - Calendar: that day's events from the synced `calendarEvents` (time and title; all-day events
    first). Omitted when there are none.
  - A blank line to start writing.
- **Journal settings** go in the synced `settings` collection (new keys, no migration):
  `journal.includeWeather`, `journal.includeCalendar` (both default on), `journal.prompt` (optional
  question added under the heading, empty by default), and `journal.rootPageId` (the `Journal`
  page, so renaming or moving it does not break lookups).
- **Revision rule** in `wiki/lib/revisions.ts`, for pages with a `journalDate`:
  - Current day: snapshot interval 60 minutes instead of 5.
  - Earlier days: keep only the newest snapshot (and the page's first). Runs when any journal entry
    is opened, through the existing `pruneRevisions` path.
  - Pruned revisions are emptied and tombstoned as today, so each leaves a small row behind.
    Accepted: a few rows a day.
- Tests: the policy for journal and non-journal pages (unchanged for the latter), template
  rendering with and without weather or events, entry creation idempotent across two devices
  (same date → one page; a duplicate from an offline device is merged or flagged, see section 5).

### D. Trends

- `/today/trends`: pick a habit (or all), and a range: week, month, year.
- **Year grid** per habit (GitHub style; unscheduled days shown blank, not as misses).
- **Completion rate** per week or month for `check` habits; **line or bar chart** of values for
  `number` and `scale`; for `event` habits, **count per day** plus a **time-of-day dot plot** (useful
  for spotting patterns).
- **Streaks:** current and longest, counting scheduled days only.
- **CSV export** button for the chosen range.
- Charts follow the repo's existing chart and colour-vision rules (status colours paired with
  text or shape; theme contrast tests).

## 4. Storage estimate

| Data              | Where                | Per year (10 habits, daily journal)                                   |
| ----------------- | -------------------- | --------------------------------------------------------------------- |
| Habit values      | server SQLite only   | about 3,650 rows, roughly 0.2–0.3 MB                                  |
| Habit events      | server SQLite only   | about 100 bytes per event                                             |
| Journal pages     | synced, every device | about 365 pages, around 1 MB at 2–3 KB each                           |
| Journal revisions | synced, every device | one kept per day, about 1 MB; plus a few small tombstone rows per day |

Habit data is covered by the existing backup (it is in `webfront.db`). It is **not** in the sync
JSON export; the CSV export covers that.

## 5. Open questions

1. **Two devices create the same day's entry while one is offline.** Recommended: before creating,
   look up an existing page with that `journalDate`; if a duplicate still appears after sync, the
   Today page shows both and offers to merge (the second body is appended to the first).
2. **Reminders** (schema decided, section 3A; behaviour still to think through): how often to
   repeat a reminder that is ignored (once is the default), whether a reminder can be snoozed from
   the notification, and the wording of the nightly summary. Building them later is a timer that
   runs each minute, compares each habit's `reminder_time` in `habit_settings.time_zone`, checks
   that the day's value is missing, writes `habit_reminder_log`, and sends through the existing
   Pushover notifier.

## 6. Later ideas

- **Dashboard widget:** today's unchecked habits, tap to tick.
- **Weekly review page:** the week's habit summary with links to that week's journal entries.
- **"On this day"** on the Today page: links to the same date in earlier years.
- **Journal prompts:** an optional question in the template ("What went well?").
- **Medication:** logging could be an `event` habit; reminders are better left to the Health app's
  Medications section (or a native app), which works without the server.

## 7. Build order

1. A (server habits) with tests.
2. B (Today page) without the journal block; habit setup in Settings.
3. C (journal field, template, revision rule), then the journal block on the Today page.
4. D (trends and CSV).
5. Docs: README feature list, CHANGELOG, `docs/CONTRACTS.md` migration range, `docs/SECURITY.md`
   note for the new routes.
