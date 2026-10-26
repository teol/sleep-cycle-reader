<script lang="ts">
  import { ChevronLeft, ChevronRight, MoveHorizontal } from 'lucide-svelte';
  import type { TrendPoint } from '#lib/contracts';
  import { dateLabel, duration } from '#lib/format';

  let { points: source }: { points: TrendPoint[] } = $props();
  let points = $derived([...source].sort((a, b) => a.date.localeCompare(b.date)));
  let chartWidth = $state(800);
  let selected = $state<number | null>(null);
  let showDuration = $state(true);
  let showQuality = $state(true);
  const left = 36,
    top = 24,
    bottom = 216;
  let right = $derived(Math.max(280, chartWidth) - 43);
  let timestamps = $derived(points.map((point) => Date.parse(`${point.date}T12:00:00Z`)));
  let firstTime = $derived(timestamps[0] ?? 0);
  let timeSpan = $derived((timestamps[timestamps.length - 1] ?? 0) - firstTime);
  let index = $derived(Math.min(Math.max(selected ?? points.length - 1, 0), points.length - 1));
  let current = $derived(points[index]);
  let maxHours = $derived(
    Math.max(
      12,
      Math.ceil(points.reduce((max, point) => Math.max(max, point.asleep / 3600), 0) / 3) * 3,
    ),
  );
  const x = (i: number) =>
    timeSpan === 0
      ? (left + right) / 2
      : left + ((timestamps[i] - firstTime) / timeSpan) * (right - left);
  const yDuration = (seconds: number) => bottom - (seconds / 3600 / maxHours) * (bottom - top);
  const yQuality = (quality: number) => bottom - (quality / 100) * (bottom - top);
  let durationPath = $derived(
    points
      .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${yDuration(p.asleep).toFixed(2)}`)
      .join(' '),
  );
  let qualityPath = $derived(
    points
      .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${yQuality(p.quality).toFixed(2)}`)
      .join(' '),
  );
  let tickCount = $derived(Math.min(chartWidth < 440 ? 3 : 5, Math.floor(timeSpan / 86400000) + 1));
  let ticks = $derived(
    Array.from({ length: tickCount }, (_, i) => ({
      x: tickCount === 1 ? (left + right) / 2 : left + (i / (tickCount - 1)) * (right - left),
      date: new Date(firstTime + (i / Math.max(1, tickCount - 1)) * timeSpan)
        .toISOString()
        .slice(0, 10),
    })),
  );
  function hover(event: PointerEvent) {
    const bounds =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget.getBoundingClientRect()
        : null;
    if (!bounds) return;
    const svgX = ((event.clientX - bounds.left) / bounds.width) * chartWidth;
    const time = firstTime + Math.max(0, Math.min(1, (svgX - left) / (right - left))) * timeSpan;
    let low = 0,
      high = timestamps.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (timestamps[mid] < time) low = mid + 1;
      else high = mid;
    }
    selected = low > 0 && time - timestamps[low - 1] < timestamps[low] - time ? low - 1 : low;
  }
</script>

