# Sleep Cycle Reader

A private, local-first dashboard for exploring your Sleep Cycle CSV exports. Import your sleep
history, browse trends and weekday patterns, filter and sort nights, and open a night for its full
metrics and notes. No account or hosted service is required.

## Requirements

- **Node.js 22.22+ on the 22.x line, or Node.js 24.x LTS**.
- **Yarn 4.18.1**, selected by `packageManager` through Corepack. Install Corepack separately if your
  Node.js distribution does not include it.
- A native build toolchain if `better-sqlite3` has no prebuilt binary for your Node.js/OS combination:
  Python and a C/C++ compiler (for example, Xcode Command Line Tools on macOS or build-essential on
  Linux).

## Quick start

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

Run commands from the repository root so relative paths resolve consistently. The development
frontend targets API port `3210`; keep that default unless you also update its proxy configuration.
To choose a different startup export, quote paths containing spaces:

```sh
SLEEP_CSV_PATH='/absolute/path/to/sleep export.csv' yarn dev
```

## Import and data model

- The importer reads all **26 fields** in the supported Sleep Cycle export, including notes and
  less frequently recorded metrics. The night detail view makes these available without crowding
  the dashboard.
- Percentages are normalized as numeric percentage values; durations are stored in seconds.
  Missing optional measurements remain `null`, not zero.
- Import is validated and **all-or-nothing**: an invalid row rejects the import rather than leaving
  a partially imported file.
- A matching **bedtime + wake time** identifies a duplicate. Duplicates are skipped, not overwritten:
  editing other fields in a CSV and reimporting will not update the existing night.
- Timestamps are preserved as exported **wall-clock times**. The export has no timezone, so the app
  does not infer one or convert times. Nights are grouped by their **wake date**.
- The **8-hour** sleep goal is a general visualization guideline, not a personalized recommendation
  or medical advice. Sleep Cycle measurements and derived summaries are not clinical diagnoses.

## Privacy, storage, and backups

Your export is sent only to the local backend and stored in SQLite, by default at
`data/sleep.sqlite`. Application data stays on your machine: there is no telemetry, analytics,
remote font loading, or cloud sync. Installing dependencies and checking for updates still require
network access; they are separate from using the dashboard.

- **Do not expose either server to your LAN or the Internet.** This is a single-user, loopback-only
  tool, not an authenticated multi-user service. Keep the bind address at `127.0.0.1`; do not add a
  public reverse proxy, tunnel, or port-forward.
- **There is no application-level encryption at rest.** Anyone with access to the database or its
  backups can read sensitive sleep history, notes, and location fields. Use appropriate OS account,
  filesystem, and disk-encryption protections.
- Backups are manual. Stop the backend completely before copying the SQLite database to a secure
  location. Do not copy only the main database file while the process is writing: SQLite may have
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
| Storage  | Drizzle ORM over SQLite via native `better-sqlite3`, owned by the backend process.                             |
| Boundary | A renderer-side HTTP adapter and shared TypeScript contracts keep Node.js and database code out of the client. |

The renderer talks to the service over HTTP rather than opening SQLite directly. This boundary also
leaves room for a future Electron main process to host the same service on an ephemeral loopback
port. **This repository is not currently a packaged Electron application.**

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

`yarn db:generate` generates Drizzle migration artifacts when changing the schema; review generated
changes before using them. Use synthetic, non-personal data for tests. Keep fixture data in
TypeScript (for example, strings in `.ts` files), not tracked `.csv` files.

Pull-request CI runs an immutable install, type checks, coverage tests, the production build, and
formatting checks on Ubuntu with Node.js 22 and 24, plus Chromium desktop/mobile smoke tests on Node.js 22.
The workflow triggers on pull requests only, not pushes to `main`. Dependabot checks weekly and groups the
frontend/testing toolchain to keep tightly coupled Svelte, Vite, and Vitest packages together.
Security updates have a separate group.

## Limitations

- Import targets the supported Sleep Cycle CSV layout, not arbitrary CSV or every historic/future
  export format. Keep an original copy of your export.
- The app is local and single-user: no cloud sync, automatic backups, authentication, or encrypted
  database is provided. Imported records are not updated by duplicate imports.
- Timezone information cannot be recovered from the export; travel and daylight-saving transitions
  may be ambiguous. Missing measurements must not be interpreted as recorded zeros.
- Automated checks do not replace manual accessibility testing. Electron packaging and desktop
  integration are not implemented or tested yet.
