<script lang="ts">
  import { untrack } from 'svelte';
  import * as api from '#lib/api';
  import { optionsParams } from '#lib/comparison-format';
  import {
    numericMetricKeys,
    numericMetrics,
    sleepFiltersSchema,
    type FacetOption,
    type FilterOptions,
    type NumericMetric,
    type SleepFilters,
  } from '#lib/filters';

  let {
    value,
    onchange,
    query,
    standalone = false,
    active,
    refresh = 0,
    idPrefix,
    includeDates = false,
  }: {
    value: SleepFilters;
    onchange: (filters: SleepFilters) => void;
    /** Serialized dashboard query: the scope in which choices are counted. */
    query: string;
    /** This editor owns the conditions of `query` instead of narrowing them further. */
    standalone?: boolean;
    /** Choices are only counted while the editor is on screen. */
    active: boolean;
    refresh?: number;
    idPrefix: string;
    includeDates?: boolean;
  } = $props();

  type RangeDraft = { min: string; max: string; presence: '' | 'recorded' | 'missing' };
  type FacetKey = 'notes' | 'cities' | 'weather';
  type ExcludedKey = 'excludedNotes' | 'excludedCities' | 'excludedWeather';
  type PresenceKey = 'notesPresence' | 'cityPresence' | 'weatherPresence';
  let draft = $state<SleepFilters>({});
  let ranges = $state<Partial<Record<NumericMetric, RangeDraft>>>({});
  let errors = $state<string[]>([]);
  let notice = $state('');
  let nativeReset = $state(0);
  let options = $state<FilterOptions | null>(null);
  let optionsFailed = $state(false);
  let retry = $state(0);
  let form: HTMLFormElement;
  const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  let activeMetrics = $derived(numericMetricKeys.filter((key) => ranges[key]));
  let ruleCount = $derived(
    Object.entries(draft).filter(
      ([key, value]) =>
        key !== 'ranges' &&
        key !== 'noteMode' &&
        (Array.isArray(value) ? value.length > 0 : !!value),
    ).length + activeMetrics.length,
  );

  // Only incoming props are dependencies: editing the local draft must not rehydrate it.
  $effect(() => {
    const incoming = JSON.stringify(value);
    untrack(() => {
      // Recreate native editors even when an incomplete value still reads as ''.
      nativeReset += 1;
      draft = JSON.parse(incoming);
      ranges = {};
      for (const key of numericMetricKeys) {
        const range = draft.ranges?.[key];
        if (!range) continue;
        const scale = numericMetrics[key].scale;
        ranges[key] = {
          min: range.min === undefined ? '' : String(range.min / scale),
          max: range.max === undefined ? '' : String(range.max / scale),
          presence: range.presence ?? '',
        };
      }
      errors = [];
      notice = '';
    });
  });

  /** The rules as currently edited, before validation. */
  function candidate(): SleepFilters {
    const rules: SleepFilters = JSON.parse(JSON.stringify(draft));
    delete rules.ranges;
    for (const key of activeMetrics) {
      const range = ranges[key]!;
      const scale = numericMetrics[key].scale;
      const rule = {
        ...(range.presence ? { presence: range.presence } : {}),
        ...(range.presence !== 'missing' && range.min !== ''
          ? { min: Number(range.min) * scale }
          : {}),
        ...(range.presence !== 'missing' && range.max !== ''
          ? { max: Number(range.max) * scale }
          : {}),
      };
      if (Object.keys(rule).length) (rules.ranges ??= {})[key] = rule;
    }
    if (!rules.notes?.length) delete rules.noteMode;
    return rules;
  }

  // Counts follow the draft itself, so choices update before anything is applied. A half-typed or
  // contradictory range keeps counting the last valid draft.
  let validDraft = $derived(sleepFiltersSchema.safeParse(candidate()).data);
  let countedDraft = $state.raw<SleepFilters>({});
  $effect(() => {
    if (validDraft) countedDraft = validDraft;
  });
  let countParams = $derived(optionsParams(query, countedDraft, standalone));
  let countKey = $derived(JSON.stringify([countParams, refresh, retry]));
  /** The request that produced `options`: anything else on screen is out of date. */
  let optionsKey = $state('');
  let counting = $derived(active && optionsKey !== countKey && !optionsFailed);
  $effect(() => {
    const params = countParams;
    const key = countKey;
    if (!active || untrack(() => optionsKey) === key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api.options(params, controller.signal);
        if (controller.signal.aborted) return;
        options = result;
        optionsKey = key;
        optionsFailed = false;
      } catch {
        if (controller.signal.aborted) return;
        // Choices from another selection would be wrong: only the selected ones stay, removable.
        options = null;
        optionsKey = '';
        optionsFailed = true;
      }
    }, 80);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });

  // Opens for existing measurement rules, then belongs to the reader: refreshed counts must not
  // close it again.
  let measurementsOpen = $state(false);
  let hasMetrics = $derived(activeMetrics.length > 0);
  $effect(() => {
    if (hasMetrics) measurementsOpen = true;
  });

  function setField<K extends keyof SleepFilters>(key: K, value: SleepFilters[K] | '') {
    if (value === '' || value === undefined || (Array.isArray(value) && !value.length)) {
      delete draft[key];
    } else {
      draft[key] = value as SleepFilters[K];
    }
    notice = '';
  }

  function toggle(key: FacetKey | ExcludedKey, value: string, checked: boolean) {
    const values = draft[key] ?? [];
    setField(
      key,
      checked ? [...new Set([...values, value])] : values.filter((item) => item !== value),
    );
  }

  function facetChoices(choices: FacetOption[] | undefined, key: FacetKey | ExcludedKey) {
    const result: { value: string; label: string; count: number | null }[] = [...(choices ?? [])];
    for (const selected of draft[key] ?? []) {
      if (!result.some((choice) => choice.value === selected)) {
        result.push({ value: selected, label: selected, count: null });
      }
    }
    return result;
  }

  function toggleWeekday(day: number, checked: boolean) {
    const days = draft.weekdays ?? [];
    setField(
      'weekdays',
      checked ? [...new Set([...days, day])].sort() : days.filter((item) => item !== day),
    );
  }

  function addMeasurement(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    const key = select.value as NumericMetric;
    if (numericMetricKeys.includes(key)) ranges[key] = { min: '', max: '', presence: '' };
    select.value = '';
    notice = '';
  }

  function apply(event: SubmitEvent) {
    event.preventDefault();
    const invalidControls = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'),
    ).filter((control) => control.willValidate && !control.validity.valid);
    if (invalidControls.length) {
      errors = invalidControls.map((control) => {
        const legend = control
          .closest('fieldset')
          ?.querySelector(':scope > legend')
          ?.textContent?.trim();
        const label = control.labels?.[0]?.textContent?.trim() || 'Filter';
        for (let parent = control.parentElement; parent; parent = parent.parentElement) {
          if (parent instanceof HTMLDetailsElement) parent.open = true;
        }
        return `${legend ? `${legend}: ` : ''}${label}: ${control.validationMessage}`;
      });
      notice = '';
      form.reportValidity();
      return;
    }
    const result = sleepFiltersSchema.safeParse(candidate());
    if (!result.success) {
      errors = result.error.issues.map((issue) => {
        const metric = issue.path[0] === 'ranges' ? (issue.path[1] as NumericMetric) : undefined;
        const label =
          metric && numericMetrics[metric] ? numericMetrics[metric].label : issue.path.join(' / ');
        return `${label ? `${label}: ` : ''}${issue.message}`;
      });
      notice = '';
      return;
    }
    errors = [];
    onchange(result.data);
    notice = 'Filters applied.';
  }

  function reset() {
    nativeReset += 1;
    draft = {};
    ranges = {};
    errors = [];
    onchange({});
    notice = 'Filters reset.';
  }
