<script lang="ts">
  import type { WeekdayPoint } from '#lib/contracts';
  import { duration, numberLabel } from '#lib/format';

  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  let { points }: { points: WeekdayPoint[] } = $props();
  let ordered = $derived([...points].sort((a, b) => a.day - b.day));
  let longest = $derived(Math.max(1, ...points.map((point) => point.averageAsleep ?? 0)));
  let best = $derived(
    points
      .filter((point) => point.averageAsleep != null)
      .sort((a, b) => (b.averageAsleep ?? 0) - (a.averageAsleep ?? 0))[0],
  );
</script>

<section class="week" aria-labelledby="week-title">
  <h2 id="week-title">By wake day</h2>
  <p>
    {#if best}You sleep longest into {names[best.day]}.{:else}Import more nights to compare days.{/if}
  </p>
  <ul>
    {#each ordered as point (point.day)}
      <li
        class="weekday-row"
        class:best={best?.day === point.day}
        aria-label={`${names[point.day]}: ${duration(point.averageAsleep)} asleep on average, ${numberLabel(point.averageQuality, '%')} quality, ${point.count} ${point.count === 1 ? 'night' : 'nights'}`}
      >
        <span class="day">{names[point.day]}</span>
        <strong>{point.averageAsleep == null ? 'No nights' : duration(point.averageAsleep)}</strong>
        <span class="bar"
          ><i style:width={`${((point.averageAsleep ?? 0) / longest) * 100}%`}></i></span
        >
        <span class="more"
          >{#if point.count}{numberLabel(point.averageQuality, '%')} quality over {point.count.toLocaleString(
              'en-US',
            )}
            {point.count === 1 ? 'night' : 'nights'}{/if}</span
        >
      </li>
    {/each}
  </ul>
</section>

<style>
  h2 {
    font-size: 15px;
    font-weight: 650;
  }
  p {
    margin-top: 2px;
    color: var(--ink-2);
  }
  ul {
    display: grid;
    gap: 12px;
    margin-top: 18px;
  }
  li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 3px 12px;
  }
  .day {
    font-weight: 550;
  }
  strong {
    font-weight: 600;
  }
  .bar,
  .more {
    grid-column: 1 / -1;
  }
  .bar {
    height: 8px;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 0 4px 4px 0;
    background: var(--q-low);
  }
  .best .bar i {
    background: var(--q-high);
  }
  .more {
    min-height: 1.4em;
    color: var(--ink-3);
    font-size: 12px;
  }
</style>
