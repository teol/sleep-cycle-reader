<script lang="ts">
  import { ArrowLeft, ArrowRight, LoaderCircle, X } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import type { SleepNight } from '#lib/contracts';
  import { noteTagLabels } from '#lib/filters';
  import { clock, dateLabel, duration, notesLabel, numberLabel, pressureLabel } from '#lib/format';
  import { clockLabel, nightSpan, skyWindow } from '#lib/sky';

  let {
    night,
    date,
    loading,
    error,
    onclose,
    onretry,
    onprevious,
    onnext,
    onnote,
  }: {
    night: SleepNight | null;
    /** Names the requested night while it has no details, in particular after an error. */
    date?: string;
    loading: boolean;
    error: string;
    onclose: () => void;
    onretry: () => void;
    /** Undefined at either end of the nights in view. */
    onprevious?: () => void;
    onnext?: () => void;
    /** Shows the effect of one of the notes of this night. */
    onnote?: (tag: { value: string; label: string }) => void;
  } = $props();

  let title: HTMLElement;
  onMount(() => title.focus({ preventScroll: true }));

  const missing = 'Not recorded';
  let span = $derived(night ? nightSpan(night) : null);
  let band = $derived(skyWindow(span ? [span] : []));
  const at = (hour: number) => ((hour - band.start) / (band.end - band.start)) * 100;

  let groups = $derived(
    night
      ? [
          {
            title: 'Sleep',
            rows: [
              ['Time in bed', duration(night.inBed)],
              ['Time to fall asleep', duration(night.onset)],
              ['Regularity', numberLabel(night.regularity, '%')],
              ['Movements', numberLabel(night.movements, ' / hour', 1)],
            ],
          },
          {
            title: 'Breathing and sound',
            rows: [
              ['Snoring detected', night.didSnore ? 'Yes' : 'No'],
              ['Snoring time', duration(night.snoring)],
              ['Other snoring', duration(night.otherSnoring)],
              ['Coughing', numberLabel(night.coughing, ' / hour', 1)],
              ['Breathing disruptions', numberLabel(night.breathing, ' / hour', 1)],
              ['Ambient noise', numberLabel(night.noise, ' dB', 1)],
            ],
          },
          {
            title: 'Day and surroundings',
            rows: [
              ['City', night.city || missing],
              ['Weather', night.weather || missing],
              ['Temperature', numberLabel(night.temperature, ' °C', 1)],
              ['Air pressure', pressureLabel(night.pressure)],
              ['Ambient light', numberLabel(night.light, ' lux', 1)],
              ['Steps', numberLabel(night.steps)],
            ],
          },
          {
            title: 'Alertness on waking',
            rows: [
              ['Alertness score', numberLabel(night.alertness, '', 2)],
              ['Reaction time', numberLabel(night.reactionTime, ' seconds', 3)],
              ['Alertness accuracy', numberLabel(night.accuracy, '%', 3)],
            ],
          },
        ].map((group) => ({
          ...group,
          rows: group.rows.filter(([, value]) => value !== missing),
          absent: group.rows.filter(([, value]) => value === missing).map(([label]) => label),
        }))
      : [],
  );
  let absent = $derived(groups.flatMap((group) => group.absent));
</script>

