<script lang="ts">
  import { tick, untrack } from 'svelte';
  import * as api from '#lib/api';
  import { noteEffectsQuerySchema } from '#lib/contracts';
  import {
    numericMetrics,
    type MetricEffect,
    type NoteEffect,
    type NoteEffectMetric,
    type NoteEffectsResponse,
  } from '#lib/filters';
  import {
    comparable,
    comparisonDelta,
    comparisonInterval,
    effectTone,
    effectVerdict,
    noteEffectsParams,
  } from '#lib/comparison-format';

  let {
    query,
    refresh = 0,
    active,
    onopen,
    focus = null,
  }: {
    query: string;
    refresh?: number;
    /** The view stays mounted once opened, but only asks for data while on screen. */
    active: boolean;
    /** Opens the comparison of this note on this outcome. */
    onopen: (note: NoteEffect, metric: NoteEffectMetric) => void;
    /** A note to bring into view; each new object applies again. */
    focus?: { value: string; label: string } | null;
  } = $props();

  const uid = $props.id();
  let minNights = $state(5);
  let minimumError = $state('');
  let response = $state<NoteEffectsResponse | null>(null);
  let responseKey = $state('');
  let error = $state('');
  let errorKey = $state('');
  let retry = $state(0);

  let params = $derived(noteEffectsParams(query, minNights));
  let requestKey = $derived(JSON.stringify([params, refresh, retry]));
  let current = $derived(responseKey === requestKey ? response : null);
  let currentError = $derived(errorKey === requestKey ? error : '');
  let loading = $derived(!current && !currentError);
  let rows: Record<string, HTMLElement> = {};
  /** The last focus request that found its row, so that later answers do not move the focus. */
  let shown: typeof focus = null;
  let unlisted = $derived(
    focus && current?.notes.every((note) => note.key !== focus.value) ? focus.label : '',
  );

  $effect(() => {
    const target = focus;
    if (!target || target === shown || !current?.notes.some((note) => note.key === target.value))
      return;
    shown = target;
    void tick().then(() => {
      const row = rows[target.value];
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'center' });
    });
  });

  async function load(params: string, key: string, controller: AbortController) {
    try {
      const result = await api.noteEffects(params, controller.signal);
      if (controller.signal.aborted) return;
      response = result;
      responseKey = key;
    } catch (cause) {
      if (controller.signal.aborted) return;
      error =
        cause instanceof Error ? cause.message : 'Could not load note effects. Please try again.';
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
    const parsed = noteEffectsQuerySchema.safeParse(
      Object.fromEntries(new URLSearchParams(serialized)),
    );
    if (!parsed.success) {
      error = `Check the global filters: ${parsed.error.issues.map((issue) => issue.message).join(' ')}`;
      errorKey = key;
      return;
    }
    const controller = new AbortController();
    void load(serialized, key, controller);
    return () => controller.abort();
  });

  /**
   * Browsers scroll a focused cell into view without knowing that the note column stays on top of
   * the others: after they have, move the cell out from under it.
   */
  function clearOfNotes(event: FocusEvent) {
    const scroller = event.currentTarget as HTMLElement;
    const cell = event.target as HTMLElement;
    const note = cell.closest('tr')?.querySelector('th');
    if (!note || note === cell) return;
    requestAnimationFrame(() => {
      const hidden = note.getBoundingClientRect().right - cell.getBoundingClientRect().left;
      if (hidden > 0) scroller.scrollLeft -= hidden;
    });
  }

  function setMinimum(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    minimumError = '';
    if (input.validity.valid) {
      minNights = input.valueAsNumber;
      return;
    }
    // The field must never show a number other than the one the results use.
    const kept = minNights.toLocaleString('en-US');
    minimumError = `Enter a whole number from 1 to 100,000. Still using ${kept}.`;
    input.value = String(minNights);
  }

  const verdict = (note: NoteEffect, metric: NoteEffectMetric) =>
    effectVerdict(metric, note.effects[metric], note.baselineCount);

  function describe(note: NoteEffect, metric: NoteEffectMetric): string {
    const effect = note.effects[metric];
    const interval =
      effect.interval === null
        ? ''
        : `, 95% interval ${comparisonInterval(metric, effect.interval)}`;
    return `Compare ${note.label} on ${numericMetrics[metric].label}: ${comparisonDelta(metric, effect.delta)}, ${verdict(note, metric)}${interval}`;
  }