<div class="panel chart-panel">
  <div class="panel-heading">
    <div>
      <div class="eyebrow">THE BIG PICTURE</div>
      <h2>Your sleep rhythm</h2>
      <p>Different nights. A clearer picture over time.</p>
    </div>
    <span class="subtle-tag">{points.length.toLocaleString('en-US')} nights</span>
  </div>
  <div class="chart-legend" aria-label="Chart series">
    <button
      class:muted-legend={!showDuration}
      aria-pressed={showDuration}
      onclick={() => {
        if (showQuality) showDuration = !showDuration;
      }}
      ><span class="legend-dot violet"></span>Time asleep
      <span class="legend-unit">hours</span></button
    >
    <button
      class:muted-legend={!showQuality}
      aria-pressed={showQuality}
      onclick={() => {
        if (showDuration) showQuality = !showQuality;
      }}
      ><span class="legend-dot sage"></span>Sleep quality
      <span class="legend-unit">%</span></button
    >
    <span class="goal-legend"><span></span>8h target</span>
  </div>
  {#if current}
    <div class="chart-readout" aria-live="polite" aria-atomic="true">
      <span
        >{dateLabel(current.date)}<span class="readout-year">, {current.date.slice(0, 4)}</span
        ></span
      >
      <strong><span class="legend-dot violet"></span>{duration(current.asleep)}</strong>
      <strong
        ><span class="legend-dot sage"></span>{current.quality}%
        <span class="readout-label">quality</span></strong
      >
    </div>
    <div
      class="chart-canvas"
      bind:clientWidth={chartWidth}
      role="group"
      aria-label="Interactive sleep chart"
      onpointermove={hover}
    >
      <svg
        viewBox={`0 0 ${Math.max(280, chartWidth)} 252`}
        role="img"
        aria-label="Time asleep in hours and sleep quality in percent, by wake date. Use the date slider below to explore each night."
      >
        <defs
          ><linearGradient id="sleep-area" x1="0" y1="0" x2="0" y2="1"
            ><stop offset="0%" stop-color="var(--chart-area)" stop-opacity="0.19" /><stop
              offset="100%"
              stop-color="var(--chart-area)"
              stop-opacity="0.015"
            /></linearGradient
          ></defs
        >
        {#each [0, 1, 2, 3, 4] as tick}
          {@const y = bottom - (tick / 4) * (bottom - top)}
          <line
            x1={left}
            x2={right}
            y1={y}
            y2={y}
            stroke="var(--chart-grid)"
            stroke-dasharray="3 5"
          />
          <text x="25" y={y + 4} text-anchor="end" class="axis-text">{(maxHours * tick) / 4}h</text>
          <text x={right + 11} y={y + 4} class="axis-text">{tick * 25}%</text>
        {/each}
        <line
          x1={left}
          x2={right}
          y1={yDuration(28800)}
          y2={yDuration(28800)}
          stroke="var(--chart-target)"
          stroke-dasharray="5 5"
          opacity="0.8"
        />
        {#if showDuration}
          <path
            d={`${durationPath} L${x(points.length - 1)},${bottom} L${x(0)},${bottom} Z`}
            fill="url(#sleep-area)"
          />
          <path
            d={durationPath}
            fill="none"
            stroke="var(--chart-duration)"
            stroke-width="2.5"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
        {/if}
        {#if showQuality}<path
            d={qualityPath}
            fill="none"
            stroke="var(--chart-quality)"
            stroke-width="2"
            stroke-linejoin="round"
            stroke-linecap="round"
          />{/if}
        <line
          x1={x(index)}
          x2={x(index)}
          y1={top}
          y2={bottom}
          stroke="var(--chart-cursor)"
          stroke-dasharray="3 4"
        />
        {#if showDuration}<circle
            cx={x(index)}
            cy={yDuration(current.asleep)}
            r="4.5"
            fill="var(--chart-duration)"
            stroke="var(--surface)"
            stroke-width="2"
          />{/if}
        {#if showQuality}<circle
            cx={x(index)}
            cy={yQuality(current.quality)}
            r="4"
            fill="var(--chart-quality-point)"
            stroke="var(--surface)"
            stroke-width="2"
          />{/if}
        {#each ticks as tick, i}<text
            x={tick.x}
            y="242"
            text-anchor={tickCount === 1
              ? 'middle'
              : i === 0
                ? 'start'
                : i === tickCount - 1
                  ? 'end'
                  : 'middle'}
            class="axis-text">{dateLabel(tick.date)}</text
          >{/each}
      </svg>
    </div>
    <div class="chart-navigation">
      <span><MoveHorizontal size={14} />Explore your nights</span>
      <button
        class="icon-button"
        aria-label="Previous night in chart"
        disabled={index <= 0}
        onclick={() => (selected = index - 1)}><ChevronLeft size={16} /></button
      >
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
        onclick={() => (selected = index + 1)}><ChevronRight size={16} /></button
      >
    </div>
  {/if}
</div>
