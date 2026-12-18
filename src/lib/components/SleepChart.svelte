<script lang="ts">
  import { ChevronLeft, ChevronRight } from 'lucide-svelte';
  import type { TrendPoint } from '#lib/contracts';
  import { dateLabel, dayLabel, duration } from '#lib/format';
  import { rollingMean, timeTicks } from '#lib/sky';

  let { points: source }: { points: TrendPoint[] } = $props();

  const AVERAGE_DAYS = 14;
  const TARGET = 8;
  let points = $derived([...source].sort((a, b) => a.date.localeCompare(b.date)));
  let width = $state(800);
  let height = $state(480);
  let selected = $state<number | null>(null);
  let showDuration = $state(true);
  let showQuality = $state(true);

  let times = $derived(points.map((point) => Date.parse(`${point.date}T12:00:00Z`)));
  let first = $derived(times[0] ?? 0);
  let span = $derived((times.at(-1) ?? 0) - first);
  let index = $derived(Math.min(Math.max(selected ?? points.length - 1, 0), points.length - 1));
  let current = $derived(points[index]);
  // A handful of nights reads best as a plain line; long histories need an average to be legible.
  let averaged = $derived(points.length > 45);

  const left = 44;
  let right = $derived(Math.max(260, width) - 14);
  const x = (time: number) =>
    span === 0 ? (left + right) / 2 : left + ((time - first) / span) * (right - left);
  let ticks = $derived(timeTicks(first, first + span, Math.max(2, Math.floor(width / 100))));

  /** Two measures with different units get two plots on one time axis, never two scales on one. */
  let plots = $derived.by(() => {
    const series = [
      {
        key: 'asleep',
        shown: showDuration,
        share: 1.35,
        label: 'Time asleep',
        values: points.map((point) => point.asleep / 3600),
        step: 2,
        unit: 'h',
        ceiling: Infinity,
      },
      {
        key: 'quality',
        shown: showQuality,
        share: 1,
        label: 'Sleep quality',
        values: points.map((point) => point.quality),
        step: 20,
        unit: '%',
        ceiling: 100,
      },
    ].filter((item) => item.shown);
    const gap = 42;
    const free = Math.max(300, height) - 30 - gap * series.length;
    const total = series.reduce((sum, item) => sum + item.share, 0);
    let offset = 0;
    return series.map((item) => {
      const top = offset + gap;
      const bottom = top + (free * item.share) / total;
      offset = bottom;
      const reach = item.key === 'asleep' ? [...item.values, TARGET] : item.values;
      // One step below the ceiling at most: the axis needs a height even when every value is 100%.
      const low = Math.max(
        0,
        Math.min(
          item.ceiling - item.step,
          Math.floor(reach.reduce((a, b) => Math.min(a, b), Infinity) / item.step) * item.step,
        ),
      );
      const high = Math.min(
        item.ceiling,
        Math.max(
          low + item.step,
          Math.ceil(reach.reduce((a, b) => Math.max(a, b), 0) / item.step) * item.step,
        ),
      );
      const y = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top);
      const line = averaged ? rollingMean(times, item.values, AVERAGE_DAYS) : item.values;
      return {
        ...item,
        top,
        bottom,
        y,
        line,
        path: line
          .map(
            (value, i) =>
              // A pause in the recordings stays a gap instead of an invented straight line.
              `${i && times[i] - times[i - 1] <= AVERAGE_DAYS * 86_400_000 ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(value).toFixed(1)}`,
          )
          .join(''),
        grid: Array.from(
          { length: Math.round((high - low) / item.step) + 1 },
          (_, i) => low + i * item.step,
        ),
      };
    });
  });

  function hover(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const time =
      first + Math.max(0, Math.min(1, (event.clientX - box.left - left) / (right - left))) * span;
    let best = 0;
    for (let i = 1; i < times.length; i += 1)
      if (Math.abs(times[i] - time) <= Math.abs(times[best] - time)) best = i;
    selected = best;
  }
</script>

