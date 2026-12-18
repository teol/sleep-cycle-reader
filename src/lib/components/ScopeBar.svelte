<script lang="ts">
  import { LoaderCircle, SlidersHorizontal } from 'lucide-svelte';

  let {
    preset,
    onpreset,
    from = $bindable(),
    to = $bindable(),
    minQuality = $bindable(),
    ondates,
    onquality,
    hasDates,
    rangeLabel,
    invalidDates,
    conditionCount,
    filtersOpen,
    onfilters,
    hasFilters,
    onreset,
    count,
    total,
    loading,
    stale,
  }: {
    preset: string;
    onpreset: (value: string) => void;
    from: string;
    to: string;
    minQuality: number;
    ondates: () => void;
    onquality: () => void;
    hasDates: boolean;
    rangeLabel: string;
    invalidDates: boolean;
    conditionCount: number;
    filtersOpen: boolean;
    onfilters: () => void;
    hasFilters: boolean;
    onreset: () => void;
    count: number;
    total: number;
    loading: boolean;
    stale: boolean;
  } = $props();

  const presets = [
    { value: 'all', label: 'All time', name: 'All time' },
    { value: '30', label: '30 days', name: 'Last 30 days' },
    { value: '90', label: '90 days', name: 'Last 90 days' },
    { value: '365', label: '1 year', name: 'Last 1 year' },
  ];
</script>

<section class="scope" aria-label="Filter sleep data">
  <div class="presets" role="group" aria-label="Date range presets">
    {#each presets as item (item.value)}
      <button
        aria-pressed={preset === item.value}
        aria-label={item.name}
        title={item.value === 'all'
          ? undefined
          : `${item.name}, counted from the latest night in your export`}
        disabled={item.value !== 'all' && !hasDates}
        onclick={() => onpreset(item.value)}
      >
        {item.label}
      </button>
    {/each}
  </div>
  <div class="dates" title={`${rangeLabel}. Nights are dated by the morning you woke up.`}>
    <input
      class="control"
      type="date"
      aria-label="From wake date"
      bind:value={from}
      onchange={ondates}
    />
    <span>to</span>
    <input
      class="control"
      type="date"
      aria-label="To wake date"
      bind:value={to}
      onchange={ondates}
      aria-invalid={invalidDates}
      aria-describedby={invalidDates ? 'date-error' : undefined}
    />
  </div>
  <select class="control" aria-label="Minimum quality" bind:value={minQuality} onchange={onquality}>
    <option value={0}>Any quality</option>
    {#each [50, 60, 70, 80, 90] as value (value)}
      <option {value}>{value}% and up</option>
    {/each}
  </select>
  <button
    class="btn-plain filters-toggle"
    aria-expanded={filtersOpen}
    aria-controls="filters-panel"
    onclick={onfilters}
  >
    <SlidersHorizontal size={14} />Filters{#if conditionCount}<span
        class="count"
        aria-label={`${conditionCount} active`}
      >
        {conditionCount}
      </span>{/if}
  </button>
  {#if hasFilters}<button class="text-button" onclick={onreset}>Reset</button>{/if}
  <p class="results-status" role="status">
    {#if loading}<LoaderCircle size={13} class="spin" />{/if}
    {#if stale}Showing previous results{:else if count === total}<strong>
        {total.toLocaleString('en-US')}
      </strong>
      {total === 1 ? 'night' : 'nights'}{:else}<strong>{count.toLocaleString('en-US')}</strong>
      of {total.toLocaleString('en-US')} nights{/if}
  </p>
  {#if invalidDates}
    <p id="date-error" role="alert">
      Start date must be on or before end date. Your previous results are still shown.
    </p>
  {/if}
</section>

<style>
  .scope {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    padding: 4px var(--gutter) 10px;
  }
  .presets {
    display: flex;
    padding: 2px;
    border-radius: 8px;
    background: var(--sunken);
  }
  .presets button {
    height: 26px;
    padding: 0 11px;
    border-radius: 6px;
    color: var(--ink-2);
    font-weight: 550;
    cursor: pointer;
  }
  .presets button:hover:not(:disabled) {
    color: var(--ink);
  }
  .presets button[aria-pressed='true'] {
    background: var(--surface);
    color: var(--ink);
  }
  .dates {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--ink-3);
  }
  .dates input {
    width: 130px;
  }
  .count {
    display: grid;
    place-items: center;
    min-width: 17px;
    height: 17px;
    padding: 0 4px;
    border-radius: 9px;
    background: var(--ink);
    color: var(--paper);
    font-size: 11px;
  }
  .filters-toggle[aria-expanded='true'] .count {
    background: var(--on-fill);
    color: var(--fill);
  }
  .results-status {
    display: flex;
    align-items: center;
    gap: 0.35em;
    margin-left: auto;
    color: var(--ink-2);
  }
  .results-status strong {
    color: var(--ink);
    font-weight: 650;
  }
  #date-error {
    flex-basis: 100%;
    color: var(--danger);
  }
  @media (max-width: 760px) {
    .scope {
      gap: 8px;
    }
    .presets,
    .dates {
      width: 100%;
    }
    .presets button {
      flex: 1;
      height: 32px;
      padding: 0 4px;
    }
    .dates input {
      flex: 1;
      width: auto;
    }
  }
</style>
