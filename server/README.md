# Local backend

Run all commands from the **repository root**. Runtime migrations are loaded from
`process.cwd()/drizzle`, including when running `node dist/index.js`. Keep the
committed `drizzle/` directory alongside the deployment and its writable data directory.
Generate schema changes with `yarn db:generate`; startup applies committed migrations
using Drizzle's better-sqlite3 migrator. SQLite uses WAL and is closed with Fastify.

`createApp({ databasePath, csvPath?, staticDir?, logger?, appPort? })` in `server/app.ts`
returns a ready Fastify instance for `inject()`. It does not import anything unless
`csvPath` is explicitly provided. `databasePath` defaults to `data/sleep.sqlite`;
`:memory:` is useful for tests. Call `app.close()` to release the database.

The executable reads `PORT` (default `3210`), `DATABASE_PATH`, and `SLEEP_CSV_PATH`.
When `SLEEP_CSV_PATH` is unset, it imports the root `My complete sleep data.csv` only
if present. Set `SLEEP_CSV_PATH=''` to disable startup import, even if that file exists.
A nonempty value selects an explicit CSV path; an invalid/missing file is a startup error.
Whitespace-only paths are invalid. It serves
`build/` if `build/index.html` exists. `HOST`, if set, must be a loopback name/address;
the listener always binds IPv4 `127.0.0.1`. SIGINT and SIGTERM close the application.

Requests require a loopback Host. Browser Origins must use a loopback host and port
3210 (or configured `PORT`/`appPort`) or 5173; no CORS is enabled. Uploads additionally
require `X-Requested-With: sleep-cycle-reader`, and exactly one multipart file, at
most 16 MiB. CSV records are limited to 64 KiB. No request, CSV content, or file-path
logging is enabled by default. API responses use `Cache-Control: no-store`.

CSV imports require all 26 named columns (reordering and extra columns are allowed),
validate every row, and insert atomically. IDs hash the original validated bedtime
and wake-time pair. Existing IDs are skipped, never overwritten. Optional empty or
em-dash fields become null (notes remain a string). Timestamp values are wall-clock
strings, not UTC instants: stored duration values remain authoritative across DST.
Two-digit years are accepted only in wake-window fields and are expanded to 20YY.

Dashboard summaries, trends and weekday groups use the full filtered set, not just
the current page. Dates and weekdays use the wake date, weeks start Monday (day 0),
nullable averages ignore missing values, and efficiency is total asleep / total in
bed. The sleep goal is 28,800 seconds. The dataset range is always global. Pages
clamp to the last available page (empty results are page 1 of 1); all sorts use ID as
a deterministic tie-breaker. Search matches literal, case-insensitive notes/city
substrings, including literal `%`, `_`, and backslash.
