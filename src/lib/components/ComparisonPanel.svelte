<script lang="ts">
  import { tick, untrack } from 'svelte';
  import * as api from '#lib/api';
  import { comparisonQuerySchema } from '#lib/contracts';
  import {
    comparisonMetrics,
    numericMetrics,
    type ComparisonGroup,
    type ComparisonMetric,
    type ComparisonRequest,
    type ComparisonResponse,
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
    refresh = 0,
    active,
    request = null,
    onrequestapplied,
  }: {
    query: string;
    refresh?: number;
    /** The panel stays mounted to keep its drafts, but only asks for data while on screen. */
    active: boolean;
    /** Compares one note on one outcome; each new object applies again. */
    request?: ComparisonRequest | null;
    /** The request is in place: it should not be applied again. */
    onrequestapplied?: () => void;
  } = $props();

  const uid = $props.id();
  const groupChoices: { value: GroupKey; label: string }[] = [
    { value: 'note', label: 'Notes' },
    { value: 'city', label: 'Cities' },
    { value: 'weather', label: 'Weather' },
    { value: 'weekday', label: 'Wake weekday' },
  ];
  let settings = $state({
    groupBy: 'note' as GroupKey,
    metric: 'quality' as ComparisonMetric,
    minNights: 1,
  });
  let a = $state<SleepFilters>({});
  let b = $state<SleepFilters>({});
  let aLabel = $state('All nights in view');
  let bLabel = $state('All nights in view');
  let response = $state<ComparisonResponse | null>(null);
  let responseKey = $state('');
  let error = $state('');
  let errorKey = $state('');
  let retry = $state(0);
  let sort = $state<ComparisonSort>('mean');
  let direction = $state<'asc' | 'desc'>('desc');
  let cohortSection: HTMLElement;
  let cohortsOpen = $state(false);
  let minimumError = $state('');
  /** Bring A and B into view once the comparison asked for has loaded, not before. */
  let reveal = $state(false);

  let params = $derived(comparisonParams(query, { ...settings, a, b }));
  let requestKey = $derived(JSON.stringify([params, refresh, retry]));
  // Gate rendering synchronously, before the effect starts the replacement request.
  let current = $derived(responseKey === requestKey ? response : null);
  let currentError = $derived(errorKey === requestKey ? error : '');
  let loading = $derived(!current && !currentError);
  let groups = $derived(current ? sortComparisonGroups(current.groups, sort, direction) : []);
  // Difference bars share one scale, centered on zero.
  let widest = $derived(Math.max(1e-9, ...groups.map((group) => Math.abs(group.delta ?? 0))));

  let applied: ComparisonRequest | null = null;
  function applyRequest(next: ComparisonRequest) {
    applied = next;
    settings.groupBy = 'note';
    settings.metric = next.metric;
    compareGroup(next);
    onrequestapplied?.();
  }
  // Before the first request: opening the panel with a request must ask for that comparison only.
  untrack(() => request && applyRequest(request));
  $effect(() => {
    const next = request;
    if (next && next !== applied) untrack(() => applyRequest(next));
  });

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
    if (!active || untrack(() => responseKey) === key) return;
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

  function setMinimum(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    minimumError = '';
    if (input.validity.valid) {
      settings.minNights = input.valueAsNumber;
      return;
    }
    // The field must never show a number other than the one the results use.
    const kept = settings.minNights.toLocaleString('en-US');
    minimumError = `Enter a whole number from 1 to 100,000. Still using ${kept}.`;
    input.value = String(settings.minNights);
  }

  function compareGroup(group: Pick<ComparisonGroup, 'label' | 'filter' | 'inverseFilter'>) {
    a = JSON.parse(JSON.stringify(group.filter));
    b = JSON.parse(JSON.stringify(group.inverseFilter));
    aLabel = group.label;
    bLabel = `All other nights (not ${group.label})`;
    reveal = true;
  }

  // The ranking above A and B is replaced while loading: scrolling earlier would lose them.
  $effect(() => {
    if (!reveal || !active || loading) return;
    reveal = false;
    void tick().then(() => {
      cohortSection?.focus({ preventScroll: true });
      cohortSection?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  function clearCohorts() {
    a = {};
    b = {};
    aLabel = 'All nights in view';
    bLabel = 'All nights in view';
  }
</script>

{#snippet statsCard(name: string, label: string, stats: MetricStats, metric: ComparisonMetric)}
  <article class="cohort-card" aria-label={`Cohort ${name}: ${label}`}>
    <h3><span class="letter">{name}</span>{label}</h3>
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
        <dd class="display">{comparisonValue(metric, stats.mean)}</dd>
      </div>
      <div>
        <dt>Median</dt>
        <dd class="display">{comparisonValue(metric, stats.median)}</dd>
      </div>
    </dl>
    {#if stats.count === 0}
      <p class="hint">No night in view matches this group.</p>
    {:else if stats.measuredCount === 0}
      <p class="hint">This outcome was not recorded on any of these nights.</p>
    {:else if stats.measuredCount < 5}
      <p class="hint">
        <span class="low-sample">Low sample</span> Fewer than 5 measured nights: read with caution.
      </p>
    {/if}
  </article>
{/snippet}

<section class="comparison-panel" aria-labelledby={`${uid}-title`}>
  <header>
    <div>
      <h1 id={`${uid}-title`} class="view-title">Compare conditions</h1>
      <p class="hint">
        How nights with a condition differ from the other nights in view. A difference is not a
        cause.
      </p>
    </div>
    <div class="settings">
      <label for={`${uid}-metric`}
        >Outcome
        <select id={`${uid}-metric`} class="control" bind:value={settings.metric}>
          {#each comparisonMetrics as metric}<option value={metric}
              >{numericMetrics[metric].label}</option
            >{/each}
        </select>
      </label>
      <label for={`${uid}-group`}
        >Group by
        <select id={`${uid}-group`} class="control" bind:value={settings.groupBy}>
          {#each groupChoices as choice}<option value={choice.value}>{choice.label}</option>{/each}
        </select>
      </label>
      <label for={`${uid}-minimum`}
        >Minimum nights per group
        <input
          id={`${uid}-minimum`}
          class="control"
          type="number"
          min="1"
          max="100000"
          step="1"
          required
          value={settings.minNights}
          onchange={setMinimum}
        />
        {#if minimumError}<span class="field-error" role="alert">{minimumError}</span>{/if}
      </label>
      <label for={`${uid}-sort`}
        >Rank by
        <select id={`${uid}-sort`} class="control" bind:value={sort}>
          <option value="mean">Mean</option><option value="median">Median</option><option
            value="delta">Difference</option
          ><option value="count">Nights</option><option value="measuredCount"
            >Measured nights</option
          >
        </select>
      </label>
      <label for={`${uid}-direction`}
        >Order
        <select id={`${uid}-direction`} class="control" bind:value={direction}
          ><option value="desc">Highest first</option><option value="asc">Lowest first</option
          ></select
        >
      </label>
    </div>
  </header>

  <div class="results" aria-busy={loading}>
    {#if loading}
      <p class="state" role="status">Comparing nights…</p>
    {:else if currentError}
      <div class="state" role="alert">
        <p>{currentError}</p>
        <button class="btn-plain" type="button" onclick={() => (retry += 1)}>Try again</button>
      </div>
    {:else if current}
      <div class="results-heading">
        <h2>
          {numericMetrics[current.metric].label} by {groupChoices
            .find((choice) => choice.value === current.groupBy)
            ?.label.toLowerCase()}
        </h2>
        <span class="hint"
          >{current.overall.measuredCount.toLocaleString('en-US')} measured of {current.overall.count.toLocaleString(
            'en-US',
          )}
          {current.overall.count === 1 ? 'night' : 'nights'} in view</span
        >
      </div>
      {#if current.overall.count === 0}
        <p class="state">No night matches the current filters. Widen them to compare conditions.</p>
      {:else if groups.length === 0}
        <p class="state">
          No group has {settings.minNights} nights or more. Lower the minimum, or group by something else.
        </p>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (The overflow region needs keyboard focus for horizontal scrolling.) -->
        <div class="table-scroll" role="region" aria-label="Condition ranking" tabindex="0">
          <table>
            <caption class="sr-only"
              >Condition groups ranked by {sort}, {direction === 'desc' ? 'highest' : 'lowest'} first.
              Differences use each group's other nights, not the overall mean.</caption
            >
            <thead
              ><tr
                ><th scope="col">Condition</th><th scope="col" class="number">Nights</th><th
                  scope="col"
                  class="number">Measured</th
                ><th scope="col" class="number">Mean</th><th scope="col" class="number">Median</th
                ><th scope="col" class="number">Other nights</th><th scope="col" class="difference"
                  >Difference</th
                ><th scope="col"><span class="sr-only">Actions</span></th></tr
              ></thead
            >
            <tbody>
              {#each groups as group (group.key)}
                <tr>
                  <th scope="row"
                    ><span class="group-label">{group.label}</span>
                    {#if group.lowSample || group.measuredCount < 5 || group.baseline.measuredCount < 5}<span
                        class="low-sample">Low sample</span
                      >{/if}
                    {#if group.measuredCount === 0}<span class="hint">Outcome not recorded</span
                      >{/if}
                  </th>
                  <td class="number">{group.count.toLocaleString('en-US')}</td><td class="number"
                    >{group.measuredCount.toLocaleString('en-US')}</td
                  >
                  <td class="number strong">{comparisonValue(current.metric, group.mean)}</td><td
                    class="number">{comparisonValue(current.metric, group.median)}</td
                  >
                  <td
                    class="number"
                    title={`${group.baseline.measuredCount.toLocaleString('en-US')} measured of ${group.baseline.count.toLocaleString('en-US')} nights`}
                    >{comparisonValue(current.metric, group.baseline.mean)}</td
                  >
                  <td class="difference"
                    ><div>
                      <span class="axis" aria-hidden="true"
                        >{#if group.delta}<i
                            class:below={group.delta < 0}
                            style:width={`${(Math.abs(group.delta) / widest) * 50}%`}
                          ></i>{/if}</span
                      >
                      <span class="amount">{comparisonDelta(current.metric, group.delta)}</span>
                    </div></td
                  >
                  <td class="action"
                    ><button
                      class="btn-plain"
                      type="button"
                      aria-label={`Compare ${group.label}`}
                      onclick={() => compareGroup(group)}>Compare</button
                    ></td
                  >
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {/if}
  </div>

  <section
    class="cohorts"
    bind:this={cohortSection}
    tabindex="-1"
    aria-labelledby={`${uid}-cohorts`}
  >
    <div class="results-heading">
      <h2 id={`${uid}-cohorts`}>A against B</h2>
      <span class="hint">Pick Compare in the table, or define both groups yourself.</span>
      <button class="text-button reset" type="button" onclick={clearCohorts}>Reset A and B</button>
    </div>
    {#if current}
      <div class="cohort-cards">
        {@render statsCard('A', aLabel, current.cohorts.a, current.metric)}
        {@render statsCard('B', bLabel, current.cohorts.b, current.metric)}
        <div class="cohort-difference">
          <span>Mean A minus mean B</span>
          <strong class="display">{comparisonDelta(current.metric, current.cohorts.delta)}</strong>
          {#if current.cohorts.a.measuredCount === 0 || current.cohorts.b.measuredCount === 0}
            <p class="hint">Both groups need recorded outcomes to calculate a difference.</p>
          {/if}
          {#if current.cohorts.overlap > 0}
            <p class="overlap-note" role="status">
              {current.cohorts.overlap.toLocaleString('en-US')}
              {current.cohorts.overlap === 1 ? 'night is' : 'nights are'} in both A and B, so the groups
              are not independent.
            </p>
          {:else}
            <p class="hint">No night is in both groups.</p>
          {/if}
        </div>
      </div>
    {:else}
      <p class="hint">
        {loading ? 'Updating A and B.' : 'A and B are unavailable until the comparison loads.'}
      </p>
    {/if}
    <details class="cohort-editors" bind:open={cohortsOpen}>
      <summary>Define A and B</summary>
      <p class="hint">
        Each side applies separately, within the filters already set for the whole window. A side
        without rules contains every night in view.
      </p>
      <div class="editor-grid">
        <div class="cohort-editor">
          <h3><span class="letter">A</span>Nights in A</h3>
          <FilterEditor
            value={a}
            onchange={(filters) => {
              a = filters;
              aLabel = 'Custom nights';
            }}
            {query}
            {refresh}
            active={active && cohortsOpen}
            idPrefix={`${uid}-a`}
            includeDates
          />
        </div>
        <div class="cohort-editor">
          <h3><span class="letter">B</span>Nights in B</h3>
          <FilterEditor
            value={b}
            onchange={(filters) => {
              b = filters;
              bLabel = 'Custom nights';
            }}
            {query}
            {refresh}
            active={active && cohortsOpen}
            idPrefix={`${uid}-b`}
            includeDates
          />
        </div>
      </div>
    </details>
  </section>

  <details class="reading">
    <summary>How to read these numbers</summary>
    <ul>
      <li>
        Each difference is the group mean minus the mean of the <strong>other nights</strong> in view,
        not the overall mean, which would include the group itself.
      </li>
      <li>
        A night with several note tags counts in each of them. A missing tag does not prove that the
        condition was absent.
      </li>
      <li>
        Nights without a recorded outcome are left out of means and medians. Low sample means fewer
        than 5 measured nights on either side. The minimum applies to the table only, not to A and
        B.
      </li>
      <li>
        Arrows show a higher or lower number, not better or worse health. “pp” means percentage
        points. Duration differences are in minutes.
      </li>
      <li>
        Schedule, location or other tags can explain a difference. Nothing here tests statistical
        significance or establishes a cause, and none of it is medical advice.
      </li>
    </ul>
  </details>
</section>

<style>
  .comparison-panel {
    padding: 14px var(--gutter) 36px;
    container-type: inline-size;
  }
  header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 14px 32px;
  }
  header > div:first-child {
    max-width: 27em;
  }
  .settings {
    display: flex;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 10px;
  }
  label {
    display: grid;
    gap: 3px;
    color: var(--ink-2);
    font-size: 12px;
  }
  .control {
    width: 100%;
    font-size: 13px;
  }
  .hint {
    color: var(--ink-2);
  }
  .field-error {
    max-width: 15em;
    color: var(--danger);
  }
  h2 {
    font-size: 15px;
    font-weight: 650;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 9px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .results-heading {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin: 26px 0 10px;
  }
  .state {
    display: grid;
    justify-items: start;
    gap: 10px;
    padding: 20px 0;
    color: var(--ink-2);
  }
  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
    white-space: nowrap;
  }
  th,
  td {
    height: 40px;
    padding: 0 12px;
    border-bottom: 1px solid var(--line);
  }
  :is(th, td):first-child {
    padding-left: 0;
  }
  :is(th, td):last-child {
    padding-right: 0;
  }
  thead th {
    height: 32px;
    border-bottom-color: var(--line-strong);
    color: var(--ink-2);
    font-weight: 550;
  }
  tbody th {
    min-width: 150px;
    font-weight: 600;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .group-label {
    margin-right: 6px;
  }
  .number {
    text-align: right;
  }
  .strong {
    font-weight: 650;
  }
  .difference {
    width: 34%;
    min-width: 240px;
    padding-left: 28px;
  }
  .difference div {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .axis {
    position: relative;
    flex: 1;
    height: 20px;
  }
  .axis::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--line-strong);
  }
  .axis i {
    position: absolute;
    left: 50%;
    top: 5px;
    height: 10px;
    border-radius: 0 4px 4px 0;
    background: var(--q-mid);
  }
  .axis i.below {
    left: auto;
    right: 50%;
    border-radius: 4px 0 0 4px;
  }
  .amount {
    min-width: 92px;
    text-align: right;
  }
  .action {
    text-align: right;
  }
  .low-sample {
    display: inline-block;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--sunken);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 550;
  }
  .cohorts {
    margin-top: 34px;
    border-top: 1px solid var(--line);
    outline: none;
  }
  .cohorts .results-heading {
    margin-top: 18px;
  }
  .reset {
    margin-left: auto;
  }
  .cohort-cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0 32px;
  }
  .cohort-card,
  .cohort-difference {
    padding: 8px 0;
  }
  .cohort-difference {
    padding-left: 32px;
    border-left: 1px solid var(--line);
    color: var(--ink-2);
  }
  .cohort-difference strong {
    display: block;
    margin: 4px 0 12px;
    color: var(--ink);
    font-size: 32px;
  }
  .letter {
    display: grid;
    place-items: center;
    flex: none;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--fill);
    color: var(--on-fill);
    font-size: 12px;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 20px;
    margin: 12px 0;
  }
  dt {
    color: var(--ink-2);
  }
  dd {
    font-weight: 600;
  }
  dd.display {
    font-size: 21px;
    font-weight: 430;
  }
  .cohort-editors,
  .reading {
    margin-top: 18px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  summary {
    font-weight: 600;
    cursor: pointer;
  }
  details > .hint {
    max-width: 44em;
    margin: 6px 0 16px;
  }
  .editor-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 28px 40px;
  }
  .cohort-editor h3 {
    margin-bottom: 12px;
  }
  .reading ul {
    display: grid;
    gap: 6px;
    max-width: 46em;
    margin-top: 10px;
    padding-left: 1.2em;
    list-style: disc;
    color: var(--ink-2);
  }
  .reading strong {
    color: var(--ink);
    font-weight: 600;
  }
  @container (max-width: 900px) {
    th,
    td {
      padding: 0 7px;
    }
    tbody th {
      min-width: 120px;
    }
    .difference {
      min-width: 190px;
      padding-left: 14px;
    }
  }
  @container (max-width: 820px) {
    .cohort-cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .cohort-difference {
      grid-column: 1 / -1;
      margin-top: 8px;
      padding: 14px 0 0;
      border-left: 0;
      border-top: 1px solid var(--line);
    }
    .editor-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @container (max-width: 460px) {
    .cohort-cards {
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
    }
    .settings {
      display: grid;
      grid-template-columns: 1fr 1fr;
      width: 100%;
      align-items: end;
    }
  }
</style>
