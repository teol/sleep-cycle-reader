# Local backend

Run `yarn` commands from the **repository root**. Migrations (`drizzle/`), the static
frontend (`build/`) and the default database and CSV paths are resolved from the project
directory containing `server/` or `dist/`, so `node /path/to/dist/index.js` works from any
working directory. Keep the committed `drizzle/` directory next to `dist/` in a deployment.
Explicit relative `DATABASE_PATH` and `SLEEP_CSV_PATH` values follow the working directory.
Generate schema changes with `yarn db:generate`; startup applies committed migrations
using Drizzle's better-sqlite3 migrator. SQLite uses WAL and is closed with Fastify.

`createApp({ databasePath, csvPath?, staticDir?, logger?, appPort?, updates?, protection? })` in `server/app.ts`
returns a ready Fastify instance for `inject()`. It does not import anything unless
`csvPath` is explicitly provided. `databasePath` defaults to the project's `data/sleep.sqlite`;
`:memory:` is useful for tests. Call `app.close()` to release the database.

The desktop application (`electron/main.ts`) uses the same `createApp` with a database in
the user's data folder, and calls `inject()` from its `app://` protocol handler instead of
listening on a port. `dist/electron.js` must stay directly under `dist/` too.

The executable reads `PORT` (default `3210`), `DATABASE_PATH`, and `SLEEP_CSV_PATH`.
When `SLEEP_CSV_PATH` is unset, it imports the root `My complete sleep data.csv` only
if present. Set `SLEEP_CSV_PATH=''` to disable startup import, even if that file exists.
A nonempty value selects an explicit CSV path; an invalid/missing file is a startup error.
Whitespace-only paths are invalid. It serves
`build/` if `build/index.html` exists. `HOST`, if set, must be a loopback name/address;
the listener always binds IPv4 `127.0.0.1`. SIGINT and SIGTERM close the application.

Requests require a loopback Host. Browser Origins must use a loopback host and port
3210 (or configured `PORT`/`appPort`) or 5173; no CORS is enabled. Every API `POST`
additionally requires `X-Requested-With: sleep-cycle-reader`. Uploads take exactly one
multipart file, at most 16 MiB. CSV records are limited to 64 KiB. No request, CSV content, or file-path
logging is enabled by default. API responses use `Cache-Control: no-store`.

`GET /api/updates` returns the `UpdateState` from `src/lib/contracts.ts`:
`{ "supported": false }` unless `createApp` received an `updates` service, which only the
desktop application provides. `POST /api/updates/:action` starts `check`, `download` or
`install` and returns the new state without waiting for the end of the step: read the
progress and any failure (`error`) with `GET`. It answers 404 for an unknown action and
409 for one that does not apply to the current phase.

## Password protection

`better-sqlite3` is an npm alias of `better-sqlite3-multiple-ciphers`, the same library with encryption
support: Drizzle imports it by its original name. `createApp({ protection: true })`, used by the desktop
application only, lets the interface encrypt the database. `server/vault.ts` owns the file, so read
`vault.db` for each use instead of keeping it.

- Cipher settings in `server/database.ts` are **not stored in the file**. Changing them makes existing
  databases unreadable; `tests/fixtures/encrypted.ts` guards them, including against library updates.
- `GET /api/protection` returns the `ProtectionState` of `src/lib/contracts.ts`. `POST` to `unlock`,
  `enable` or `disable` takes `{ "password" }`, `change` takes `{ "password", "newPassword" }`, and `lock`
  and `start-over` take nothing. They answer with the new state, 403 for a wrong password, 409 when the
  action does not apply.
- While locked, every API route answers 423 unless it declares `config: { whileLocked: true }`. Only do so
  for a route that never touches sleep data.
- Setting, changing or removing a password writes a complete copy, `<database>.new.sqlite`, reads it back,
  then renames it over the original. A copy left by a crash is removed at the next start.

## Import and queries

CSV imports require the 23 named non-alertness columns; the three `Alertness ...`
columns are optional and read as null when absent (reordering and extra columns are allowed). Imports
validate every row, and insert atomically. IDs hash the original validated bedtime
and wake-time pair. Existing IDs are skipped, never overwritten. Optional empty or
em-dash fields become null (notes remain a string). Timestamp values are wall-clock
strings, not UTC instants: stored duration values remain authoritative across DST.
Rows with more time asleep than in bed are rejected. Timestamp order alone is not an
error, because wall clocks can go backwards. Unfinished sessions (zero time in bed and a
placeholder wake time not after bedtime) are validated but not stored; the import result
counts them as `unfinished`, separately from `skipped` duplicates.
Two-digit years are accepted only in wake-window fields and are expanded to 20YY.

