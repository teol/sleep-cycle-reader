<script lang="ts">
  import { CalendarDays } from 'lucide-svelte';
  import type { WeekdayPoint } from '#lib/contracts';
  import { duration, numberLabel } from '#lib/format';
  let { points }: { points: WeekdayPoint[] } = $props();
  let selected = $state<number | null>(null);
  let ordered = $derived([...points].sort((a, b) => a.day - b.day));
  let maxHours = $derived(Math.max(10, ...points.map((p) => (p.averageAsleep ?? 0) / 3600)));
  let current = $derived(points.find((p) => p.day === selected));
  let best = $derived(
    [...points]
      .filter((p) => p.averageAsleep != null)
      .sort((a, b) => (b.averageAsleep ?? 0) - (a.averageAsleep ?? 0))[0],
  );
</script>

<div class="panel weekday-panel">
  <div class="panel-heading">
    <div>
      <div class="eyebrow">LITTLE PATTERNS</div>
      <h2>A week of rest</h2>
      <p>Average time asleep, by wake day.</p>
    </div>
    <CalendarDays size={19} class="soft-icon" />
  </div>
  <div class="weekday-chart">
    <div class="weekday-scale">
      <span>{Math.round(maxHours)}h</span><span>{Math.round(maxHours / 2)}h</span><span>0h</span>
    </div>
    <div class="weekday-bars">
      <div class="weekday-grid"><i></i><i></i><i></i></div>
      {#each ordered as point}
        {@const height = ((point.averageAsleep ?? 0) / 3600 / maxHours) * 138}
        <button
          class="weekday-bar"
          class:selected={selected === point.day}
          class:best={best?.day === point.day}
          aria-pressed={selected === point.day}
          aria-label={`${point.label}: ${duration(point.averageAsleep)}, ${point.count} nights. Select for details.`}
          onclick={() => (selected = point.day)}
        >
          <svg
            viewBox="0 0 36 150"
            role="img"
            aria-label={`${point.label} average sleep: ${duration(point.averageAsleep)}`}
            ><rect
              x="5"
              y={148 - Math.max(3, height)}
              width="26"
              height={Math.max(3, height)}
              rx="6"
              fill={point.count ? 'currentColor' : 'var(--chart-empty)'}
            /></svg
          >
          <span>{point.label.slice(0, 1)}</span>
        </button>
      {/each}
    </div>
  </div>
  <div class="weekday-insight" aria-live="polite">
    {#if current}
      <span class="insight-dot"></span>
      <div>
        <strong>{current.label} · {duration(current.averageAsleep)}</strong>
        <p>
          {current.count}
          {current.count === 1 ? 'night' : 'nights'} · {numberLabel(current.averageQuality, '%')} quality
        </p>
      </div>
    {:else if best}
      <span class="insight-dot"></span>
      <div>
        <strong>{best.label} has your longest rest</strong>
        <p>
          {duration(best.averageAsleep)} on average · select a day to explore
        </p>
      </div>
    {:else}<p>More nights will reveal your weekly rhythm.</p>{/if}
  </div>
</div>