</script>

<section class="effects-panel" aria-labelledby={`${uid}-title`}>
  <header>
    <div>
      <h1 id={`${uid}-title`} class="view-title">Note effects</h1>
      <p class="hint">
        How nights with each note differ from the other nights in view. A note that goes with a
        difference does not cause it, and notes often come together on the same nights.
      </p>
    </div>
    <div class="settings">
      <label for={`${uid}-minimum`}
        >Minimum nights per note
        <input
          id={`${uid}-minimum`}
          class="control"
          type="number"
          min="1"
          max="100000"
          step="1"
          required
          value={minNights}
          onchange={setMinimum}
        />
        {#if minimumError}<span class="field-error" role="alert">{minimumError}</span>{/if}
      </label>
    </div>
  </header>

  <div class="results" aria-busy={loading}>
    {#if loading}
      <p class="state" role="status">Comparing notes…</p>
    {:else if currentError}
      <div class="state" role="alert">
        <p>{currentError}</p>
        <button class="btn-plain" type="button" onclick={() => (retry += 1)}>Try again</button>
      </div>
    {:else if current}
      <div class="results-heading">
        <h2>Difference with the other nights</h2>
        <span class="hint"
          >{current.notes.length.toLocaleString('en-US')}
          {current.notes.length === 1 ? 'note' : 'notes'} in {current.count.toLocaleString('en-US')}
          {current.count === 1 ? 'night' : 'nights'} in view</span
        >
        <ul class="legend" aria-label="Legend">
          <li class="better">Better</li>
          <li class="worse">Worse</li>
          <li class="unclear">No clear effect</li>
        </ul>
      </div>
      {#if unlisted}
        <p class="state unlisted" role="status">
          {unlisted} is on fewer than {minNights.toLocaleString('en-US')} nights in view. Lower the minimum
          to see its effect.
        </p>
      {/if}
      {#if current.count === 0}
        <p class="state">No night matches the current filters. Widen them to see note effects.</p>
      {:else if current.notes.length === 0}
        <p class="state">
          No note is on {minNights.toLocaleString('en-US')}
          {minNights === 1 ? 'night' : 'nights'} or more. Lower the minimum, or widen the filters.
        </p>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (The overflow region needs keyboard focus for horizontal scrolling.) -->
        <div
          class="table-scroll"
          role="region"
          aria-label="Differences by note"
          tabindex="0"
          onfocusin={clearOfNotes}
        >
          <table>
            <caption class="sr-only"
              >Each note against the other nights in view: the difference of means for each outcome,
              and whether its 95% interval leaves out zero. Select a difference to compare it.</caption
            >
            <thead>
              <tr>
                <th scope="col">Note</th>
                <th scope="col" class="number">Nights</th>
                {#each current.metrics as metric (metric)}
                  <th scope="col" class="number">{numericMetrics[metric].label}</th>
                {/each}
              </tr>
            </thead>
            <tbody>
              {#each current.notes as note (note.key)}
                {@const openable = comparable(note)}
                <tr class:focused={focus?.value === note.key}>
                  <th scope="row" tabindex="-1" bind:this={rows[note.key]}>
                    <span class="note-label" title={note.label}>{note.label}</span>
                    {#if !openable}<span class="too-long">Too long to open in Compare</span>{/if}
                  </th>
                  <td class="number">{note.count.toLocaleString('en-US')}</td>
                  {#each current.metrics as metric (metric)}
                    {@const effect = note.effects[metric]}
                    <td
                      class="effect {effect.delta === null
                        ? 'unclear'
                        : effectTone(metric, effect.effect)}"
                    >
                      {#snippet difference()}<span class="amount"
                          >{comparisonDelta(metric, effect.delta)}</span
                        ><span class="verdict">{verdict(note, metric)}</span>{/snippet}
                      {#if openable}
                        <button
                          type="button"
                          aria-label={describe(note, metric)}
                          title={effect.interval
                            ? `95% interval: ${comparisonInterval(metric, effect.interval)}`
                            : undefined}
                          onclick={() => onopen(note, metric)}>{@render difference()}</button
                        >
                      {:else}
                        <span class="cell">{@render difference()}</span>
                      {/if}
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {/if}
  </div>

  <details class="reading">
    <summary>How to read these numbers</summary>
    <ul>
      <li>
        Each difference is the mean of the nights with the note minus the mean of the <strong
          >other nights</strong
        > in view.
      </li>
      <li>
        Better or worse means the 95% interval of that difference leaves out zero: more sleep, a
        higher quality or regularity, falling asleep sooner and less snoring are counted as better.
        Otherwise the difference is shown faded, as no clear effect.
      </li>
      <li>
        With many notes and outcomes, a few differences can look clear by chance. Nights in a row
        are not independent either, so intervals can be too narrow.
      </li>
      <li>
        Nights without a recorded outcome are left out. Low sample means fewer than 5 measured
        nights on either side.
      </li>
      <li>
        A night with several notes counts in each of them, so their effects overlap. Nothing here
        establishes a cause, and none of it is medical advice.
      </li>
    </ul>
  </details>
</section>

<style>
  .effects-panel {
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
    max-width: 30em;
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
  .results-heading {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin: 26px 0 10px;
  }
  .legend {
    display: flex;
    gap: 12px;
    margin-left: auto;
    font-size: 12px;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .legend li::before {
    content: '';
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--cell);
    box-shadow: inset 0 0 0 1px var(--edge);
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
    height: 48px;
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
    min-width: 140px;
    font-weight: 600;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .number {
    text-align: right;
  }
  tbody th {
    outline-offset: -2px;
  }
  .focused th {
    box-shadow: inset 3px 0 var(--fill);
    padding-left: 10px;
  }
  .unlisted {
    padding: 0 0 10px;
  }
  /* The note stays in sight while the outcomes scroll on narrow screens. */
  thead th:first-child,
  tbody th {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--paper);
  }
  /* Each tone sets the colors of its cell and of its legend entry. */
  .better {
    --cell: var(--sunken);
    --edge: var(--line-strong);
    --tone: var(--ink);
  }
  .worse {
    --cell: var(--danger-soft);
    --edge: var(--danger);
    --tone: var(--danger);
  }
  .unclear {
    --cell: transparent;
    --edge: var(--line-strong);
    --tone: var(--ink-3);
  }
  td.effect {
    padding: 4px;
    text-align: right;
  }
  td.effect:last-child {
    padding-right: 0;
  }
  .note-label {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .too-long {
    display: block;
    color: var(--ink-3);
    font-size: 11.5px;
    font-weight: 450;
  }
  .effect :is(button, .cell) {
    display: grid;
    justify-items: end;
    width: 100%;
    min-width: 118px;
    padding: 5px 8px;
    border-radius: 6px;
    background: var(--cell);
    color: var(--tone);
  }
  .effect button {
    cursor: pointer;
  }
  .effect button:hover {
    box-shadow: inset 0 0 0 1px var(--edge);
  }
  .amount {
    font-weight: 650;
  }
  .verdict {
    font-size: 11.5px;
  }
  .unclear .amount {
    font-weight: 430;
  }
  .reading {
    margin-top: 18px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  summary {
    font-weight: 600;
    cursor: pointer;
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
      min-width: 110px;
    }
    .legend {
      margin-left: 0;
    }
  }
</style>
