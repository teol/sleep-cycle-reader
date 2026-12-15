<script lang="ts">
  import type { Summary, TrendPoint } from '#lib/contracts';
  import { clock, dateLabel, dayLabel, duration, numberLabel } from '#lib/format';
  import {
    clockLabel,
    nightSpan,
    qualityBand,
    skyWindow,
    timeTicks,
    usualNight,
    type NightSpan,
  } from '#lib/sky';

  let {
    points,
    summary,
    filtered,
    openId,
    onopen,
  }: {
    points: TrendPoint[];
    summary: Summary;
    filtered: boolean;
    openId: string | null;
    onopen: (id: string) => void;
  } = $props();

  const uid = $props.id();
  let width = $state(1200);
  let height = $state(700);
  let headHeight = $state(130);
  let footHeight = $state(100);
  let hovered = $state<string | null>(null);
  // The keyboard resumes from the last night reached or read, once nothing is highlighted.
  let place = $state<string | null>(null);
  // Hiding and showing the view restarts CSS animations: the nights arrive only once.
  let arriving = $state(true);

  let nights = $derived(
    points
      .map((point) => ({
        ...point,
        span: nightSpan(point),
        time: Date.parse(`${point.date}T12:00:00Z`),
      }))
      .filter((night): night is typeof night & { span: NightSpan } => night.span !== null),
  );
  let spans = $derived(nights.map((night) => night.span));
  let usual = $derived(usualNight(spans));
  let hours = $derived(skyWindow(spans));
  let beyond = $derived(
    spans.filter((span) => span.start < hours.start || span.end > hours.end).length,
  );

  // The plot sits between the headline and the figures, over one continuous sky.
  let narrow = $derived(width < 640);
  let left = $derived(narrow ? 52 : 84);
  let right = $derived(width - (narrow ? 16 : 112));
  let top = $derived(headHeight + 10);
  let bottom = $derived(Math.max(top + 200, height - footHeight - 34));
  const y = (hour: number) =>
    top + ((hour - hours.start) / (hours.end - hours.start)) * (bottom - top);

  let first = $derived(nights[0]?.time ?? 0);
  let last = $derived(nights.at(-1)?.time ?? 0);
  let days = $derived(Math.round((last - first) / 86_400_000) + 1);
  let step = $derived((right - left) / days);
  let barWidth = $derived(Math.min(22, Math.max(1.25, step * (step < 5 ? 0.82 : 0.7))));
  const x = (time: number) => left + (Math.round((time - first) / 86_400_000) + 0.5) * step;

  function bar(span: NightSpan) {
    const from = Math.min(Math.max(span.start, hours.start), hours.end);
    const to = Math.max(Math.min(span.end, hours.end), hours.start);
    // A session entirely outside the window stays visible as a mark on its edge.
    const size = Math.max(3, y(to) - y(from));
    return { y: Math.min(y(from), bottom - size), height: size };
  }

  let hourLines = $derived.by(() => {
    const every = hours.end - hours.start > 14 || bottom - top < 260 ? 3 : 2;
    const lines: number[] = [];
    for (let hour = Math.ceil(hours.start / every) * every; hour <= hours.end; hour += every)
      lines.push(hour);
    return lines;
  });
  let ticks = $derived(timeTicks(first, last, Math.max(2, Math.floor((right - left) / 92))));

  let active = $derived(
    nights.find((night) => night.id === hovered) ?? nights.find((night) => night.id === openId),
  );
  let activeIndex = $derived.by(() => {
    const index = active ? nights.indexOf(active) : nights.findIndex((night) => night.id === place);
    return index < 0 ? nights.length - 1 : index;
  });
  $effect(() => {
    if (openId) place = openId;
  });
  let tip = $derived(nights.find((night) => night.id === hovered));
  let tipOnLeft = $derived(tip ? x(tip.time) > width - 260 : false);

  function nearest(event: PointerEvent | MouseEvent): string | null {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const targetX = event.clientX - box.left + left;
    const targetY = event.clientY - box.top + top;
    let best: string | null = null;
    let across = Infinity;
    let along = Infinity;
    for (const night of nights) {
      const dx = Math.abs(x(night.time) - targetX);
      if (dx > across) continue;
      // Sessions with the same wake date share a column: the bar under the pointer wins.
      const shape = bar(night.span);
      const dy = Math.max(shape.y - targetY, targetY - shape.y - shape.height, 0);
      if (dx < across || dy <= along) {
        best = night.id;
        across = dx;
        along = dy;
      }
    }
    return best;
  }

  function keydown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const moves: Record<string, number> = {
      ArrowLeft: activeIndex - 1,
      ArrowDown: activeIndex - 1,
      ArrowRight: activeIndex + 1,
      ArrowUp: activeIndex + 1,
      PageDown: activeIndex - 7,
      PageUp: activeIndex + 7,
      Home: 0,
      End: nights.length - 1,
    };
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const night = nights[activeIndex];
      if (night) onopen(night.id);
    } else if (event.key in moves) {
      event.preventDefault();
      event.stopPropagation();
      hovered = nights[Math.min(nights.length - 1, Math.max(0, moves[event.key]))]?.id ?? null;
      place = hovered;
    }
  }
  const describe = (night: (typeof nights)[number]) =>
    `${dateLabel(night.date, true)}: in bed ${clock(night.bedtime)} to ${clock(night.wakeTime)}, ${duration(night.asleep)} asleep, ${night.quality}% quality`;
