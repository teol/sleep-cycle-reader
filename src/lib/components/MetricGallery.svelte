<script lang="ts">
  import { ChevronLeft, ChevronRight } from 'lucide-svelte';
  import { tick } from 'svelte';
  import type { TrendPoint } from '#lib/contracts';
  import { dateRange, dayLabel } from '#lib/format';
  import { metricGroups } from '#lib/metrics';
  import { mainSleeps, periodIndex, periodWindow, type Grouping } from '#lib/periods';
  import MetricChart from './MetricChart.svelte';

  let {
    points,
    openId,
    onopen,
  }: {
    points: TrendPoint[];
    openId: string | null;
    onopen: (id: string) => void;
  } = $props();

  const groupings: { id: Grouping; label: string; name: string }[] = [
    { id: 'days', label: 'Days', name: 'One bar per day' },
    { id: 'weeks', label: 'Weeks', name: 'One bar per week' },
    { id: 'months', label: 'Months', name: 'One bar per month' },
    { id: 'all', label: 'All', name: 'All nights in view' },
  ];
  let grouping = $state<Grouping>('days');
  /** A date in the last period shown; null follows the latest night. */
  let anchor = $state<string | null>(null);
  let pointed = $state<number | null>(null);
  let enlarged = $state<string | null>(null);
  let gallery = $state<HTMLElement>();
  let barHeight = $state(0);

  let nights = $derived(mainSleeps(points));
  let naps = $derived(points.length - nights.length);
  let range = $derived(periodWindow(nights, grouping, anchor));
  let openDate = $derived(points.find((point) => point.id === openId)?.date);
  let highlighted = $derived(
    pointed ?? (range && openDate ? periodIndex(openDate, range.unit) : null),
  );
  let shown = $derived.by(() => {
    const latest = nights.at(-1)?.date;
    if (!range || !latest) return '';
    const start = range.periods[0].start;
    const end = range.periods.at(-1)!.end;
    return start === end ? dayLabel(start) : dateRange(start, end > latest ? latest : end);
  });

  /** Another grouping alone keeps its place in time, even through All. */
  function regroup(next: Grouping) {
    grouping = next;
    pointed = null;
  }
  function show(next: Grouping, date: string | null) {
    regroup(next);
    // Back at the end, the charts follow the nights of the next import again.
    anchor = periodWindow(nights, next, date)?.next ? date : null;
  }
  function choose(index: number) {
    const period = range?.periods.find((item) => item.index === index);
    if (!period?.nights.length) return;
    if (period.unit === 'day') onopen(period.nights[0].id);
    else
      show(
        period.unit === 'week' ? 'days' : period.unit === 'month' ? 'weeks' : 'months',
        period.end,
      );
  }
  // The side panel changes the number of columns, which moves every chart: the one being read keeps
  // its place on screen. `settled` is the width `reading` was measured at.
  let chosen: string | null = null;
  let reading: { chart: HTMLElement; top: number } | null = null;
  let settled = 0;
  function remember() {
    const view = gallery?.closest('.view');
    // Scrolling reported between a new width and its correction would record the moved position.
    if (!gallery || !view || gallery.clientWidth !== settled) return;
    const bounds = view.getBoundingClientRect();
    const visible = [...gallery.querySelectorAll<HTMLElement>('[data-metric]')]
      .map((chart) => ({ chart, box: chart.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > bounds.top && box.top < bounds.bottom);
    const found =
      visible.find(({ chart }) => chart.dataset.metric === chosen) ??
      visible.find(({ box }) => box.top >= bounds.top) ??
      visible[0];
    reading = found ? { chart: found.chart, top: found.box.top } : null;
  }
  $effect(() => {
    const view = gallery?.closest('.view');
    if (!gallery || !view) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.target.clientWidth;
      // A hidden view has no width, and finds its place again when shown.
      if (!width) return;
      if (width !== settled && reading?.chart.isConnected)
        view.scrollTop += reading.chart.getBoundingClientRect().top - reading.top;
      settled = width;
      remember();
    });
    observer.observe(gallery);
    view.addEventListener('scroll', remember, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener('scroll', remember);
    };
  });

  async function enlarge(id: string) {
    enlarged = enlarged === id ? null : id;
    await tick();
    // A chart taller than the view counts as in place wherever it starts: its title must show too.
    for (const part of ['article', 'article > header'])
      gallery?.querySelector(`[data-metric="${id}"] ${part}`)?.scrollIntoView({ block: 'nearest' });
  }
</script>