<div class="panel" role="dialog" aria-labelledby="night-title">
  <header>
    <h2 id="night-title" tabindex="-1" bind:this={title}>
      {night || date ? dateLabel(night?.date ?? date ?? '', true) : 'Night details'}
    </h2>
    <button
      class="icon-button"
      aria-label="Previous night"
      title="Previous night (←)"
      disabled={!onprevious}
      onclick={onprevious}
    >
      <ArrowLeft size={16} />
    </button>
    <button
      class="icon-button"
      aria-label="Next night"
      title="Next night (→)"
      disabled={!onnext}
      onclick={onnext}
    >
      <ArrowRight size={16} />
    </button>
    <button
      class="icon-button"
      aria-label="Close night details"
      title="Close (Esc)"
      onclick={onclose}
    >
      <X size={17} />
    </button>
  </header>

  {#if error}
    <div class="state" role="alert">
      <p>{error}</p>
      <button class="btn-plain" onclick={onretry}>Try again</button>
    </div>
  {:else if !night}
    <div class="state" role="status">
      <LoaderCircle size={18} class="spin" />
      <p>Opening this night…</p>
    </div>
  {:else}
    <div class="body" aria-busy={loading}>
      <div class="band">
        {#if span}
          <div
            class="strip"
            aria-hidden="true"
            style:--midnight={`${at(13)}%`}
            style:--dawn={`${at(18.5)}%`}
            style:--morning={`${at(21)}%`}
          >
            <i style:left={`${at(span.start)}%`} style:right={`${100 - at(span.end)}%`}></i>
          </div>
          <div class="hours" aria-hidden="true">
            <span>{clockLabel(band.start, false)}</span><span>{clockLabel(band.end, false)}</span>
          </div>
        {/if}
        <dl>
          <div>
            <dt>Went to bed</dt>
            <dd class="display">{clock(night.bedtime)}</dd>
          </div>
          <div>
            <dt>Woke up</dt>
            <dd class="display">{clock(night.wakeTime)}</dd>
          </div>
          <div>
            <dt>Time asleep</dt>
            <dd class="display">{duration(night.asleep)}</dd>
          </div>
          <div>
            <dt>Sleep quality</dt>
            <dd class="display">{numberLabel(night.quality, '%')}</dd>
          </div>
        </dl>
      </div>

      <section>
        <h3>Notes</h3>
        <p class="notes">{notesLabel(night.notes) || 'No notes for this night.'}</p>
        {#if onnote && noteTagLabels(night.notes).length}
          <div class="effects">
            <span id="night-effects">Effect on sleep</span>
            <ul aria-labelledby="night-effects">
              {#each noteTagLabels(night.notes) as tag (tag.value)}
                <li>
                  <button
                    class="btn-plain"
                    type="button"
                    aria-label={`Effect of ${tag.label}`}
                    onclick={() => onnote(tag)}
                  >
                    {tag.label}
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </section>

      {#each groups as group (group.title)}
        {#if group.rows.length}
          <section>
            <h3>{group.title}</h3>
            <dl class="rows">
              {#each group.rows as [label, value] (label)}
                <div>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              {/each}
            </dl>
          </section>
        {/if}
      {/each}

      {#if absent.length}
        <p class="absent"><strong>Not recorded</strong> (not zero): {absent.join(', ')}.</p>
      {/if}

      <details>
        <summary>Original timestamps and wake window</summary>
        <dl class="rows">
          {#each [['Bedtime', night.bedtime], ['Wake time', night.wakeTime], ['Wake window start', night.wakeWindowStart || missing], ['Wake window end', night.wakeWindowEnd || missing]] as [label, value] (label)}
            <div>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          {/each}
        </dl>
        <p class="absent">Shown exactly as exported, without time zone conversion.</p>
      </details>
    </div>
  {/if}
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  header {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 12px 12px 10px 20px;
  }
  h2 {
    flex: 1;
    font-size: 15px;
    font-weight: 650;
    line-height: 1.3;
    outline: none;
  }
  .body {
    flex: 1;
    overflow-y: auto;
    padding: 4px 20px 28px;
  }
  .state {
    display: grid;
    justify-items: start;
    gap: 12px;
    padding: 20px;
    color: var(--ink-2);
  }
  .strip {
    position: relative;
    height: 46px;
    border-radius: 8px;
    background: linear-gradient(
      to right,
      var(--sky-evening),
      var(--sky-midnight) var(--midnight),
      var(--sky-dawn) var(--dawn),
      var(--sky-morning) var(--morning)
    );
  }
  .strip i {
    position: absolute;
    top: 15px;
    bottom: 15px;
    border-radius: 8px;
    background: var(--lamp);
    transition:
      left 0.25s ease-out,
      right 0.25s ease-out;
  }
  .hours {
    display: flex;
    justify-content: space-between;
    margin-top: 5px;
    color: var(--ink-3);
    font-size: 12px;
  }
  .band dl {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px 20px;
    margin-top: 16px;
  }
  dt {
    color: var(--ink-2);
  }
  .band dd {
    font-size: 22px;
  }
  section,
  details {
    margin-top: 22px;
    padding-top: 14px;
    border-top: 1px solid var(--line);
  }
  h3,
  summary {
    font-weight: 650;
  }
  summary {
    cursor: pointer;
  }
  .effects {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-top: 10px;
    color: var(--ink-3);
    font-size: 12px;
  }
  .effects ul {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .effects button {
    height: 26px;
    padding: 0 9px;
    font-size: 12px;
  }
  .notes {
    margin-top: 4px;
    color: var(--ink-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .rows {
    margin-top: 6px;
  }
  .rows div {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 3px 0;
  }
  .rows dd {
    font-weight: 550;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .absent {
    margin-top: 18px;
    color: var(--ink-3);
    font-size: 12.5px;
  }
  .absent strong {
    font-weight: 600;
  }
  details .absent {
    margin-top: 8px;
  }
</style>
