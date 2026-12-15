<script lang="ts">
  import { X, Moon, Sunrise, MapPin, StickyNote, Info } from 'lucide-svelte';
  import type { SleepNight } from '#lib/contracts';
  import { clock, dateLabel, duration, numberLabel, pressureLabel } from '#lib/format';
  let {
    night,
    loading,
    error,
    onclose,
    onretry,
  }: {
    night: SleepNight | null;
    loading: boolean;
    error: string;
    onclose: () => void;
    onretry: () => void;
  } = $props();
  let dialog: HTMLDialogElement;
  $effect(() => {
    dialog?.showModal();
  });
  let metrics = $derived(
    night
      ? [
          ['Time asleep', duration(night.asleep)],
          ['Time in bed', duration(night.inBed)],
          ['Sleep quality', numberLabel(night.quality, '%')],
          ['Regularity', numberLabel(night.regularity, '%')],
          ['Time to fall asleep', duration(night.onset)],
          ['Snoring detected', night.didSnore ? 'Yes' : 'No'],
          ['Snoring time', duration(night.snoring)],
          ['Other snoring', duration(night.otherSnoring)],
          ['Coughing', numberLabel(night.coughing, ' / hour', 1)],
          ['Steps', numberLabel(night.steps)],
          ['Temperature', numberLabel(night.temperature, ' °C', 1)],
          ['Weather', night.weather || 'Not recorded'],
          ['Air pressure', pressureLabel(night.pressure)],
          ['Breathing disruptions', numberLabel(night.breathing, ' / hour', 1)],
          ['Ambient noise', numberLabel(night.noise, ' dB', 1)],
          ['Ambient light', numberLabel(night.light, ' lux', 1)],
          ['Alertness score', numberLabel(night.alertness, '', 2)],
          ['Reaction time', numberLabel(night.reactionTime, ' seconds', 3)],
          ['Alertness accuracy', numberLabel(night.accuracy, '%', 3)],
          ['Movements', numberLabel(night.movements, ' / hour', 1)],
        ]
      : [],
  );
</script>

<dialog bind:this={dialog} class="night-dialog" {onclose} aria-labelledby="night-title">
  <div class="dialog-header">
    <div>
      <div class="eyebrow">YOUR SLEEP JOURNAL</div>
      <h2 id="night-title">
        {night ? dateLabel(night.date, true) : 'Night details'}
      </h2>
    </div>
    <button class="icon-button" aria-label="Close night details" onclick={() => dialog.close()}
      ><X size={21} /></button
    >
  </div>
  {#if loading}<div class="dialog-state">
      <span class="loading loading-spinner loading-sm"></span>
      <p>Opening your night…</p>
    </div>
  {:else if error}<div class="dialog-state" role="alert">
      <p>{error}</p>
      <button class="button secondary" onclick={onretry}>Try again</button>
    </div>
  {:else if night}
    <div class="dialog-body">
      <div class="night-timeline">
        <div>
          <Moon size={19} /><span
            >Went to bed<strong>{clock(night.bedtime)}</strong><small
              >{night.bedtime.slice(0, 10)}</small
            ></span
          >
        </div>
        <span class="timeline-line"></span>
        <div>
          <Sunrise size={21} /><span
            >Woke up<strong>{clock(night.wakeTime)}</strong><small
              >{night.wakeTime.slice(0, 10)}</small
            ></span
          >
        </div>
      </div>
      {#if night.city}<p class="night-city">
          <MapPin size={15} />{night.city}
        </p>{/if}
      <h3 class="dialog-section-title">The details</h3>
      <dl class="night-metrics">
        {#each metrics as [label, value]}<div class:missing={value === 'Not recorded'}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>{/each}
      </dl>
      <div class="night-notes">
        <h3><StickyNote size={17} />Notes</h3>
        <p>{night.notes || 'No notes recorded for this night.'}</p>
      </div>
      <details class="source-details">
        <summary>Original timestamps & wake window</summary>
        <dl>
          <div>
            <dt>Bedtime</dt>
            <dd>{night.bedtime}</dd>
          </div>
          <div>
            <dt>Wake time</dt>
            <dd>{night.wakeTime}</dd>
          </div>
          <div>
            <dt>Wake window start</dt>
            <dd>{night.wakeWindowStart || 'Not recorded'}</dd>
          </div>
          <div>
            <dt>Wake window end</dt>
            <dd>{night.wakeWindowEnd || 'Not recorded'}</dd>
          </div>
        </dl>
      </details>
      <p class="metric-note">
        <Info size={15} />Times are shown exactly as exported, without time-zone conversion. Missing
        metrics mean the export did not record a value, not zero.
      </p>
    </div>
  {/if}
  <div class="dialog-footer">
    <span>One night is just part of the picture.</span><button
      class="button secondary"
      onclick={() => dialog.close()}>Close details</button
    >
  </div>
</dialog>
