<script lang="ts">
  import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight } from 'lucide-svelte';
  import type { DashboardResponse, SortKey } from '#lib/contracts';
  import { clock, dateLabel, dayLabel, duration, notesLabel } from '#lib/format';
  import { clockLabel, nightSpan, qualityBand, skyWindow, type NightSpan } from '#lib/sky';

  let {
    data,
    loading,
    sort,
    order,
    onsort,
    page = $bindable(),
    pageSize = $bindable(),
    openId,
    onopen,
  }: {
    data: DashboardResponse;
    loading: boolean;
    sort: SortKey;
    order: 'asc' | 'desc';
    onsort: (key: SortKey) => void;
    page: number;
    pageSize: number;
    openId: string | null;
    onopen: (id: string) => void;
  } = $props();

  const columns: { key: SortKey; label: string }[] = [
    { key: 'date', label: 'Wake date' },
    { key: 'quality', label: 'Quality' },
    { key: 'asleep', label: 'Time asleep' },
    { key: 'inBed', label: 'In bed' },
    { key: 'regularity', label: 'Regularity' },
    { key: 'snoring', label: 'Snoring' },
  ];
  // Every page shares the window of the whole selection, so rows stay comparable.
  let hours = $derived(
    skyWindow(data.trend.map(nightSpan).filter((span): span is NightSpan => span !== null)),
  );
  const at = (hour: number) =>
    Math.min(100, Math.max(0, ((hour - hours.start) / (hours.end - hours.start)) * 100));
  let pages = $derived(Math.max(1, data.pagination.pages));
</script>