{#if range}
  <section
    class="gallery"
    aria-labelledby="gallery-title"
    bind:this={gallery}
    style:--bar={`${barHeight}px`}
  >
    <div class="bar" bind:offsetHeight={barHeight}>
      <h2 id="gallery-title">All measurements</h2>
      <div class="groupings" role="group" aria-label="Group nights by">
        {#each groupings as item (item.id)}
          <button
            aria-pressed={grouping === item.id}
            title={item.name}
            onclick={() => regroup(item.id)}
          >
            {item.label}
          </button>
        {/each}
      </div>
      <div class="pager">
        {#if grouping !== 'all'}
          <button
            class="icon-button"
            aria-label="Earlier nights"
            title="Earlier nights"
            disabled={!range.previous}
            onclick={() => show(grouping, range.previous)}
          >
            <ChevronLeft size={16} />
          </button>
        {/if}
        <p role="status">{shown}</p>
        {#if grouping !== 'all'}
          <button
            class="icon-button"
            aria-label="Later nights"
            title="Later nights"
            disabled={!range.next}
            onclick={() => show(grouping, range.next)}
          >
            <ChevronRight size={16} />
          </button>
        {/if}
      </div>
      <p class="hint">
        <i></i>Average of the dates shown. {range.unit === 'day'
          ? 'Choose a bar to open its night.'
          : `Choose a ${range.unit} to look closer.`}
      </p>
    </div>

    {#each metricGroups as group (group.title)}
      <section class="group" aria-label={group.title}>
        <h3>{group.title}</h3>
        <div class="grid" class:pair={group.metrics.length === 2}>
          {#each group.metrics as metric (metric.id)}
            <div
              data-metric={metric.id}
              class:wide={metric.shape === 'span'}
              class:enlarged={enlarged === metric.id}
            >
              <MetricChart
                {metric}
                {range}
                {highlighted}
                expanded={enlarged === metric.id}
                onhighlight={(index) => (pointed = index)}
                onchoose={(index) => {
                  chosen = metric.id;
                  remember();
                  choose(index);
                }}
                onexpand={() => enlarge(metric.id)}
                onopen={(id) => {
                  chosen = metric.id;
                  remember();
                  onopen(id);
                }}
              />
            </div>
          {/each}
        </div>
      </section>
    {/each}
    {#if naps}
      <p class="naps">
        These charts count the longest sleep of each day. {naps.toLocaleString('en-US')} shorter
        {naps === 1 ? 'session is' : 'sessions are'} left out.
      </p>
    {/if}
  </section>
{/if}

<style>
  .gallery {
    container-type: inline-size;
    min-width: 0;
    /* Positions are kept by the script: two corrections would add up. */
    overflow-anchor: none;
  }
  .bar {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-inline: calc(-1 * var(--gutter));
    padding: 12px var(--gutter);
    border-block: 1px solid var(--line);
    background: var(--paper);
  }
  h2 {
    font-size: 15px;
    font-weight: 650;
  }
  .groupings {
    display: flex;
    padding: 2px;
    border-radius: 8px;
    background: var(--sunken);
  }
  .groupings button {
    height: 26px;
    padding: 0 11px;
    border-radius: 6px;
    color: var(--ink-2);
    font-weight: 550;
    cursor: pointer;
  }
  .groupings button:hover {
    color: var(--ink);
  }
  .groupings button[aria-pressed='true'] {
    background: var(--surface);
    color: var(--ink);
  }
  .pager {
    display: flex;
    align-items: center;
    gap: 2px;
    font-weight: 550;
  }
  .hint {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
    color: var(--ink-3);
    font-size: 12px;
  }
  .hint i {
    width: 16px;
    border-top: 1.5px dashed var(--ink-2);
  }
  .group {
    padding-top: 22px;
  }
  h3 {
    margin-bottom: 8px;
    color: var(--ink-2);
    font-weight: 550;
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-flow: dense;
    gap: 26px 36px;
  }
  .naps {
    margin-top: 22px;
    color: var(--ink-3);
    font-size: 12px;
  }
  @container (min-width: 620px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .wide,
    .enlarged {
      grid-column: 1 / -1;
    }
  }
  @container (min-width: 1120px) {
    .grid:not(.pair) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .wide:not(.enlarged) {
      grid-column: span 2;
    }
  }
  @media (max-width: 760px) {
    .groupings {
      order: 1;
      width: 100%;
    }
    .groupings button {
      flex: 1;
      height: 32px;
    }
    .pager {
      margin-left: auto;
    }
    .hint {
      display: none;
    }
  }
</style>
