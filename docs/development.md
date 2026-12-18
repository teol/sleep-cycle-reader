# Development

Everything needed to run Sleep Cycle Reader from source, as a desktop application or as a local web
server, and to contribute. The [README](../README.md) is for people using the application;
[`server/README.md`](../server/README.md) describes the API in detail.

## How it fits together

```mermaid
flowchart LR
  subgraph desktop["Desktop application (Electron)"]
    window["Window<br/>Svelte interface"] -- "app:// requests,<br/>in memory" --> protocol["electron/protocol.ts"]
  end
  browser["Browser at 127.0.0.1"] -- "HTTP, loopback only" --> api
  protocol -- "inject()" --> api["Fastify API<br/>server/app.ts"]
  api --> db[("SQLite through Drizzle<br/>encrypted with a password<br/>on the desktop")]
```

| Layer    | Technology and responsibility                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| Renderer | Svelte 5, SvelteKit 3 with `adapter-static` in SPA mode; Vite 8 and TypeScript 6.                              |
| UI       | Scoped Svelte styles, shared CSS and local Lucide icons; charts and night details run in the browser.          |
| Service  | Fastify 5 provides the HTTP API and serves static assets in production.                                        |
| Storage  | Drizzle ORM over SQLite via `better-sqlite3-multiple-ciphers`, owned by the backend process.                   |
| Desktop  | Electron hosts the same service in its main process and packages it with electron-builder.                     |
| Boundary | A renderer-side HTTP adapter and shared TypeScript contracts keep Node.js and database code out of the client. |

The renderer talks to the service over HTTP rather than opening SQLite directly. In the desktop
application, requests to the private `app://` scheme are passed to Fastify in memory
(`electron/protocol.ts`): no port is opened, and the fixed origin keeps browser storage across
launches.

## Requirements

- **Node.js 22.22+ on the 22.x line or 24.11+ on the 24.x line**. The build uses tsup 9.
- **Yarn 4.18.1**, selected by `packageManager` through Corepack. Install Corepack separately if your
  Node.js distribution does not include it.
- A native build toolchain if `better-sqlite3` has no prebuilt binary for your Node.js/OS combination:
  Python and a C/C++ compiler (for example, Xcode Command Line Tools on macOS or build-essential on
  Linux).

## Desktop application from source

```sh
corepack enable
yarn install --immutable
yarn build
yarn start:electron
```

`yarn package` builds installers for the current operating system in `release/`. Packaging stops if
anything other than the application and its dependencies, such as a local export or database, would be
included.

Started from source, the application uses a separate `Sleep Cycle Reader (development)` data folder, so
unreleased migrations never touch the installed application's database. Both can be open at once.

## Local web server

The same interface also runs in a browser, served by a local process. Its database is separate from the
desktop application's, and it cannot be encrypted.

```sh
yarn dev
```

Open **http://127.0.0.1:5173**. The development API runs at **http://127.0.0.1:3210**; the frontend
proxies API requests to it. Keep both services bound to `127.0.0.1`.

If `My complete sleep data.csv` exists at the repository root, it is imported automatically at
startup. Otherwise, the app starts with an empty database: use the CSV import control in the UI to
load your Sleep Cycle export. Subsequent starts skip already-imported nights.

For a production build, where one process serves both the API and the built interface:

```sh
yarn build
yarn start
```

Open **http://127.0.0.1:3210**. A production build is still a local application, not a public
deployment configuration.

> [!WARNING]
> **Do not expose the web server to your network or the Internet.** It is a single-user,
> loopback-only tool without authentication. Keep the bind address at `127.0.0.1`; do not add a
> public reverse proxy, tunnel, or port forward.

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
working directory, so run commands from the repository root. The development frontend targets API
port `3210`; keep that default unless you also update its proxy configuration. To choose a different
startup export, quote paths containing spaces:

```sh
SLEEP_CSV_PATH='/absolute/path/to/sleep export.csv' yarn dev
```

These variables configure the web server only, not the desktop application.

## Import and data model

- The importer reads all **26 fields** of the supported Sleep Cycle export, including notes and
  less frequently recorded metrics.
- The three **Alertness** columns are optional: Sleep Cycle leaves them out of the export when no
  alertness test was ever taken, and those values are then stored as `null`.
- Percentages are stored as numeric percentage values; durations in seconds. Missing optional
  measurements remain `null`, not zero.
- Import is validated and **all-or-nothing**: an invalid row rejects the import rather than leaving
  a partially imported file.
- **Unfinished sessions** (no time in bed and a placeholder wake time) are ignored, and the import
  message reports how many. Any stored by an earlier version are removed at the next startup.
- A matching **bedtime + wake time** identifies a duplicate. Duplicates are skipped, not overwritten.
- Timestamps are kept as exported **wall-clock times**. The export has no time zone, so the app
  does not infer one or convert times. Nights are grouped by their **wake date**.
- Note strings are split on `:` (Sleep Cycle's separator) and also on `;`, `,`, `|` and newlines,
  by `noteTagLabels` in `src/lib/filters.ts`. Whitespace and case are normalized, and a repeated tag
  counts once per night. Original notes are never rewritten.
- Comparison efficiency is a mean of per-night efficiencies (excluding zero time in bed), whereas the
  Overview figure uses total time asleep / total time in bed; these can differ.

The exact rules of filters, comparisons and note effects are in [`server/README.md`](../server/README.md).

## Checks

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
changes before using them.

### README screenshots

`yarn screenshots` builds the application, imports eight months of invented nights
(`tests/fixtures/demo.ts`, always the same) and writes the light and dark screenshots of the README to
`docs/images/`. Run it again after a visible change to the interface.

## Contributing

- Use synthetic, non-personal data for tests. Keep fixture data in TypeScript (for example, strings in
  `.ts` files), not tracked `.csv` files.
- Personal exports, `data/`, SQLite files, and `.env` files are ignored by Git. **All `*.csv` files are
  ignored**, not only the default export. Never force-add real sleep data, databases, screenshots
  containing private information, or secrets.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat: …`, `fix: …`).

## Continuous integration and releases

Pull-request CI runs an immutable install, type checks, coverage tests, the production build, and
formatting checks on Ubuntu with Node.js 22 and 24, plus Chromium desktop/mobile smoke tests on
Node.js 22. It also packages the Linux application without building its installers, and runs the
desktop smoke test on it.

Every push to `main` runs the same checks, then packages and tests the application on macOS, Windows,
and Linux. If all three succeed, the installers are published as a GitHub release. The version takes its
major and minor numbers from `package.json` and its patch number from the workflow run. Pull requests
never publish. The `latest*.yml` files of a release describe its installers to the applications looking
for updates, with their checksums: do not remove them.

Dependabot checks weekly and groups the frontend/testing toolchain to keep tightly coupled Svelte,
Vite, and Vitest packages together. Security updates have a separate group.

## Known limitations

- Import targets the supported Sleep Cycle CSV layout, not arbitrary CSV or every historic or future
  export format.
- The app is local and single-user: no cloud sync, automatic backups or user accounts, and the web
  server does not encrypt its database. Imported records are not updated by duplicate imports.
- Time zones cannot be recovered from the export; travel and daylight-saving transitions may be
  ambiguous.
- Automated checks do not replace manual accessibility testing. The Intel macOS build is packaged but
  not launched by CI.