<section class="journal" aria-labelledby="journal-title" aria-busy={loading}>
  <header>
    <h1 id="journal-title" class="view-title">Sleep journal</h1>
    <div class="pager">
      <label>
        Rows
        <select
          class="control"
          aria-label="Nights per page"
          bind:value={pageSize}
          onchange={() => (page = 1)}
        >
          <option value={20}>20</option><option value={50}>50</option><option value={100}>
            100
          </option>
        </select>
      </label>
      <button
        class="icon-button"
        aria-label="Previous page"
        disabled={loading || page <= 1}
        onclick={() => (page -= 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span class="page-number">{data.pagination.page} / {pages}</span>
      <button
        class="icon-button"
        aria-label="Next page"
        disabled={loading || page >= data.pagination.pages}
        onclick={() => (page += 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  </header>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable table must be focusable for keyboard scrolling.) -->
  <div class="scroll" tabindex="0" role="region" aria-label="Sleep journal table">
    <table class="sleep-table">
      <caption class="sr-only">
        Nights matching your filters. Sort with the column headings. Choose a date to see all its
        details.
      </caption>
      <thead>
        <tr>
          {#each columns as column (column.key)}
            <th
              scope="col"
              class={column.key}
              aria-sort={sort === column.key
                ? order === 'asc'
                  ? 'ascending'
                  : 'descending'
                : 'none'}
            >
              <button onclick={() => onsort(column.key)}>
                {column.label}{#if sort === column.key}{#if order === 'desc'}<ArrowDown
                      size={13}
                    />{:else}<ArrowUp size={13} />{/if}{/if}
              </button>
            </th>
            {#if column.key === 'date'}
              <th scope="col" class="span">
                <span class="scale">
                  <span>{clockLabel(hours.start, false)}</span><span>
                    {clockLabel(hours.end, false)}
                  </span>
                </span>
              </th>
            {/if}
          {/each}
          <th scope="col" class="notes">Notes and city</th>
        </tr>
      </thead>
      <tbody>
        {#each data.nights as night (night.id)}
          {@const span = nightSpan(night)}
          <!-- The date button is the keyboard path; the row only widens its target. -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
          <tr class:open={openId === night.id} onclick={() => onopen(night.id)}>
            <td class="date">
              <button
                aria-label={`View night of ${dateLabel(night.date, true)}`}
                onclick={(event) => {
                  event.stopPropagation();
                  onopen(night.id);
                }}
              >
                {dayLabel(night.date)}
              </button>
            </td>
            <td class="span">
              <div class="track" title={`${clock(night.bedtime)} to ${clock(night.wakeTime)}`}>
                <span class="sr-only">{clock(night.bedtime)} to {clock(night.wakeTime)}</span>
                {#if span}<i
                    class={qualityBand(night.quality)}
                    style:left={`${Math.min(98, at(span.start))}%`}
                    style:right={`${Math.min(98, 100 - at(span.end))}%`}
                  ></i>{/if}
              </div>
            </td>
            <td class="quality">{night.quality}%</td>
            <td class="asleep">
              {duration(night.asleep)}{#if night.asleep >= 28800}<span
                  class="goal"
                  title="8 hours or more"
                >
                  <Check size={13} /><span class="sr-only">8-hour target reached</span>
                </span>{/if}
            </td>
            <td class="inBed">{duration(night.inBed)}</td>
            <td class="regularity">
              {#if night.regularity == null}<span class="none">
                  Not recorded
                </span>{:else}{night.regularity}%{/if}
            </td>
            <td class="snoring">{duration(night.snoring)}</td>
            <td class="notes">
              <span title={night.notes || undefined}>
                {[notesLabel(night.notes), night.city].filter(Boolean).join(', ')}
              </span>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .journal {
    display: flex;
    flex-direction: column;
    height: 100%;
    container-type: inline-size;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 20px;
    padding: 14px var(--gutter) 10px;
  }
  .pager,
  .pager label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ink-2);
  }
  .pager label {
    margin-right: 8px;
  }
  .page-number {
    min-width: 46px;
    text-align: center;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    outline-offset: -2px;
  }
  table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    white-space: nowrap;
  }
  th,
  td {
    height: 36px;
    padding: 0 12px;
    border-bottom: 1px solid var(--line);
    text-align: left;
  }
  :is(th, td):first-child {
    padding-left: var(--gutter);
  }
  :is(th, td):last-child {
    padding-right: var(--gutter);
  }
  :is(.quality, .asleep, .inBed, .regularity, .snoring) {
    text-align: right;
  }
  .asleep {
    padding-right: 30px;
  }
  thead th {
    position: sticky;
    z-index: 1;
    top: 0;
    background: var(--paper);
    border-bottom-color: var(--line-strong);
    color: var(--ink-2);
    font-weight: 550;
  }
  thead button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 100%;
    cursor: pointer;
  }
  thead button:hover,
  thead th:not([aria-sort='none'], .span, .notes) {
    color: var(--ink);
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr:hover {
    background: var(--sunken);
  }
  tbody tr.open {
    background: var(--lamp-soft);
  }
  .date button {
    font-weight: 600;
    cursor: pointer;
  }
  .span {
    width: 26%;
    min-width: 150px;
  }
  .scale {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 450;
  }
  .track {
    position: relative;
    height: 10px;
  }
  .track i {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 5px;
  }
  .low {
    background: var(--q-low);
  }
  .mid {
    background: var(--q-mid);
  }
  .high {
    background: var(--q-high);
  }
  .open .track i {
    background: var(--lamp);
  }
  .goal {
    display: inline-flex;
    vertical-align: -2px;
    margin-right: -17px;
    margin-left: 4px;
  }
  .none {
    color: var(--ink-3);
  }
  td.notes {
    width: 24%;
    max-width: 0;
    min-width: 160px;
    color: var(--ink-2);
  }
  td.notes span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  th.notes {
    padding-left: 26px;
  }
  td.notes {
    padding-left: 26px;
  }
  /* The side panel repeats these, so they give way first. */
  @container (max-width: 900px) {
    :is(.inBed, .regularity) {
      display: none;
    }
  }
  @container (max-width: 620px) {
    :is(.snoring, .notes) {
      display: none;
    }
    .span {
      width: 34%;
      min-width: 70px;
    }
    th,
    td {
      height: 42px;
      padding: 0 8px;
    }
    .asleep {
      padding-right: 26px;
    }
  }
</style>
