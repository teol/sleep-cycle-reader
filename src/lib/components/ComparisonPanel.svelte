<script lang="ts">
  import * as api from '#lib/api';
  import { comparisonQuerySchema } from '#lib/contracts';
  import {
    comparisonMetrics,
    numericMetrics,
    type ComparisonGroup,
    type ComparisonMetric,
    type ComparisonResponse,
    type FilterOptions,
    type GroupKey,
    type MetricStats,
    type SleepFilters,
  } from '#lib/filters';
  import {
    comparisonDelta,
    comparisonParams,
    comparisonValue,
    sortComparisonGroups,
    type ComparisonSort,
  } from '#lib/comparison-format';
  import FilterEditor from './FilterEditor.svelte';

  let {
    query,
    options,
    refresh = 0,
    onexplore,
  }: {
    query: string;
    options: FilterOptions;
    refresh?: number;
    onexplore?: (filter: SleepFilters) => void;
  } = $props();

  const uid = $props.id();
  const groupChoices: { value: GroupKey; label: string }[] = [
    { value: 'note', label: 'Notes' },
    { value: 'city', label: 'Cities' },
    { value: 'weather', label: 'Weather' },
    { value: 'weekday', label: 'Wake weekday' },
  ];
  let groupByDraft = $state<GroupKey>('note');
  let metricDraft = $state<ComparisonMetric>('quality');
  let minNightsDraft = $state<number | undefined>(1);
  let settings = $state({
    groupBy: 'note' as GroupKey,
    metric: 'quality' as ComparisonMetric,
    minNights: 1,
  });
  let a = $state<SleepFilters>({});
  let b = $state<SleepFilters>({});
  let aLabel = $state('All globally filtered nights');
  let bLabel = $state('All globally filtered nights');
  let response = $state<ComparisonResponse | null>(null);
  let responseKey = $state('');
  let error = $state('');
  let errorKey = $state('');
  let retry = $state(0);
  let sort = $state<ComparisonSort>('mean');
  let direction = $state<'asc' | 'desc'>('desc');
  let cohortSection: HTMLElement;
  let cohortsOpen = $state(false);

  let params = $derived(comparisonParams(query, { ...settings, a, b }));
  let requestKey = $derived(JSON.stringify([params, refresh, retry]));
  // Gate rendering synchronously, before the effect starts the replacement request.
  let current = $derived(responseKey === requestKey ? response : null);
  let currentError = $derived(errorKey === requestKey ? error : '');
  let loading = $derived(!current && !currentError);
  let groups = $derived(current ? sortComparisonGroups(current.groups, sort, direction) : []);

  async function load(params: string, key: string, controller: AbortController) {
    try {
      const result = await api.compare(params, controller.signal);
      if (controller.signal.aborted) return;
      response = result;
      responseKey = key;
    } catch (cause) {
      if (controller.signal.aborted) return;
      error =
        cause instanceof Error ? cause.message : 'Could not load comparisons. Please try again.';
      errorKey = key;
    }
  }

  $effect(() => {
    const key = requestKey;
    const serialized = params;
    response = null;
    responseKey = '';
    error = '';
    errorKey = '';
    const parsed = comparisonQuerySchema.safeParse(
      Object.fromEntries(new URLSearchParams(serialized)),
    );
    if (!parsed.success) {
      error = `Check the comparison and global filters: ${parsed.error.issues.map((issue) => issue.message).join(' ')}`;
      errorKey = key;
      return;
    }
    const controller = new AbortController();
    void load(serialized, key, controller);
    return () => controller.abort();
  });

  function applySettings(event: SubmitEvent) {
    event.preventDefault();
    if (
      !minNightsDraft ||
      !Number.isInteger(minNightsDraft) ||
      minNightsDraft < 1 ||
      minNightsDraft > 100000
    )
      return;
    settings = { groupBy: groupByDraft, metric: metricDraft, minNights: minNightsDraft };
  }

  function compareGroup(group: ComparisonGroup) {
    a = JSON.parse(JSON.stringify(group.filter));
    b = JSON.parse(JSON.stringify(group.inverseFilter));
    aLabel = group.label;
    bLabel = `All other nights (not ${group.label})`;
    cohortSection?.focus({ preventScroll: true });
    cohortSection?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function clearCohorts() {
    a = {};
    b = {};
    aLabel = 'All globally filtered nights';
    bLabel = 'All globally filtered nights';
  }
</script>

{#snippet statsCard(name: string, label: string, stats: MetricStats, metric: ComparisonMetric)}
  <article class="cohort-card" aria-label={`Cohort ${name}: ${label}`}>
    <div class="card-heading">
      <span class="cohort-letter">{name}</span>
      <h4>{label}</h4>
    </div>
    <dl>
      <div>
        <dt>Nights</dt>
        <dd>{stats.count.toLocaleString('en-US')}</dd>
      </div>
      <div>
        <dt>Measured</dt>
        <dd>{stats.measuredCount.toLocaleString('en-US')}</dd>
      </div>
      <div>
        <dt>Mean</dt>
        <dd>{comparisonValue(metric, stats.mean)}</dd>
      </div>
      <div>
        <dt>Median</dt>
        <dd>{comparisonValue(metric, stats.median)}</dd>
      </div>
    </dl>
    {#if stats.count === 0}
      <p class="sample-note">No nights match this cohort within the global filters.</p>
    {:else if stats.measuredCount === 0}
      <p class="sample-note">This outcome was not recorded for any matching night.</p>
    {:else if stats.measuredCount < 5}
      <p class="sample-note">
        <span class="badge">Low sample</span> Fewer than 5 measured nights; interpret cautiously.
      </p>
    {/if}
  </article>
{/snippet}

<section id="compare" class="comparison-panel" aria-labelledby={`${uid}-title`}>
  <header class="panel-heading">
    <div>
      <span class="eyebrow">PATTERNS, IN PERSPECTIVE</span>
      <h2 id={`${uid}-title`}>Compare conditions</h2>
    </div>
    <p>Look at differences between nights, not proof of what caused them.</p>
  </header>
  <form class="comparison-controls" onsubmit={applySettings}>
    <label for={`${uid}-group`}
      >Group by
      <select id={`${uid}-group`} bind:value={groupByDraft}>
        {#each groupChoices as choice}<option value={choice.value}>{choice.label}</option>{/each}
      </select>
    </label>
    <label for={`${uid}-metric`}
      >Outcome
      <select id={`${uid}-metric`} bind:value={metricDraft}>
        {#each comparisonMetrics as metric}<option value={metric}
            >{numericMetrics[metric].label}</option
          >{/each}
      </select>
    </label>
    <label for={`${uid}-minimum`}
      >Minimum nights per group
      <input
        id={`${uid}-minimum`}
        type="number"
        min="1"
        max="100000"
        step="1"
        required
        bind:value={minNightsDraft}
        aria-describedby={`${uid}-minimum-help`}
      />
    </label>
    <button type="submit" class="primary">Update comparison</button>
  </form>
  <p id={`${uid}-minimum-help`} class="hint">
    Minimum nights limits the ranking only, not A/B cohorts. Measured counts exclude missing
    outcomes.
  </p>
  <p class="scope-note">
    All groups and both cohorts intersect the current global dashboard filters, including dates and
    search. Cohort filters never widen that scope.
  </p>

  <div class="results" aria-busy={loading}>
    {#if loading}
      <div class="panel-state" role="status">
        <span class="pulse" aria-hidden="true"></span>Loading comparisons… Previous results are
        hidden while filters or data change.
      </div>
    {:else if currentError}
      <div class="panel-state" role="alert">
        <p>{currentError}</p>
        <p class="hint">No previous results are shown for these filters.</p>
        <button type="button" onclick={() => (retry += 1)}>Try again</button>
      </div>
    {:else if current}
      <div class="results-heading">
        <h3>
          {numericMetrics[current.metric].label} by {groupChoices
            .find((choice) => choice.value === current.groupBy)
            ?.label.toLowerCase()}
        </h3>
        <span class="hint"
          >{current.overall.count.toLocaleString('en-US')} nights in scope · {current.overall.measuredCount.toLocaleString(
            'en-US',
          )} measured</span
        >
      </div>
      <div class="ranking-controls">
        <label for={`${uid}-sort`}
          >Rank groups by
          <select id={`${uid}-sort`} bind:value={sort}>
            <option value="mean">Mean outcome</option><option value="median">Median outcome</option
            ><option value="delta">Difference from complement</option><option value="count"
              >Night count</option
            ><option value="measuredCount">Measured count</option>
          </select>
        </label>
        <label for={`${uid}-direction`}
          >Order
          <select id={`${uid}-direction`} bind:value={direction}
            ><option value="desc">Highest first</option><option value="asc">Lowest first</option
            ></select
          >
        </label>
      </div>
      {#if current.overall.count === 0}
        <p class="empty-state">
          No nights match the global filters. Broaden the global filters to compare conditions;
          cohort rules cannot add nights outside that scope.
        </p>
      {:else if groups.length === 0}
        <p class="empty-state">
          No groups meet the minimum of {settings.minNights} nights. Try a lower minimum or a different
          grouping.
        </p>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (The overflow region needs keyboard focus for horizontal scrolling.) -->
        <div class="table-scroll" role="region" aria-label="Condition ranking" tabindex="0">
          <table>
            <caption class="sr-only"
              >Condition groups ranked by {sort}, {direction === 'desc' ? 'highest' : 'lowest'} first.
              Differences use each group's complement, not the overall mean.</caption
            >
            <thead
              ><tr
                ><th scope="col">Condition</th><th scope="col">Nights</th><th scope="col"
                  >Measured</th
                ><th scope="col">Mean</th><th scope="col">Median</th><th scope="col"
                  >Complement mean</th
                ><th scope="col">Difference</th><th scope="col">Actions</th></tr
              ></thead
            >
            <tbody>
              {#each groups as group (group.key)}
                <tr>
                  <th scope="row"
                    ><span class="group-label">{group.label}</span>
                    {#if group.lowSample || group.measuredCount < 5 || group.baseline.measuredCount < 5}<span
                        class="badge">Low sample</span
                      >{/if}
                    {#if group.measuredCount === 0}<span class="missing-label"
                        >Outcome not recorded</span
                      >{/if}
                  </th>
                  <td>{group.count.toLocaleString('en-US')}</td><td
                    >{group.measuredCount.toLocaleString('en-US')}</td
                  >
                  <td>{comparisonValue(current.metric, group.mean)}</td><td
                    >{comparisonValue(current.metric, group.median)}</td
                  >
                  <td
                    >{comparisonValue(current.metric, group.baseline.mean)}<small
                      >{group.baseline.measuredCount.toLocaleString('en-US')} measured / {group.baseline.count.toLocaleString(
                        'en-US',
                      )} nights</small
                    ></td
                  >
                  <td class="delta">{comparisonDelta(current.metric, group.delta)}</td>
                  <td
                    ><div class="row-actions">
                      <button type="button" onclick={() => compareGroup(group)}
                        >Compare {group.label}</button
                      >
                      {#if onexplore}<button
                          type="button"
                          class="quiet"
                          onclick={() => onexplore?.(JSON.parse(JSON.stringify(group.filter)))}
                          >Explore {group.label}</button
                        >{/if}
                    </div></td
                  >
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
      <div class="reading-notes">
        <p>
          <strong>Baseline = complement.</strong> Each difference is the group mean minus the mean of
          globally filtered nights outside that group—not the overall mean, which includes the group itself.
          A missing complement has no calculable difference.
        </p>
        <p>
          Note groups can overlap because a night may carry several tags. Missing-data groups are
          retained when returned by the API. Low sample means fewer than 5 measured nights in the
          group or its complement.
        </p>
        <p>
          Arrows indicate a higher or lower number, not better or worse health. “pp” means
          percentage points; duration differences are in minutes.
        </p>
      </div>
    {/if}
  </div>

  <section
    class="cohorts"
    bind:this={cohortSection}
    tabindex="-1"
    aria-labelledby={`${uid}-cohorts`}
  >
    <div class="results-heading">
      <div>
        <h3 id={`${uid}-cohorts`}>Your A/B comparison</h3>
        <p class="hint">Pick “Compare” above, or define two independent cohorts.</p>
      </div>
      <button class="quiet" type="button" onclick={clearCohorts}>Reset both cohorts</button>
    </div>
    {#if current}
      <p class="outcome-label">Outcome: {numericMetrics[current.metric].label}</p>
      <div class="cohort-cards">
        {@render statsCard('A', aLabel, current.cohorts.a, current.metric)}
        {@render statsCard('B', bLabel, current.cohorts.b, current.metric)}
      </div>
      <div class="cohort-difference">
        <span>Mean A − mean B</span><strong
          >{comparisonDelta(current.metric, current.cohorts.delta)}</strong
        >
      </div>
      {#if current.cohorts.a.measuredCount === 0 || current.cohorts.b.measuredCount === 0}
        <p class="sample-note">
          Both cohorts need recorded outcomes before a difference can be calculated.
        </p>
      {/if}
      {#if current.cohorts.overlap > 0}
        <p class="overlap-note" role="status">
          <strong>{current.cohorts.overlap.toLocaleString('en-US')} nights overlap.</strong> The same
          nights appear in A and B, so these are not independent groups. Initially both cohorts include
          all globally filtered nights.
        </p>
      {:else}
        <p class="hint">
          Overlap: 0 nights. Disjoint cohorts still do not establish cause and effect.
        </p>
      {/if}
    {:else}
      <p class="hint">
        {loading
          ? 'Cohort results are updating.'
          : 'Cohort results are unavailable until the comparison request succeeds.'}
      </p>
    {/if}
    <details class="cohort-editors" bind:open={cohortsOpen}>
      <summary>Define independent A/B cohorts</summary>
      <p class="hint editor-help">
        Each editor applies separately. Dates and all other cohort rules intersect global filters.
        Empty rules mean all nights in the global scope; they do not imply an opposite cohort.
      </p>
      <div class="editor-grid">
        <div class="cohort-editor">
          <h4>Cohort A</h4>
          <FilterEditor
            value={a}
            onchange={(filters) => {
              a = filters;
              aLabel = 'Custom cohort A';
            }}
            {options}
            idPrefix={`${uid}-a`}
            includeDates
          />
        </div>
        <div class="cohort-editor">
          <h4>Cohort B</h4>
          <FilterEditor
            value={b}
            onchange={(filters) => {
              b = filters;
              bLabel = 'Custom cohort B';
            }}
            {options}
            idPrefix={`${uid}-b`}
            includeDates
          />
        </div>
      </div>
    </details>
  </section>
  <footer class="caution">
    <strong>Observational, not medical advice.</strong> Associations may reflect confounding factors such
    as schedule, location, or co-occurring tags. A missing tag does not prove a condition was absent.
    These summaries do not test statistical significance and cannot establish causation.
  </footer>
</section>

<style>
  .comparison-panel {
    color: var(--ink);
    background: var(--paper);
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1.5rem;
    scroll-margin-top: 1.5rem;
    margin-top: 1.5rem;
    min-width: 0;
  }
  .comparison-panel *,
  .comparison-panel *::before,
  .comparison-panel *::after {
    box-sizing: border-box;
  }
  .panel-heading {
    display: flex;
    justify-content: space-between;
    align-items: end;
    gap: 1rem;
    margin-bottom: 1.5rem;
  }
  .eyebrow {
    color: var(--muted);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.15em;
  }
  h2 {
    margin: 0.4rem 0 0;
    font-size: clamp(1.4rem, 3vw, 1.8rem);
    font-weight: 550;
    letter-spacing: -0.04em;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }
  h4 {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  p {
    line-height: 1.65;
  }
  .panel-heading p {
    max-width: 23rem;
    margin: 0;
    color: var(--muted);
    font-size: 0.8125rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    color: var(--muted);
    font-size: 0.75rem;
  }
  select,
  input {
    width: 100%;
    min-width: 0;
    min-height: 2.5rem;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    padding: 0.5rem 0.65rem;
    color: var(--ink);
    background: var(--surface);
    font: inherit;
  }
  button {
    min-height: 2.5rem;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    padding: 0.5rem 0.8rem;
    color: var(--ink);
    background: var(--surface);
    font: inherit;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }
  button:hover {
    background: var(--surface-hover);
  }
  :is(input, select, button, summary, .table-scroll):focus-visible {
    outline: 2px solid var(--violet);
    outline-offset: 3px;
  }
  .primary {
    background: var(--accent-soft);
    border-color: var(--violet);
  }
  .quiet {
    background: var(--surface-alt);
    font-weight: 400;
  }
  .comparison-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1fr) auto;
    gap: 0.8rem;
    align-items: end;
  }
  .hint {
    color: var(--muted);
    font-size: 0.75rem;
    line-height: 1.65;
  }
  .scope-note {
    color: var(--muted);
    padding: 0.8rem 1rem;
    background: var(--surface-alt);
    border-radius: 0.6rem;
    font-size: 0.75rem;
  }
  .results-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin: 1.25rem 0;
  }
  .results-heading p {
    margin: 0.35rem 0 0;
  }
  .ranking-controls {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .table-scroll {
    max-width: 100%;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: 0.65rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
    font-size: 0.75rem;
  }
  th,
  td {
    padding: 0.85rem;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
    font-variant-numeric: tabular-nums;
  }
  thead th {
    background: var(--surface-alt);
    color: var(--muted);
    font-weight: 500;
    white-space: nowrap;
  }
  tbody th {
    min-width: 11rem;
    max-width: 20rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  tbody td {
    white-space: nowrap;
  }
  tbody tr:last-child :is(th, td) {
    border-bottom: 0;
  }
  tbody tr:hover {
    background: var(--surface-hover);
  }
  .group-label {
    display: block;
    margin-bottom: 0.35rem;
  }
  .badge {
    display: inline-block;
    color: var(--ink);
    background: var(--accent-soft);
    border: 1px solid var(--border);
    padding: 0.2rem 0.4rem;
    border-radius: 0.3rem;
    font-size: 0.625rem;
    font-weight: 500;
  }
  .missing-label,
  td small {
    display: block;
    color: var(--muted);
    font-size: 0.625rem;
    margin-top: 0.4rem;
    font-weight: 400;
  }
  .delta {
    color: var(--ink);
  }
  .row-actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.4rem;
  }
  .row-actions button {
    white-space: normal;
    min-width: 9rem;
    max-width: 18rem;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .reading-notes {
    color: var(--muted);
    font-size: 0.75rem;
    margin-top: 1rem;
  }
  .reading-notes p {
    margin: 0.5rem 0;
  }
  .reading-notes strong {
    color: var(--ink);
    font-weight: 500;
  }
  .cohorts {
    margin-top: 1.5rem;
    padding-top: 0.25rem;
    border-top: 1px solid var(--border);
  }
  .outcome-label {
    color: var(--muted);
    font-size: 0.75rem;
  }
  .cohort-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem;
  }
  .cohort-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 0.75rem;
    padding: 1rem;
  }
  .card-heading {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .cohort-letter {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.8rem;
    height: 1.8rem;
    border-radius: 0.5rem;
    background: var(--accent-soft);
    color: var(--ink);
    font-size: 0.75rem;
    font-weight: 700;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    margin: 1.2rem 0 0;
  }
  dt {
    color: var(--muted);
    font-size: 0.6875rem;
  }
  dd {
    margin: 0.3rem 0 0;
    color: var(--ink);
    font-size: 1.125rem;
    font-variant-numeric: tabular-nums;
  }
  .cohort-difference {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem;
    margin-top: 0.75rem;
    border-radius: 0.6rem;
    background: var(--surface-alt);
    font-size: 0.8125rem;
  }
  .sample-note,
  .overlap-note {
    color: var(--muted);
    font-size: 0.75rem;
  }
  .overlap-note {
    border-left: 3px solid var(--violet);
    background: var(--accent-soft);
    color: var(--ink);
    padding: 0.75rem 1rem;
    border-radius: 0.3rem;
  }
  .cohort-editors {
    margin-top: 1rem;
    border: 1px solid var(--border);
    border-radius: 0.65rem;
    background: var(--surface);
  }
  summary {
    padding: 1rem;
    cursor: pointer;
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .editor-help {
    padding: 0 1rem;
    margin-top: 0;
  }
  .editor-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    padding: 0 1rem 1rem;
  }
  .cohort-editor {
    min-width: 0;
  }
  .cohort-editor h4 {
    margin: 0 0 1rem;
  }
  .panel-state,
  .empty-state {
    color: var(--muted);
    background: var(--surface-alt);
    padding: 1.5rem;
    border-radius: 0.65rem;
    font-size: 0.8125rem;
    line-height: 1.65;
  }
  .pulse {
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    margin-right: 0.4rem;
    background: var(--violet);
  }
  .caution {
    color: var(--muted);
    font-size: 0.75rem;
    line-height: 1.7;
    margin-top: 1.5rem;
    border-top: 1px solid var(--border);
    padding-top: 1rem;
  }
  .caution strong {
    color: var(--ink);
    font-weight: 500;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  @media (max-width: 1100px) {
    .editor-grid {
      grid-template-columns: 1fr;
    }
    .cohort-editor + .cohort-editor {
      border-top: 1px solid var(--border);
      padding-top: 1rem;
    }
  }
  @media (max-width: 760px) {
    .comparison-panel {
      padding: 1rem;
    }
    .panel-heading {
      display: block;
    }
    .panel-heading p {
      margin-top: 0.75rem;
    }
    .comparison-controls {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 480px) {
    .comparison-controls,
    .cohort-cards {
      grid-template-columns: 1fr;
    }
    .ranking-controls {
      justify-content: stretch;
    }
    .ranking-controls label {
      flex: 1;
      min-width: 7rem;
    }
    .cohort-difference {
      flex-direction: column;
      gap: 0.4rem;
    }
  }
</style>