</script>

{#snippet facet(key: FacetKey, excluded: ExcludedKey, presence: PresenceKey, title: string)}
  <details class="disclosure">
    <summary>
      {title}
      <span class="count">
        {[
          draft[key]?.length ? `${draft[key].length} selected` : '',
          draft[excluded]?.length ? `${draft[excluded].length} excluded` : '',
        ]
          .filter(Boolean)
          .join(', ')}
      </span>
    </summary>
    <fieldset class="facet">
      <legend class="sr-only">{title} conditions</legend>
      <div class="facet-controls">
        <label for={`${idPrefix}-${key}-presence`}>Recording</label>
        <select
          id={`${idPrefix}-${key}-presence`}
          value={draft[presence] ?? ''}
          onchange={(event) =>
            setField(presence, event.currentTarget.value as SleepFilters[PresenceKey])}
        >
          <option value="">Any recording status</option>
          <option value="recorded">Recorded only</option>
          <option value="missing">Missing only</option>
        </select>
        {#if key === 'notes'}
          <label for={`${idPrefix}-note-mode`}>Match selected tags</label>
          <select
            id={`${idPrefix}-note-mode`}
            value={draft.noteMode ?? 'any'}
            onchange={(event) => setField('noteMode', event.currentTarget.value as 'any' | 'all')}
          >
            <option value="any">Any selected tag</option>
            <option value="all">All selected tags</option>
          </select>
        {:else}
          <span class="hint">
            Match any selected {key === 'cities' ? 'city' : 'weather condition'}.
          </span>
        {/if}
      </div>
      <fieldset class="choices" aria-describedby={`${idPrefix}-${key}-counts`}>
        <legend>Include {title.toLowerCase()}</legend>
        {#each facetChoices(options?.[key], key) as option, index (option.value)}
          <label
            class="chip"
            class:selected={draft[key]?.includes(option.value)}
            for={`${idPrefix}-${key}-${index}`}
          >
            <input
              id={`${idPrefix}-${key}-${index}`}
              type="checkbox"
              checked={draft[key]?.includes(option.value) ?? false}
              onchange={(event) => toggle(key, option.value, event.currentTarget.checked)}
            />
            <span>{option.label}</span>
            {#if option.count !== null}<span
                class="option-count"
                aria-label={`${option.count} nights`}
              >
                {option.count.toLocaleString('en-US')}
              </span>{/if}
          </label>
        {:else}
          <p class="hint">
            {options
              ? `No ${title.toLowerCase()} recorded on the nights left.`
              : optionsFailed
                ? 'Choices are unavailable.'
                : 'Counting nights…'}
          </p>
        {/each}
      </fieldset>
      <p id={`${idPrefix}-${key}-counts`} class="hint">
        Counts follow your dates, search and other filters. Select nothing to keep them all.
      </p>
      <details class="advanced">
        <summary>
          Exclude {title.toLowerCase()}
          <span class="count">{draft[excluded]?.length ?? 0}</span>
        </summary>
        <fieldset class="choices">
          <legend class="sr-only">Exclude {title.toLowerCase()}</legend>
          {#each facetChoices(options?.excluded[key], excluded) as option, index (option.value)}
            <label
              class="chip"
              class:selected={draft[excluded]?.includes(option.value)}
              for={`${idPrefix}-${excluded}-${index}`}
            >
              <input
                id={`${idPrefix}-${excluded}-${index}`}
                type="checkbox"
                checked={draft[excluded]?.includes(option.value) ?? false}
                onchange={(event) => toggle(excluded, option.value, event.currentTarget.checked)}
              />
              <span>{option.label}</span>
              {#if option.count !== null}<span
                  class="option-count"
                  aria-label={`${option.count} nights`}
                >
                  {option.count.toLocaleString('en-US')}
                </span>{/if}
            </label>
          {:else}
            <p class="hint">
              {options
                ? `No ${title.toLowerCase()} recorded on the nights left.`
                : optionsFailed
                  ? 'Choices are unavailable.'
                  : 'Counting nights…'}
            </p>
          {/each}
        </fieldset>
        <p class="hint">
          Nights matching any excluded value are removed. Including and excluding the same value can
          leave no matching nights.
        </p>
      </details>
    </fieldset>
  </details>
{/snippet}

<form
  class="filter-editor"
  class:counting
  aria-busy={counting}
  bind:this={form}
  onsubmit={apply}
  aria-label="Sleep conditions"
  novalidate
>
  <div class="editor-intro">
    <span>{ruleCount} {ruleCount === 1 ? 'draft rule' : 'draft rules'}</span>
    <span class="hint">Nights must match every rule. Nothing changes until you apply.</span>
  </div>
  {#if includeDates}
    <fieldset class="date-fields">
      <legend>Wake dates</legend>
      <label for={`${idPrefix}-from`}>
        From (inclusive){#key nativeReset}<input
            id={`${idPrefix}-from`}
            type="date"
            value={draft.from ?? ''}
            onchange={(event) => setField('from', event.currentTarget.value)}
          />{/key}
      </label>
      <label for={`${idPrefix}-to`}>
        Through (inclusive){#key nativeReset}<input
            id={`${idPrefix}-to`}
            type="date"
            value={draft.to ?? ''}
            onchange={(event) => setField('to', event.currentTarget.value)}
          />{/key}
      </label>
    </fieldset>
  {/if}
  <div class="context-grid">
    {@render facet('notes', 'excludedNotes', 'notesPresence', 'Notes')}
    {@render facet('cities', 'excludedCities', 'cityPresence', 'Cities')}
    {@render facet('weather', 'excludedWeather', 'weatherPresence', 'Weather')}
  </div>
  <details class="disclosure">
    <summary>
      Schedule and snoring <span class="count">
        {[
          draft.weekdays?.length
            ? `${draft.weekdays.length} ${draft.weekdays.length === 1 ? 'weekday' : 'weekdays'}`
            : '',
          draft.snoring ? 'snoring rule' : '',
        ]
          .filter(Boolean)
          .join(', ')}
      </span>
    </summary>
    <div class="schedule">
      <fieldset class="choices weekday-choices">
        <legend>Wake weekday</legend>
        {#each weekdays as day, index}
          <label
            class="chip"
            class:selected={draft.weekdays?.includes(index)}
            for={`${idPrefix}-weekday-${index}`}
          >
            <input
              id={`${idPrefix}-weekday-${index}`}
              type="checkbox"
              checked={draft.weekdays?.includes(index) ?? false}
              onchange={(event) => toggleWeekday(index, event.currentTarget.checked)}
            />
            <span>{day}</span>
            {#if options}<span
                class="option-count"
                aria-label={`${options.weekdays[index]} nights`}
              >
                {options.weekdays[index]?.toLocaleString('en-US')}
              </span>{/if}
          </label>
        {/each}
      </fieldset>
      <label for={`${idPrefix}-snoring`}>
        Snoring detected
        <select
          id={`${idPrefix}-snoring`}
          value={draft.snoring ?? ''}
          onchange={(event) =>
            setField('snoring', event.currentTarget.value as SleepFilters['snoring'])}
        >
          <option value="">Any</option>
          <option value="yes">Yes{options ? ` (${options.snoring.yes})` : ''}</option>
          <option value="no">No{options ? ` (${options.snoring.no})` : ''}</option>
        </select>
      </label>
      <div class="time-grid" aria-describedby={`${idPrefix}-time-help`}>
        {#each [{ label: 'Bedtime', from: 'bedtimeFrom', to: 'bedtimeTo' }, { label: 'Wake time', from: 'wakeTimeFrom', to: 'wakeTimeTo' }] as window}
          <fieldset class="time-window">
            <legend>{window.label} window</legend>
            <label for={`${idPrefix}-${window.from}`}>
              From
              {#key nativeReset}<input
                  id={`${idPrefix}-${window.from}`}
                  type="time"
                  value={draft[window.from as 'bedtimeFrom'] ?? ''}
                  onchange={(event) =>
                    setField(window.from as 'bedtimeFrom', event.currentTarget.value)}
                />{/key}
            </label>
            <label for={`${idPrefix}-${window.to}`}>
              Through
              {#key nativeReset}<input
                  id={`${idPrefix}-${window.to}`}
                  type="time"
                  value={draft[window.to as 'bedtimeTo'] ?? ''}
                  onchange={(event) =>
                    setField(window.to as 'bedtimeTo', event.currentTarget.value)}
                />{/key}
            </label>
          </fieldset>
        {/each}
      </div>
      <p class="hint" id={`${idPrefix}-time-help`}>
        Time bounds are inclusive and use exported local clock times. A window such as 22:00–02:00
        wraps across midnight. Either bound may be left blank.
      </p>
    </div>
  </details>
  <details class="disclosure" bind:open={measurementsOpen}>
    <summary>
      Measurements <span class="count">
        {activeMetrics.length
          ? `${activeMetrics.length} ${activeMetrics.length === 1 ? 'rule' : 'rules'}`
          : ''}
      </span>
    </summary>
    <div class="measurements">
      <p class="hint" id={`${idPrefix}-range-help`}>
        Bounds are inclusive, in the displayed units. A bounded range requires a recorded value;
        missing is not zero. Leave bounds blank for presence-only rules.
      </p>
      {#each activeMetrics as key (key)}
        {@const metadata = numericMetrics[key]}
        {@const range = ranges[key]!}
        <fieldset class="measurement" aria-describedby={`${idPrefix}-range-help`}>
          <legend>{metadata.label} <span class="hint">({metadata.unit})</span></legend>
          <div class="range-row">
            <label for={`${idPrefix}-${key}-presence`}>
              Recording
              <select id={`${idPrefix}-${key}-presence`} bind:value={range.presence}>
                <option value="">Any</option><option value="recorded">Recorded only</option><option
                  value="missing"
                >
                  Missing only
                </option>
              </select>
            </label>
            <label for={`${idPrefix}-${key}-min`}>
              Minimum ({metadata.unit})
              {#key nativeReset}<input
                  id={`${idPrefix}-${key}-min`}
                  type="number"
                  step="any"
                  min={metadata.min / metadata.scale}
                  max={'max' in metadata ? metadata.max / metadata.scale : undefined}
                  disabled={range.presence === 'missing'}
                  value={range.min}
                  oninput={(event) => {
                    range.min = event.currentTarget.value;
                    notice = '';
                  }}
                />{/key}
            </label>
            <label for={`${idPrefix}-${key}-max`}>
              Maximum ({metadata.unit})
              {#key nativeReset}<input
                  id={`${idPrefix}-${key}-max`}
                  type="number"
                  step="any"
                  min={metadata.min / metadata.scale}
                  max={'max' in metadata ? metadata.max / metadata.scale : undefined}
                  disabled={range.presence === 'missing'}
                  value={range.max}
                  oninput={(event) => {
                    range.max = event.currentTarget.value;
                    notice = '';
                  }}
                />{/key}
            </label>
            <button
              class="remove"
              type="button"
              aria-label={`Remove ${metadata.label} rule`}
              onclick={() => {
                delete ranges[key];
                notice = '';
              }}
            >
              Remove
            </button>
          </div>
        </fieldset>
      {/each}
      <label class="add-measurement" for={`${idPrefix}-add-measurement`}>
        Add measurement rule
        <select id={`${idPrefix}-add-measurement`} onchange={addMeasurement}>
          <option value="">Choose a measurement…</option>
          {#each numericMetricKeys.filter((key) => !ranges[key]) as key}
            <option value={key}>{numericMetrics[key].label} ({numericMetrics[key].unit})</option>
          {/each}
        </select>
      </label>
    </div>
  </details>
  {#if errors.length}
    <div class="validation" role="alert">
      <strong>Check the filter rules before applying.</strong>
      <ul>
        {#each errors as error}<li>{error}</li>{/each}
      </ul>
    </div>
  {/if}
  <div class="actions">
    {#if optionsFailed}
      <div class="count-error" role="alert">
        <p>Choices and nights could not be counted.</p>
        <button class="text-button" type="button" onclick={() => (retry += 1)}>Count again</button>
      </div>
    {/if}
    <button class="btn-fill" type="submit">Apply filters</button>
    <button class="btn-plain" type="button" onclick={reset}>Reset filters</button>
    <span role="status" class="hint">
      {#if notice}{notice}{:else if options && validDraft}{options.matching.toLocaleString('en-US')}
        {options.matching === 1 ? 'night matches' : 'nights match'}{/if}
    </span>
  </div>
</form>

<style>
  .filter-editor {
    container-type: inline-size;
  }
  .editor-intro,
  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .editor-intro {
    margin-bottom: 12px;
    font-weight: 600;
  }
  .hint,
  .count,
  .option-count {
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 400;
  }
  /* Counts of the previous selection stay in place for an instant, so the list does not jump. */
  .counting :is(.option-count, .actions .hint) {
    opacity: 0.45;
  }
  .count-error {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    flex-basis: 100%;
    gap: 4px 12px;
    color: var(--danger);
  }
  .count {
    margin-left: 6px;
  }
  fieldset {
    min-width: 0;
  }
  legend {
    margin-bottom: 6px;
    font-weight: 600;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
  }
  input:not([type='checkbox']),
  select {
    width: 100%;
    min-width: 0;
    min-height: 30px;
    padding: 0 8px;
    border: 1px solid var(--line-strong);
    border-radius: 7px;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
  }
  :is(input:not([type='checkbox']), select):hover:not(:disabled) {
    border-color: var(--ink-3);
  }
  input:disabled {
    opacity: 0.45;
  }
  input[type='checkbox'] {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .disclosure {
    border-top: 1px solid var(--line);
  }
  summary {
    padding: 11px 0;
    font-weight: 600;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .facet,
  .schedule,
  .measurements {
    padding-bottom: 16px;
  }
  .facet-controls {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 8px 12px;
    margin-bottom: 14px;
  }
  .facet-controls .hint {
    grid-column: 1 / -1;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    max-height: 230px;
    overflow: auto;
    padding: 3px 3px 8px;
    margin-left: -3px;
  }
  .choices legend {
    float: left;
    width: 100%;
  }
  .chip {
    position: relative;
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    min-height: 28px;
    padding: 3px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 14px;
    background: var(--surface);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .chip:hover {
    border-color: var(--ink-3);
  }
  .chip.selected {
    background: var(--fill);
    border-color: var(--fill);
    color: var(--on-fill);
  }
  .chip:has(:focus-visible) {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }
  .chip.selected .option-count {
    color: inherit;
  }
  .advanced {
    margin-top: 6px;
  }
  .advanced summary {
    padding: 6px 0;
    font-weight: 500;
  }
  .schedule {
    display: grid;
    gap: 14px;
  }
  .time-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }
  .time-window,
  .date-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .date-fields {
    margin-bottom: 16px;
  }
  .measurement {
    margin: 16px 0;
  }
  .range-row {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) repeat(2, minmax(0, 1fr)) auto;
    align-items: end;
    gap: 8px;
  }
  .remove {
    min-height: 30px;
    padding: 0 4px;
    text-align: left;
    text-decoration: underline;
    text-decoration-color: var(--line-strong);
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .remove:hover {
    text-decoration-color: currentColor;
  }
  .add-measurement {
    max-width: 360px;
    margin-top: 12px;
  }
  .actions {
    position: sticky;
    bottom: 0;
    padding: 12px 0;
    border-top: 1px solid var(--line);
    background: var(--editor-bg, var(--paper));
  }
  .validation {
    margin-bottom: 12px;
    padding: 10px 14px;
    border-radius: 8px;
    background: var(--danger-soft);
  }
  .validation ul {
    margin-top: 4px;
    padding-left: 1.2em;
    list-style: disc;
  }
  @container (min-width: 800px) {
    .context-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 24px;
      align-items: start;
    }
  }
  @container (max-width: 620px) {
    .range-row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .time-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
