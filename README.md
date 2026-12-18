# Sleep Cycle Reader

A private, local-first dashboard for exploring your Sleep Cycle CSV exports. Import your sleep
history, browse trends and weekday patterns, filter and sort nights, and open a night for its full
metrics and notes. No account or hosted service is required.

Use it as a **desktop application** on macOS, Windows, or Linux, or run it from source as a
**local web server**.

## Desktop application

Download the installer for your system from the
[latest release](https://github.com/teol/sleep-cycle-reader/releases/latest), then import your Sleep
Cycle CSV export from the dashboard. Node.js is not required.

| System                | File                                                              |
| --------------------- | ----------------------------------------------------------------- |
| macOS (Apple Silicon) | `…-mac-arm64.dmg`                                                 |
| macOS (Intel)         | `…-mac-x64.dmg`                                                   |
| Windows (x64)         | `…-win-x64.exe`                                                   |
| Linux (x64)           | `…-linux-amd64.deb` (Debian, Ubuntu) or `…-linux-x86_64.AppImage` |

**The installers are not signed with a paid developer certificate**, so your system warns you the
first time. Compare the file with `SHA256SUMS` in the release if you want to check the download.

- **macOS:** open the application once and dismiss the warning, then choose **Open Anyway** in
  **System Settings → Privacy & Security**.
- **Windows:** in the SmartScreen window, choose **More info**, then **Run anyway**.
- **Linux:** prefer the `.deb` on Ubuntu 24.04 and later, whose security restrictions can prevent
  AppImages from starting. Make an AppImage executable with `chmod +x` before opening it.

The desktop application opens no network port. Its database is separate from the web server's and
starts empty.

### Password

Open **Settings** and choose **Set a password…** to encrypt the whole sleep database. The application
then asks for the password each time it opens, and nothing can be read before. On macOS, where the
application keeps running without a window, closing the window locks it too. You can also choose **Lock
now**, or lock after 5, 15 or 60 minutes without using the application.

- **Nobody can recover a forgotten password.** The locked screen then lets you start again with an empty
  database, and import your export again. The encrypted one stays in the data folder as
  `sleep-locked-<date>.sqlite`, sometimes with a `sleep-locked-<date>.sqlite-wal` file that holds its
  latest nights. To try it again:
  1. Quit the application completely (on macOS, **Quit** from the menu, not only the window).
  2. Move `sleep.sqlite` and any `sleep.sqlite-wal` and `sleep.sqlite-shm` out of the folder, and keep
     them: they hold the nights imported since.
  3. Copy `sleep-locked-<date>.sqlite` as `sleep.sqlite` and, if it exists,
     `sleep-locked-<date>.sqlite-wal` as `sleep.sqlite-wal`. Never mix in a `-wal` file from another
     database, and leave out the `-shm` file: SQLite rebuilds it.
- **Only the database is encrypted.** Your CSV exports and any earlier backups stay readable: delete
  them, or keep them somewhere safe. Traces of the previous database may also remain in the free space of
  the disk, which only full-disk encryption (FileVault, BitLocker, LUKS) covers.
- A password protects the files, not a running session: a malicious program on your computer can read
  what an unlocked application shows.

The database is encrypted with AEGIS-256, which also detects modifications. Its key is derived from the
password with Argon2id (256 MiB, 3 passes), so each guess is slow and expensive; this is also why
unlocking takes a moment. Versions older than this feature cannot open an encrypted database.

### Updates

Open **Settings** (the gear button, or `Ctrl`/`Cmd`+`,`) and choose **Check for updates**. Nothing is
downloaded or installed until you ask for it, and your sleep data is kept.

| System                    | What happens                                                             |
| ------------------------- | ------------------------------------------------------------------------ |
| Windows, Linux (AppImage) | The application downloads the new version, then restarts into it.        |
| Linux (`.deb`)            | The same, after your system asks for an administrator password.          |
| macOS                     | The release page opens in your browser: replace the application by hand. |

macOS only lets an application replace itself when it is signed with an Apple developer certificate,
which this project does not have. **Check when the application opens** is off by default; when it is on
and a new version exists, the gear button shows a dot. Versions 0.1.5 and earlier have no update
check: install a newer release over them once.

An AppImage whose file name contains a version, as in the releases, is replaced by a file named after
the new version, so a shortcut to the old file stops working. Rename it without a version number, for
example `Sleep-Cycle-Reader.AppImage`, to keep the same name after each update.

## Run from source

### Requirements

- **Node.js 22.22+ on the 22.x line, or Node.js 24.x LTS**.
- **Yarn 4.18.1**, selected by `packageManager` through Corepack. Install Corepack separately if your
  Node.js distribution does not include it.
- A native build toolchain if `better-sqlite3` has no prebuilt binary for your Node.js/OS combination:
  Python and a C/C++ compiler (for example, Xcode Command Line Tools on macOS or build-essential on
  Linux).

### Quick start

From the repository root:

```sh
corepack enable
yarn install --immutable
yarn dev
```

Open **http://127.0.0.1:5173**. The development API runs at **http://127.0.0.1:3210**; the frontend
proxies API requests to it. Keep both services bound to `127.0.0.1`.

If `My complete sleep data.csv` exists at the repository root, it is imported automatically at
startup. Otherwise, the app starts with an empty database: use the CSV import control in the UI to
load your Sleep Cycle export. Subsequent starts skip already-imported nights.

### Production build

```sh
yarn build
yarn start
```

Open **http://127.0.0.1:3210**. One local backend process serves both the API and the built static
frontend. A production build is still a local application, not a public deployment configuration.

### Configuration

The backend reads environment variables from its process. **`.env` files are not loaded
automatically**; `.env.example` documents the supported settings. Use a shell environment prefix,
for example on macOS/Linux:

```sh
PORT=3210 DATABASE_PATH=./data/sleep.sqlite SLEEP_CSV_PATH='' yarn dev
```

| Variable         | Default                      | Purpose                                                      |
| ---------------- | ---------------------------- | ------------------------------------------------------------ |
| `PORT`           | `3210`                       | Backend HTTP port.                                           |
| `DATABASE_PATH`  | `data/sleep.sqlite`          | Local SQLite database path.                                  |
| `SLEEP_CSV_PATH` | `My complete sleep data.csv` | CSV to import at startup; an empty value disables this step. |

Default paths are relative to the project directory; relative paths you set yourself follow the
working directory, so run commands from the repository root. The development
frontend targets API port `3210`; keep that default unless you also update its proxy configuration.
To choose a different startup export, quote paths containing spaces:

```sh
SLEEP_CSV_PATH='/absolute/path/to/sleep export.csv' yarn dev
```

### Desktop application from source

```sh
yarn build
yarn start:electron
```

`yarn package` builds installers for the current operating system in `release/`. Packaging stops if
anything other than the application and its dependencies, such as a local export or database, would be
included. The environment variables above configure the web server only.

Started from source, the application uses a separate `Sleep Cycle Reader (development)` data folder, so
unreleased migrations never touch the installed application's database. Both can be open at once.

## Explore and compare

- **Overview** draws every night as one bar on the clock, from bedtime to wake time, over a sky that
  follows the hours. Bar color shows sleep quality. Rare sessions outside the hours of most nights,
  such as naps, are cut at the edge of the chart and counted below it.
- **Journal** lists nights with sorting and paging.
- **Trends** plots time asleep and quality on the same dates, and averages by wake day. Histories
  longer than 45 nights also get a 14-day average.
  Below, **All measurements** draws the charts of the Sleep Cycle statistics tab: regularity, bedtime,
  wake time, quality, time in bed, time asleep, time to fall asleep, snoring, breathing disruptions,
  coughing, noise, steps and light. Group them by day, week or month, or fit all nights in view.
  Pointing at one chart shows the same date in every other; choosing a month or a week looks closer,
  and choosing a day opens its night. Dashed lines are averages of the dates shown. These charts count
  one sleep per wake date, the longest, so a nap does not shift the averages.
- **Compare** ranks recorded conditions and compares two groups of nights.
- **Effects** shows, for each note, how its nights differ from the others in quality, time asleep,
  time to fall asleep, regularity and snoring.

Choose a night anywhere to open its details beside the view; the left and right arrow keys move to the
previous or next night, and Escape closes the panel. Date, quality, search and advanced filters apply
to all views. Import with the button, or by dropping the CSV file in the window. In the desktop
application, the menu bar also offers import (`Ctrl`/`Cmd`+`O`), search (`F`), the views (`1` to `5`),
settings (`,`) and the update check.

Use the **Color theme** buttons in the top bar to choose Light or Dark. Until you do, the theme follows
your operating system, including changes while the application is open. An explicit preference is saved in browser
storage; no preference or health data is sent to a remote service.

### Advanced filters

Open **Filters** to combine recorded note tags (any or all), exclusions, cities, weather,
recording status, wake weekdays, snoring detection, and bedtime/wake-time windows. Time windows can
cross midnight. Add inclusive measurement bounds for sleep duration, quality, regularity, snoring,
steps, temperature, pressure, noise, light, breathing, movements, alertness, and the other available
numeric measurements. The form displays hours/minutes/hPa but stores the original seconds/Pa.

Draft changes take effect only after **Apply filters**. Numeric bounds require a recorded value;
missing values never count as zero. Each rule intersects the main date, quality, and text filters.
Choices and their counts follow every other filter, including rules you have not applied yet: with the
last 30 days selected, only the cities of those nights are listed. A list ignores its own
selected values, so alternatives stay available. Counts under **Exclude** are the nights each exclusion removes.

Sleep Cycle note strings are split on `:` (and common separators `;`, `,`, `|`, or newlines).
Surrounding whitespace and case are normalized, and a repeated tag counts once per night. Original
notes are never rewritten. A colon inside a free-text note will therefore also create separate tags.

### Compare conditions

Open **Compare** in the navigation. Group nights by note, city, weather, or wake weekday;
choose an outcome and minimum group size; rank by mean, median, difference, or sample size. Each
group is compared with its **complement**: other nights within the same global filter scope, not an
overall mean that includes the group itself. Note groups may overlap with each other.

Choose **Compare [condition]** for a ready-made with/without-recorded-condition comparison, or
expand **Define A and B** to combine separate conditions and date ranges for A and B.
Both cohorts intersect the global filters; to compare two periods, leave the global date range wide
enough for both. Shared nights are explicitly counted as overlap. Empty cohort rules mean all nights
in the global scope, not an automatic opposite cohort.

Counts and measured counts are separate. Missing outcomes are excluded from means and medians.
Groups with fewer than five measured nights on either side are marked **Low sample**, not hidden.
Percentage differences use percentage points (`pp`); duration differences use minutes. Comparison
efficiency is a mean of per-night efficiencies (excluding zero time in bed), whereas the dashboard
KPI uses total time asleep / total time in bed; these can differ.

**These are descriptive associations, not causal or medical conclusions.** A missing tag does not
prove a condition was absent; other tags, location, season, and schedule can confound comparisons.
Compare does not test statistical significance.

### Note effects

Open **Effects** to see every note on at least five nights (change the minimum if you like) against
the other nights in view, one column per outcome. A difference is marked **Better** or **Worse** only
when its 95% interval leaves out zero; the others are faded as **No clear effect**. Choose a difference
to open it in **Compare**, or choose a note in a night's details to find its row. With many notes, a
few differences can look clear by chance, and notes recorded together share their effects.

## Import and data model

- The importer reads all **26 fields** in the supported Sleep Cycle export, including notes and
  less frequently recorded metrics. The night detail view makes these available without crowding
  the dashboard.
- The three **Alertness** columns are optional: Sleep Cycle leaves them out of the export when no
  alertness test was ever taken, and those values are then stored as `null`.
- Percentages are normalized as numeric percentage values; durations are stored in seconds.
  Missing optional measurements remain `null`, not zero.
- Import is validated and **all-or-nothing**: an invalid row rejects the import rather than leaving
  a partially imported file.
- **Unfinished sessions** (no time in bed and a placeholder wake time) are ignored, and the import
  message reports how many. Any stored by an earlier version are removed at the next startup.
- A matching **bedtime + wake time** identifies a duplicate. Duplicates are skipped, not overwritten:
  editing other fields in a CSV and reimporting will not update the existing night.
- Timestamps are preserved as exported **wall-clock times**. The export has no timezone, so the app
  does not infer one or convert times. Nights are grouped by their **wake date**.
- The **8-hour** sleep goal is a general visualization guideline, not a personalized recommendation
  or medical advice. Sleep Cycle measurements and derived summaries are not clinical diagnoses.

## Privacy, storage, and backups

Your export is sent only to the local backend and stored in SQLite. The web server uses
`data/sleep.sqlite` by default. The desktop application uses `sleep.sqlite` in its data folder, which
uninstalling does not remove:

| System  | Desktop data folder                                 |
| ------- | --------------------------------------------------- |
| macOS   | `~/Library/Application Support/Sleep Cycle Reader/` |
| Windows | `%APPDATA%\Sleep Cycle Reader\`                     |
| Linux   | `~/.config/Sleep Cycle Reader/`                     |

Application data stays on your machine: there is no telemetry, analytics, remote font
loading, or cloud sync. The desktop application contacts GitHub only to check for and download
updates, when you ask it to or if you turned on the check at startup. GitHub then sees your IP address,
as for any download, but no sleep data and no identifier of your installation.

- **Do not expose either server to your LAN or the Internet.** This is a single-user, loopback-only
  tool, not an authenticated multi-user service. Keep the bind address at `127.0.0.1`; do not add a
  public reverse proxy, tunnel, or port-forward.
- **The database is not encrypted until you [set a password](#password)**, which only the desktop
  application offers. Without one, anyone with access to the database or its backups can read sensitive
  sleep history, notes, and location fields. Use appropriate OS account, filesystem, and disk-encryption
  protections.
- Backups are manual. Stop the backend or quit the desktop application completely before copying the
  SQLite database to a secure location. Do not copy only the main database file while the process is writing: SQLite may have
  companion journal/WAL files. Restore a backup only while the backend is stopped as well.
- Personal exports, `data/`, SQLite files, and `.env` files are ignored by Git. **All `*.csv` files
  are ignored**, not only the default export. Do not force-add real sleep data, databases, screenshots
  containing private information, or secrets to a contribution.

## Design

| Layer    | Technology and responsibility                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| Renderer | Svelte 5, SvelteKit 3 with `adapter-static` in SPA mode; Vite 8 and TypeScript 6.                              |
| UI       | Tailwind CSS 4, DaisyUI 5, and local Lucide icons; charts and night details run in the browser.                |
| Service  | Fastify 5 provides the HTTP API and serves static assets in production.                                        |
| Storage  | Drizzle ORM over SQLite via `better-sqlite3-multiple-ciphers`, owned by the backend process.                   |
| Desktop  | Electron hosts the same service in its main process and packages it with electron-builder.                     |
| Boundary | A renderer-side HTTP adapter and shared TypeScript contracts keep Node.js and database code out of the client. |

The renderer talks to the service over HTTP rather than opening SQLite directly. In the desktop
application, requests to the private `app://` scheme are passed to Fastify in memory
(`electron/protocol.ts`): no port is opened, and the fixed origin keeps browser storage across
launches.

## Development and validation

```sh
yarn check          # Svelte and TypeScript checks, including the backend
yarn test           # Run the Vitest suite once
yarn test:watch     # Interactive test runner
yarn test:coverage  # Tests with V8 coverage
yarn build          # Build the SPA and backend
yarn format:check   # Verify formatting
yarn format         # Apply formatting
```

Browser smoke tests exercise a production build with synthetic records on desktop and mobile:

```sh
yarn build
yarn playwright install chromium
yarn test:e2e
```

The test backend uses an isolated in-memory database and disables automatic import; it never reads
your export or writes to your real database. Screenshots and traces contain synthetic records only
and are ignored by Git.

The desktop smoke test imports synthetic records into a temporary profile and restarts the
application. Set `ELECTRON_APP_PATH` to test a packaged executable instead of the local build:

```sh
yarn build
yarn test:electron
```

`yarn db:generate` generates Drizzle migration artifacts when changing the schema; review generated
changes before using them. Use synthetic, non-personal data for tests. Keep fixture data in
TypeScript (for example, strings in `.ts` files), not tracked `.csv` files.

Pull-request CI runs an immutable install, type checks, coverage tests, the production build, and
formatting checks on Ubuntu with Node.js 22 and 24, plus Chromium
desktop/mobile smoke tests on Node.js 22. It also packages the Linux application without building its
installers, and runs the desktop smoke test on it.

Every push to `main` runs the same checks, then packages and tests the application on macOS, Windows,
and Linux. If all three succeed, the installers are published as a GitHub release. The version takes its
major and minor numbers from `package.json` and its patch number from the workflow run. Pull requests
never publish. The `latest*.yml` files of a release describe its installers to the applications looking
for updates, with their checksums: do not remove them.

Dependabot checks weekly and groups the frontend/testing toolchain to keep tightly coupled Svelte, Vite, and Vitest packages together.
Security updates have a separate group.

## Limitations

- Import targets the supported Sleep Cycle CSV layout, not arbitrary CSV or every historic/future
  export format. Keep an original copy of your export.
- The app is local and single-user: no cloud sync, automatic backups or user accounts are provided, and
  the web server does not encrypt its database. Imported records are not updated by duplicate imports.
- Timezone information cannot be recovered from the export; travel and daylight-saving transitions
  may be ambiguous. Missing measurements must not be interpreted as recorded zeros.
- Automated checks do not replace manual accessibility testing. The Intel macOS
  build is packaged but not launched by CI.
