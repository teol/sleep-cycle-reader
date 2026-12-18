<script lang="ts">
  import { Maximize2, Minimize2 } from 'lucide-svelte';
  import { axisFor, axisLabel, type Metric } from '#lib/metrics';
  import { dayLabel } from '#lib/format';
  import { periodLabel, periodTick, type PeriodWindow } from '#lib/periods';
  import { clockLabel, meanNight, qualityBand } from '#lib/sky';

  let {
    metric,
    range,
    highlighted,
    expanded,
    onhighlight,
    onchoose,
    onexpand,
    onopen,
  }: {
    metric: Metric;
    range: PeriodWindow;
    /** Index of the period lit in every chart at once: the pointed one, else the open night's. */
    highlighted: number | null;
    expanded: boolean;
    onhighlight: (index: number | null) => void;
    /** Opens the night of a day, or the days inside a longer period. */
    onchoose: (index: number) => void;
    onexpand: () => void;
    onopen: (id: string) => void;
  } = $props();

  const uid = $props.id();
  let width = $state(300);
  let height = $state(170);
  // The keyboard resumes from the last period reached, once nothing is highlighted.
  let place = $state<number | null>(null);

  let isSpan = $derived(metric.shape === 'span');

  let usual = $derived(meanNight(range.nights));
  /** Places every clock position of this chart on the same side of noon. */
  let around = $derived(usual?.start ?? null);
  let mean = $derived(metric.average(range.nights, around));
  let columns = $derived(
    range.periods.map((period) => {
      const span = isSpan ? meanNight(period.nights, around) : null;
      return {
        period,
        value: metric.average(period.nights, around),
        start: span?.start ?? null,
        end: span?.end ?? null,
      };
    }),
  );
  const recorded = (value: number | null): value is number => value !== null;
  let axis = $derived(
    axisFor(
      (isSpan
        ? columns.flatMap((column) => [column.start, column.end])
        : columns.map((column) => column.value)
      ).filter(recorded),
      metric.scale,
      expanded ? 6 : isSpan ? 4 : 3,
    ),
  );
  let empty = $derived(
    columns.every((column) => (isSpan ? column.start === null : column.value === null)),
  );

  /** Generous width of one 12px character: labels are never measured. */
  const CHAR = 7.2;
  let labels = $derived(
    axis.ticks.map((value) => ({ value, text: axisLabel(value, metric.scale) })),
  );
  let left = $derived(Math.max(...labels.map((label) => label.text.length)) * CHAR + 12);
  let right = $derived(Math.max(width, left + 60));
  const top = 8;
  let bottom = $derived(Math.max(top + 60, height - (isSpan ? 44 : 24)));
  let step = $derived((right - left) / columns.length);
  let barWidth = $derived(Math.max(2, Math.min(expanded ? 24 : 18, step * 0.62)));
  let dot = $derived(Math.max(2.5, Math.min(4.5, step * 0.3)));
  const x = (index: number) => left + (index + 0.5) * step;
  /** Amounts and clock times grow upwards, but a night runs downwards, like in the overview. */
  const y = (value: number) => {
    const share = (value - axis.low) / (axis.high - axis.low);
    return isSpan ? top + share * (bottom - top) : bottom - share * (bottom - top);
  };

  let ticks = $derived.by(() => {
    const texts = columns.map(({ period }) => {
      // Enlarged charts have room for the weekday.
      if (period.unit === 'day' && step >= 72) return dayLabel(period.start, false);
      return periodTick(period, columns.length > 12);
    });
    const longest = Math.max(...texts.map((text) => text.length)) * CHAR;
    // The last label moves inwards when it is wider than its column.
    const every = Math.ceil((longest + 6 + Math.max(0, longest - step) / 2) / step);
    // Counted from the end: the latest period always keeps its name.
    return texts.flatMap((text, index) =>
      (texts.length - 1 - index) % every === 0
        ? [{ index, text, x: Math.min(x(index), right - (text.length * CHAR) / 2) }]
        : [],
    );
  });
  let shareEvery = $derived(Math.ceil(32 / step));
  /** Rounded at the value, square on the baseline. */
  function bar(index: number, value: number): string {
    // A recorded zero stays visible as a thin mark; a missing value draws nothing.
    const peak = Math.min(y(value), bottom - 2);
    const radius = Math.min(4, barWidth / 2, bottom - peak);
    const from = x(index) - barWidth / 2;
    return `M${from},${bottom}V${peak + radius}q0,${-radius} ${radius},${-radius}h${barWidth - 2 * radius}q${radius},0 ${radius},${radius}V${bottom}Z`;
  }
  let path = $derived(
    columns
      .map(({ value }, index) =>
        value === null
          ? ''
          : // A period without a value stays a gap instead of an invented line.
            `${index && columns[index - 1].value !== null ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`,
      )
      .join(''),
  );

  let active = $derived(columns.findIndex((column) => column.period.index === highlighted));
  let current = $derived(columns[active]);
  let position = $derived.by(() => {
    if (active >= 0) return active;
    const index = columns.findIndex((column) => column.period.index === place);
    return index < 0 ? columns.length - 1 : index;
  });
  const hoursOf = (hours: { start: number | null; end: number | null } | null) =>
    hours?.start != null && hours.end != null
      ? `${clockLabel(hours.start)} to ${clockLabel(hours.end)}`
      : '';
  const describe = (column: (typeof columns)[number]) =>
    [
      `${periodLabel(column.period)}: ${column.period.nights.length ? metric.format(column.value) : 'no night'}`,
      hoursOf(column),
    ]
      .filter(Boolean)
      .join(', ');

  let extremes = $derived.by(() => {
    if (!expanded) return [];
    const sorted = range.nights
      .map((night) => ({ night, value: metric.average([night], around) }))
      .filter((entry): entry is typeof entry & { value: number } => entry.value !== null)
      .sort((a, b) => a.value - b.value);
    if (sorted.length < 2) return [];
    return [
      { label: metric.extremes[0], ...sorted[0] },
      { label: metric.extremes[1], ...sorted.at(-1)! },
    ];
  });

  function indexAt(event: MouseEvent): number {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const index = Math.floor((event.clientX - box.left) / step);
    return columns[Math.max(0, Math.min(columns.length - 1, index))].period.index;
  }
  function keydown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const moves: Record<string, number> = {
      ArrowLeft: position - 1,
      ArrowDown: position - 1,
      ArrowRight: position + 1,
      ArrowUp: position + 1,
      Home: 0,
      End: columns.length - 1,
    };
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onchoose(columns[position].period.index);
    } else if (event.key in moves) {
      event.preventDefault();
      event.stopPropagation();
      place = columns[Math.max(0, Math.min(columns.length - 1, moves[event.key]))].period.index;
      onhighlight(place);
    }
  }
