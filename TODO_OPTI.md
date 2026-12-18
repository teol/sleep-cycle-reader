# Code quality follow-ups

The estimates below cover implementation and focused regression tests. Each item can ship
independently.

## Small cleanups

- [ ] **Share the dashboard query parameters** (15 min). Extract `scopeParams()` in
      [comparison-format.ts](src/lib/comparison-format.ts) for comparisons, note effects and
      filter options. Keep dates, quality, search and applied conditions. Standalone drafts
      replace those conditions, while cohort drafts narrow them. Verify that changing journal
      sorting or pagination never triggers a new request for these views.
- [ ] **Remove the unused SQLite function** (5 min). Check for callers of `unicode_lower` in
      queries and migrations, then remove its registration in [database.ts](server/database.ts).
      Run the API tests for case-insensitive search, accented text and literal wildcards.

## Svelte components

- [ ] **Share the request lifecycle** (1–2 h). Move the repeated loading, cancellation, retry and
      stale-response handling in [ComparisonPanel](src/lib/components/ComparisonPanel.svelte) and
      [NoteEffects](src/lib/components/NoteEffects.svelte) into a small reactive Svelte module.
      Keep validation messages and focus behavior specific to each view. Test switching views
      during a request, reopening unchanged results and retrying an error.
- [ ] **Extract CSV import handling** (1 h). Move file selection, drag and drop, cancellation and
      import feedback out of [the page](src/routes/+page.svelte). Keep the page responsible for
      refreshing the dashboard and anchoring relative date ranges after a successful import.
      Verify repeat selection of the same file, failed imports and the locked state.
- [ ] **Extract night detail navigation** (1 h). Separate the selected night, pending request and
      previous/next navigation from [the page](src/routes/+page.svelte). Reuse nights already on
      the journal page. Verify rapid keyboard navigation, failed requests, switching to filters
      and focus restoration on close.

## Measure before optimizing

- [ ] **Profile pointer movement on long histories** (1–2 h). Measure `nearest()` in
      [SleepSky](src/lib/components/SleepSky.svelte) with several thousand synthetic nights.
      If the scan delays interaction, use binary search on sorted wake dates and check the
      neighboring columns. Preserve the current tie-breaking for gaps and multiple sessions
      on the same wake date. Compare pointer latency and selected nights before and after.