</script>

<div class="sky" bind:clientWidth={width} bind:clientHeight={height}>
  <svg {width} {height} aria-hidden="true">
    <defs>
      <!-- Stops are anchored to clock hours, so the background doubles as the time axis. -->
      <linearGradient
        id={`${uid}-sky`}
        gradientUnits="userSpaceOnUse"
        x1="0"
        x2="0"
        y1={y(6)}
        y2={y(26)}
      >
        <stop offset="0" stop-color="var(--sky-dusk)" />
        <stop offset="0.15" stop-color="var(--sky-dusk)" />
        <stop offset="0.25" stop-color="var(--sky-evening)" />
        <stop offset="0.36" stop-color="var(--sky-midnight)" />
        <stop offset="0.5" stop-color="var(--sky-midnight)" />
        <stop offset="0.66" stop-color="var(--sky-dawn)" />
        <stop offset="0.8" stop-color="var(--sky-morning)" />
        <stop offset="1" stop-color="var(--sky-noon)" />
      </linearGradient>
      <!-- The window itself stays paper-colored at its top edge, whatever the first hour is. -->
      <linearGradient id={`${uid}-top`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="var(--sky-dusk)" />
        <stop offset="1" stop-color="var(--sky-dusk)" stop-opacity="0" />
      </linearGradient>
    </defs>
    <rect {width} {height} fill={`url(#${uid}-sky)`} />
    <rect {width} height={top} fill={`url(#${uid}-top)`} />

    {#each hourLines as hour (hour)}
      <line x1={left} x2={right} y1={y(hour)} y2={y(hour)} class="hour" />
      <text x={left - 14} y={y(hour) + 4} text-anchor="end">{clockLabel(hour, false)}</text>
    {/each}
    {#each ticks as tick (tick.time)}
      <text
        x={Math.min(x(tick.time), right - 14)}
        y={bottom + 22}
        text-anchor={nights.length === 1 ? 'middle' : 'start'}>{tick.label}</text
      >
    {/each}

    <g
      class="nights"
      class:arriving
      class:dimmed={!!active}
      onanimationend={() => (arriving = false)}
    >
      {#each nights as night (night.id)}
        {@const shape = bar(night.span)}
        <rect
          class={qualityBand(night.quality)}
          x={x(night.time) - barWidth / 2}
          y={shape.y}
          width={barWidth}
          height={shape.height}
          rx={Math.min(barWidth / 2, 5)}
        />
      {/each}
    </g>

    {#if usual && !narrow && nights.length > 1}
      {#each [usual.start, usual.end] as hour, index (index)}
        {#if hour >= hours.start && hour <= hours.end}
          <line x1={left} x2={right + 8} y1={y(hour)} y2={y(hour)} class="usual" />
          <text x={right + 14} y={y(hour) - 1} class="usual-time">{clockLabel(hour)}</text>
          <text x={right + 14} y={y(hour) + 13}>{index ? 'usual wake' : 'usual bedtime'}</text>
        {/if}
      {/each}
    {/if}

    {#if active}
      {@const shape = bar(active.span)}
      {@const size = Math.max(barWidth, 4)}
      <rect
        class="lamp"
        x={x(active.time) - size / 2}
        y={shape.y}
        width={size}
        height={shape.height}
        rx={Math.min(size / 2, 5)}
      />
    {/if}
  </svg>

  <header bind:clientHeight={headHeight}>
    <h1 class="display">
      {#if summary.averageAsleep != null}
        {#if filtered}
          {summary.count === 1
            ? 'On this night'
            : `On these ${summary.count.toLocaleString('en-US')} nights`}
          you slept {duration(summary.averageAsleep)}{#if usual}, {summary.count === 1
              ? ''
              : 'usually '}from {clockLabel(usual.start)} to {clockLabel(usual.end)}{/if}.
        {:else}
          You sleep {duration(summary.averageAsleep)} a night{#if usual}, usually from {clockLabel(
              usual.start,
            )} to {clockLabel(usual.end)}{/if}.
        {/if}
      {/if}
    </h1>
  </header>

  {#if nights.length}
    <div
      class="plot"
      role="slider"
      tabindex="0"
      aria-label="Nights by bedtime and wake time"
      aria-valuemin={1}
      aria-valuemax={nights.length}
      aria-valuenow={activeIndex + 1}
      aria-valuetext={describe(nights[activeIndex])}
      style:left={`${left}px`}
      style:top={`${top}px`}
      style:width={`${Math.max(0, right - left)}px`}
      style:height={`${bottom - top}px`}
      onpointermove={(event) => (hovered = nearest(event))}
      onpointerleave={() => (hovered = null)}
      onblur={() => (hovered = null)}
      onclick={(event) => {
        const id = nearest(event);
        if (id) onopen(id);
      }}
      onkeydown={keydown}
    ></div>
  {/if}

  {#if tip}
    {@const shape = bar(tip.span)}
    <div
      class="tip"
      class:flip={tipOnLeft}
      aria-hidden="true"
      style:left={`${x(tip.time) + (tipOnLeft ? -14 : 14)}px`}
      style:top={`${Math.min(shape.y + 12, bottom - 96)}px`}
    >
      <strong>{dayLabel(tip.date)}</strong>
      <span>{clock(tip.bedtime)} to {clock(tip.wakeTime)}</span>
      <span>{duration(tip.asleep)} asleep, {tip.quality}% quality</span>
    </div>
  {/if}

  <footer bind:clientHeight={footHeight}>
    <dl>
      <div>
        <dd class="display">{numberLabel(summary.averageQuality, '%')}</dd>
        <dt>sleep quality</dt>
      </div>
      <div>
        <dd class="display">{numberLabel(summary.efficiency, '%')}</dd>
        <dt>of time in bed asleep</dt>
      </div>
      <div>
        <dd class="display">{numberLabel(summary.goalNights)}</dd>
        <dt>
          of {numberLabel(summary.count)}
          {summary.count === 1 ? 'night' : 'nights'} at 8h or more
        </dt>
      </div>
      <div>
        <dd class="display">{numberLabel(summary.averageRegularity, '%')}</dd>
        <dt>regularity</dt>
      </div>
    </dl>
    <div class="key">
      <ul aria-label="Bar color shows sleep quality">
        <li>Quality</li>
        <li><i class="low"></i>below 60%</li>
        <li><i class="mid"></i>60 to 79%</li>
        <li><i class="high"></i>80% and up</li>
      </ul>
      {#if beyond}
        <p>
          {beyond.toLocaleString('en-US')}
          {beyond === 1 ? 'session extends' : 'sessions extend'} past the hours shown.
        </p>
      {/if}
    </div>
  </footer>
</div>

<style>
  .sky {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 100%;
    overflow: hidden;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  text {
    fill: var(--ink-2);
    font-size: 12px;
  }
  .hour {
    stroke: var(--ink);
    stroke-opacity: 0.09;
  }
  .usual {
    stroke: var(--ink);
    stroke-opacity: 0.55;
    stroke-dasharray: 2 5;
    stroke-linecap: round;
  }
  .usual-time {
    fill: var(--ink);
    font-weight: 600;
  }
  .low {
    fill: var(--q-low);
    background: var(--q-low);
  }
  .mid {
    fill: var(--q-mid);
    background: var(--q-mid);
  }
  .high {
    fill: var(--q-high);
    background: var(--q-high);
  }
  .lamp {
    fill: var(--lamp);
  }
  .nights {
    transition: opacity 0.15s;
  }
  .arriving {
    animation: pass 1.1s cubic-bezier(0.3, 0, 0.2, 1) both;
  }
  .dimmed {
    opacity: 0.55;
  }
  /* Nights go by once, from the first to the latest. */
  @keyframes pass {
    from {
      clip-path: inset(0 100% 0 0);
    }
    to {
      clip-path: inset(0 0 0 0);
    }
  }
  header {
    position: relative;
    padding: 26px var(--gutter) 18px;
    pointer-events: none;
  }
  h1 {
    max-width: 23em;
    font-size: clamp(24px, 3.1vw, 42px);
  }
  .plot {
    position: absolute;
    cursor: pointer;
    border-radius: 6px;
    touch-action: pan-y;
  }
  .tip {
    position: absolute;
    z-index: 2;
    display: grid;
    gap: 1px;
    padding: 9px 12px;
    border-radius: 8px;
    background: var(--surface);
    box-shadow: var(--shadow);
    color: var(--ink-2);
    white-space: nowrap;
    pointer-events: none;
  }
  .tip strong {
    color: var(--ink);
    font-weight: 600;
  }
  .flip {
    transform: translateX(-100%);
  }
  footer {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px 32px;
    /* Reserves the plot: the chart is drawn behind, between both blocks. */
    margin-top: 290px;
    padding: 14px var(--gutter) 22px;
    pointer-events: none;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 40px;
  }
  dl div {
    display: flex;
    flex-direction: column;
  }
  dd {
    font-size: 25px;
  }
  dt,
  .key {
    color: var(--ink-2);
  }
  .key {
    font-size: 12px;
  }
  .key ul {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
  }
  .key li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .key i {
    width: 5px;
    height: 14px;
    border-radius: 3px;
  }
  .key p {
    margin-top: 3px;
  }
  @media (max-width: 760px) {
    dl {
      display: grid;
      grid-template-columns: 1fr 1fr;
      width: 100%;
    }
  }
</style>