</script>

<article class:expanded class:wide={isSpan} aria-labelledby={`${uid}-title`}>
  <header>
    <h4 id={`${uid}-title`}>{metric.title}</h4>
    <button
      class="icon-button"
      aria-label={`${expanded ? 'Reduce' : 'Enlarge'} ${metric.title}`}
      aria-expanded={expanded}
      title={expanded ? 'Reduce' : 'Enlarge'}
      onclick={onexpand}
    >
      {#if expanded}<Minimize2 size={14} />{:else}<Maximize2 size={14} />{/if}
    </button>
  </header>
  <!-- Doubles as the tooltip: pointing at one chart updates the figure of every chart. -->
  <p class="figure">
    {#if current}
      <strong>{current.period.nights.length ? metric.format(current.value) : 'No night'}</strong>
      <span>{[hoursOf(current), periodLabel(current.period)].filter(Boolean).join(' · ')}</span>
    {:else}
      <strong>{metric.format(mean)}</strong>
      {#if mean !== null}<span>
          {['average', isSpan ? hoursOf(usual) : ''].filter(Boolean).join(' · ')}
        </span>{/if}
    {/if}
  </p>
  <div class="canvas" bind:clientWidth={width} bind:clientHeight={height}>
    <svg {width} {height} aria-hidden="true">
      {#if isSpan}
        <defs>
          <!-- The sky of the overview, anchored to the same clock hours. -->
          <linearGradient
            id={`${uid}-sky`}
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2="0"
            y1={y(9)}
            y2={y(26)}
          >
            <stop offset="0" stop-color="var(--sky-evening)" />
            <stop offset="0.22" stop-color="var(--sky-midnight)" />
            <stop offset="0.41" stop-color="var(--sky-midnight)" />
            <stop offset="0.6" stop-color="var(--sky-dawn)" />
            <stop offset="0.76" stop-color="var(--sky-morning)" />
            <stop offset="1" stop-color="var(--sky-noon)" />
          </linearGradient>
        </defs>
        <rect
          x={left}
          y={top}
          width={right - left}
          height={bottom - top}
          rx="6"
          fill={`url(#${uid}-sky)`}
        />
      {/if}
      {#each labels as label (label.value)}
        <line
          x1={left}
          x2={right}
          y1={y(label.value)}
          y2={y(label.value)}
          class={isSpan ? 'hour' : 'grid'}
        />
        <text x={left - 8} y={y(label.value) + 4} text-anchor="end">{label.text}</text>
      {/each}

      {#if active >= 0}
        <line x1={x(active)} x2={x(active)} y1={top} y2={bottom} class="cursor" />
      {/if}
      {#if metric.shape === 'line'}<path d={path} class="line" />{/if}
      {#each columns as column, index (column.period.index)}
        {#if isSpan}
          {#if column.start !== null && column.end !== null}
            <rect
              class="mark"
              class:lamp={index === active}
              x={x(index) - barWidth / 2}
              y={y(column.start)}
              width={barWidth}
              height={Math.max(3, y(column.end) - y(column.start))}
              rx={Math.min(5, barWidth / 2)}
            />
          {/if}
        {:else if column.value !== null}
          {#if metric.shape === 'line'}
            <circle
              class="mark dot"
              class:lamp={index === active}
              cx={x(index)}
              cy={y(column.value)}
              r={index === active ? dot + 1 : dot}
            />
          {:else}
            <path
              class={`mark ${metric.id === 'quality' ? qualityBand(column.value) : ''}`}
              class:zero={column.value === 0}
              class:lamp={index === active}
              d={bar(index, column.value)}
            />
          {/if}
        {/if}
      {/each}
      {#each isSpan ? [usual?.start ?? null, usual?.end ?? null] : [mean] as value, index (index)}
        {#if value !== null && range.nights.length > 1}
          <line x1={left} x2={right} y1={y(value)} y2={y(value)} class="mean" />
        {/if}
      {/each}

      {#if isSpan}
        {#each columns as { period, value }, index (period.index)}
          {#if value !== null && (columns.length - 1 - index) % shareEvery === 0}
            <text
              x={Math.min(x(index), right - 14)}
              y={bottom + 17}
              text-anchor="middle"
              class="share"
            >
              {Math.round(value)}%
            </text>
          {/if}
        {/each}
      {/if}
      {#each ticks as tick (tick.index)}
        <text x={tick.x} y={height - 4} text-anchor="middle">{tick.text}</text>
      {/each}
    </svg>
    {#if empty}<p class="empty">Not recorded on these dates.</p>{/if}
    <div
      class="plot"
      role="slider"
      tabindex="0"
      aria-label={metric.title}
      aria-valuemin={1}
      aria-valuemax={columns.length}
      aria-valuenow={position + 1}
      aria-valuetext={describe(columns[position])}
      style:left={`${left}px`}
      style:width={`${right - left}px`}
      onpointermove={(event) => onhighlight(indexAt(event))}
      onpointerleave={() => onhighlight(null)}
      onblur={() => onhighlight(null)}
      onclick={(event) => {
        place = indexAt(event);
        onchoose(place);
      }}
      onkeydown={keydown}
    ></div>
  </div>
  {#if extremes.length}
    <ul class="extremes">
      {#each extremes as extreme (extreme.label)}
        <li>
          {extreme.label}: <strong>{metric.format(extreme.value)}</strong>
          <button class="text-button" onclick={() => onopen(extreme.night.id)}>
            {dayLabel(extreme.night.date)}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</article>

<style>
  article {
    min-width: 0;
  }
  article,
  header {
    /* The sticky controls of the gallery wrap on narrow widths. */
    scroll-margin-top: calc(var(--bar, 0px) + 8px);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h4 {
    font-weight: 650;
  }
  header button {
    margin-right: -8px;
    color: var(--ink-3);
  }
  .figure {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 8px;
    color: var(--ink-2);
    font-size: 12px;
  }
  .figure strong {
    color: var(--ink);
    font-size: 19px;
    font-weight: 600;
    line-height: 1.3;
  }
  .canvas {
    position: relative;
    height: 168px;
    margin-top: 8px;
  }
  .expanded .canvas {
    height: 340px;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  text {
    fill: var(--ink-3);
    font-size: 12px;
  }
  .share {
    fill: var(--ink);
    font-weight: 600;
  }
  .grid {
    stroke: var(--line);
  }
  .hour {
    stroke: var(--ink);
    stroke-opacity: 0.09;
  }
  .mean {
    stroke: var(--ink-2);
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
  }
  .cursor {
    stroke: var(--lamp);
    stroke-opacity: 0.6;
  }
  .mark {
    fill: var(--q-mid);
  }
  .low {
    fill: var(--q-low);
  }
  .high {
    fill: var(--q-high);
  }
  .zero {
    fill: var(--line-strong);
  }
  .line {
    fill: none;
    stroke: var(--q-low);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .dot {
    stroke: var(--paper);
    stroke-width: 2;
    paint-order: stroke;
  }
  .mark.lamp {
    fill: var(--lamp);
  }
  .plot {
    position: absolute;
    inset-block: 0;
    border-radius: 6px;
    cursor: pointer;
    touch-action: pan-y;
  }
  .empty {
    position: absolute;
    inset: 0 0 24px;
    display: grid;
    place-items: center;
    color: var(--ink-2);
  }
  .extremes {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 28px;
    margin-top: 8px;
    color: var(--ink-2);
  }
  .extremes strong {
    color: var(--ink);
    font-weight: 600;
  }
</style>