Dashboard summaries, trends and weekday groups use the full filtered set, not just
the current page. Dates and weekdays use the wake date, weeks start Monday (day 0),
nullable averages ignore missing values, and efficiency is total asleep / total in
bed. The sleep goal is 28,800 seconds. The dataset range is always global. Pages
clamp to the last available page (empty results are page 1 of 1); all sorts use ID as
a deterministic tie-breaker, and missing values come last in both directions. Search matches literal, case-insensitive notes/city
substrings, including literal `%`, `_`, and backslash.

`GET /api/dashboard` accepts `conditions`, a JSON-serialized `SleepFilters` object
from `src/lib/filters.ts`. Every condition is ANDed with the legacy date, quality
and search filters. Counts of choices count nights, not tag occurrences. Tags split on colons (the Sleep Cycle export separator), semicolons,
commas, pipes and newlines. Exact tag/city/weather matching uses NFKC, trimmed and
collapsed whitespace, and lowercase; displayed labels retain source casing and raw
notes are never rewritten. Excluding a tag means no matching _recorded_ tag, not
evidence that the underlying condition was absent. Presence filters distinguish
missing from recorded data explicitly.

`GET /api/options` accepts the same global query plus `draft`, the `SleepFilters` being
edited. It returns the notes, cities, weather, weekdays and snoring choices left by the
query and by the other rules of the draft, with their night counts, and the number of
nights `matching` the whole draft. Each list ignores the values it already
includes, except tags that must all match, but not its exclusions. `excluded` holds the same
lists for exclusions: the nights each one removes, whatever else is excluded from that list.
Values used by the draft stay listed even with no night left.

Numeric ranges use stored units (seconds for durations, Pa for pressure), inclusive
bounds, and optional `recorded`/`missing` presence. Per-night efficiency is
`100 * asleep / inBed`, missing when `inBed` is zero. Clock windows use wall-clock
`HH:mm` values, include both endpoints, and wrap across midnight when the lower
endpoint is later than the upper; one-sided windows do not wrap.

`GET /api/compare` accepts the same global query plus `groupBy` (`note`, `city`,
`weather`, `weekday`), `metric` (`quality`, `asleep`, `inBed`, `onset`, `regularity`,
`snoring`, `efficiency`), `minNights` (default 1), and optional JSON-serialized `a`
and `b` cohort filters. Defaults are grouping by note and measuring quality.
Pagination and sort never restrict comparison input. Each group is compared with
its disjoint complement inside the full globally filtered set; groups can overlap
with each other when a night records multiple tags. `filter` and `inverseFilter`
can select either side within that same global scope. The empty string group key
represents missing notes/city/weather, with a presence filter and its inverse.
Weekday keys are strings `0` through `6` (Monday first).

`GET /api/note-effects` accepts the same global query plus `minNights` (default 5). It returns
`NoteEffectsResponse` from `src/lib/filters.ts`: `metrics` (the outcome columns, `noteEffectMetrics`),
`count` (nights in view) and `notes`, one per note tag on at least `minNights` nights, in
`/api/options` order. A note has `key`, `label`, `count`, `baselineCount`, the same `filter` and
`inverseFilter` as its `/api/compare` group, and `effects`, keyed by metric. Each effect holds the
statistics below for the note's nights and their complement (`baseline`), `delta`, `lowSample`,
`interval`, the 95% Welch interval of `delta` (null with fewer than two measured nights on a side;
zero width when neither side varies), and `effect`: `higher` or `lower` when the interval leaves out
zero, `unclear` otherwise. Nights without notes are not a note and are not listed. The statistics
live in `server/statistics.ts`, without dependencies.

Statistics expose total `count`, non-null `measuredCount`, mean and median. Empty
measurements produce null statistics/deltas. Comparison efficiency averages
per-night ratios, unlike the dashboard's weighted overall efficiency. `lowSample`
is true if either the group or its complement has fewer than five measured nights;
`minNights` instead thresholds the total group count. Cohorts A and B each intersect
with all global conditions, including dates, rather than replacing them. Their
overlap counts shared night IDs once and their delta is mean A minus mean B.
Invalid JSON, unknown condition keys, reversed bounds or unsupported values return
HTTP 400. Existing loopback/origin, no-store and error-handling protections apply
to both endpoints.