<section class="chart" aria-label="Sleep over time">
  <div class="head">
    <div class="series" role="group" aria-label="Chart series">
      <button
        aria-pressed={showDuration}
        onclick={() => {
          if (showQuality) showDuration = !showDuration;
        }}
      >
        Time asleep
      </button>
      <button
        aria-pressed={showQuality}
        onclick={() => {
          if (showDuration) showQuality = !showQuality;
        }}
      >
        Sleep quality
      </button>
    </div>
    {#if averaged}
      <ul class="key">
        <li><i class="dot"></i>One night</li>
        <li><i class="line"></i>{AVERAGE_DAYS}-day average</li>
      </ul>
    {/if}
  </div>
  {#if current}
    <div
      class="canvas"
      bind:clientWidth={width}
      bind:clientHeight={height}
      role="group"
      aria-label="Interactive sleep chart"
      onpointermove={hover}
    >
      <svg
        {width}
        {height}
        role="img"
        aria-label="Time asleep in hours, above sleep quality in percent, by wake date. Use the date slider below to explore each night."
      >
        {#each plots as plot (plot.key)}
          <text x={left} y={plot.top - 16} class="title">{plot.label}</text>
          {#each plot.grid as value (value)}
            <line x1={left} x2={right} y1={plot.y(value)} y2={plot.y(value)} class="grid" />
            <text x={left - 10} y={plot.y(value) + 4} text-anchor="end">{value}{plot.unit}</text>
          {/each}
          {#if plot.key === 'asleep'}
            <line x1={left} x2={right} y1={plot.y(TARGET)} y2={plot.y(TARGET)} class="target" />
          {/if}
          {#if averaged || points.length <= 45}
            {#each plot.values as value, i (points[i].id)}
              <circle
                cx={x(times[i])}
                cy={plot.y(value)}
                r={averaged ? 1.6 : 3}
                class:faint={averaged}
                class="night"
              />
            {/each}
          {/if}
          <path d={plot.path} />
          {#if plot.key === 'asleep'}
            <text x={left + 6} y={plot.y(TARGET) - 6} class="target-label">8h target</text>
          {/if}
          <line
            x1={x(times[index])}
            x2={x(times[index])}
            y1={plot.top}
            y2={plot.bottom}
            class="cursor"
          />
          <circle cx={x(times[index])} cy={plot.y(plot.values[index])} r="5" class="lamp" />
        {/each}
        {#each ticks as tick (tick.time)}
          <text
            x={x(tick.time)}
            y={height - 8}
            text-anchor={x(tick.time) > right - 50 ? 'end' : 'start'}
          >
            {tick.label}
          </text>
        {/each}
      </svg>
    </div>
    <div class="scrub">
      <p class="readout" aria-live="polite" aria-atomic="true">
        <strong>{dayLabel(current.date)}</strong>
        <span>{duration(current.asleep)} asleep</span>
        <span>{current.quality}% quality</span>
      </p>
      <button
        class="icon-button"
        aria-label="Previous night in chart"
        disabled={index <= 0}
        onclick={() => (selected = index - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <input
        type="range"
        aria-label="Select a night in the sleep chart"
        aria-valuetext={`${dateLabel(current.date, true)}, ${duration(current.asleep)} asleep, ${current.quality}% quality`}
        min="0"
        max={Math.max(0, points.length - 1)}
        value={index}
        oninput={(event) => (selected = Number(event.currentTarget.value))}
      />
      <button
        class="icon-button"
        aria-label="Next night in chart"
        disabled={index >= points.length - 1}
        onclick={() => (selected = index + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  {/if}
</section>

<style>
  .chart {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 20px;
  }
  .series {
    display: flex;
    gap: 6px;
  }
  .series button {
    height: 28px;
    padding: 0 11px;
    border: 1px solid var(--line-strong);
    border-radius: 7px;
    color: var(--ink-3);
    font-weight: 550;
    cursor: pointer;
  }
  .series button:hover {
    color: var(--ink);
  }
  .series button[aria-pressed='true'] {
    border-color: transparent;
    background: var(--sunken);
    color: var(--ink);
  }
  .key {
    display: flex;
    gap: 16px;
    color: var(--ink-2);
  }
  .key li {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--q-low);
  }
  .line {
    width: 16px;
    height: 2.5px;
    border-radius: 2px;
    background: var(--q-high);
  }
  .canvas {
    position: relative;
    flex: 1;
    min-height: 360px;
    cursor: crosshair;
    touch-action: pan-y;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  text {
    fill: var(--ink-3);
    font-size: 12px;
  }
  .title {
    fill: var(--ink);
    font-size: 13px;
    font-weight: 600;
  }
  .grid {
    stroke: var(--line);
  }
  .target {
    stroke: var(--ink-2);
    stroke-dasharray: 2 5;
    stroke-linecap: round;
  }
  .target-label {
    fill: var(--ink-2);
    paint-order: stroke;
    stroke: var(--paper);
    stroke-width: 4px;
    stroke-linejoin: round;
  }
  path {
    fill: none;
    stroke: var(--q-high);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .night {
    fill: var(--q-high);
  }
  .faint {
    fill: var(--q-low);
    fill-opacity: 0.75;
  }
  .cursor {
    stroke: var(--lamp);
    stroke-opacity: 0.6;
  }
  .lamp {
    fill: var(--lamp);
    stroke: var(--paper);
    stroke-width: 2;
  }
  .scrub {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 6px;
    padding-top: 10px;
  }
  .readout {
    display: flex;
    flex-wrap: wrap;
    gap: 0 14px;
    min-width: 340px;
    color: var(--ink-2);
  }
  .readout strong {
    min-width: 122px;
    color: var(--ink);
    font-weight: 650;
  }
  input {
    flex: 1;
    min-width: 120px;
    height: 20px;
    appearance: none;
    background: linear-gradient(var(--line-strong), var(--line-strong)) center / 100% 2px no-repeat;
    cursor: pointer;
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: 14px;
    height: 14px;
    border: 2px solid var(--paper);
    border-radius: 50%;
    background: var(--lamp);
  }
  input::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border: 2px solid var(--paper);
    border-radius: 50%;
    background: var(--lamp);
  }
  @media (max-width: 760px) {
    .readout {
      min-width: 100%;
    }
  }
</style>
